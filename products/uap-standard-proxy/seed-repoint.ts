import { settings } from '@config'
import type { CleanupTarget } from '@products/registry'
import {
    assertLocalMongoTarget,
    runLocalMongoScript,
} from '@shared/cleanup/local-mongo'
import type { TmisOriginState } from '@products/uap-standard-proxy/seed-origins'

function origin(value: string): string {
    const url = new URL(value)
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
    ) {
        throw new Error(
            'TMIS repoint requires HTTPS origins without paths or credentials'
        )
    }
    return url.origin
}

export function tmisRepointScript(
    target: CleanupTarget,
    endpointIds: string[],
    from: string,
    to: string
): string {
    if (
        !endpointIds.length ||
        new Set(endpointIds).size !== endpointIds.length ||
        endpointIds.some((id) => !/^[0-9a-f]{24}$/i.test(id))
    ) {
        throw new Error('Invalid TMIS endpoint selection')
    }
    const source = origin(from)
    const destination = origin(to)
    if (source === destination)
        throw new Error('TMIS repoint origins must differ')
    return tmisOriginChangeScript(
        target,
        endpointIds.map((id) => ({
            id,
            endpointFrom: source,
            endpointTo: destination,
            authFrom: source,
            authTo: destination,
        })),
        false
    )
}

interface OriginChange {
    id: string
    endpointFrom: string
    endpointTo: string
    authFrom: string
    authTo: string
}

export function capturedTmisOriginScript(
    target: CleanupTarget,
    state: TmisOriginState,
    restoring: boolean
): string {
    if (
        state.version !== 1 ||
        state.environment !== 'local' ||
        state.database !== target.database ||
        state.collectionPrefix !== target.collectionPrefix ||
        (restoring ? state.status !== 'applied' : state.status !== 'prepared')
    ) {
        throw new Error('TMIS origin state does not match the target')
    }
    const source = origin(state.sourceOrigin)
    const simulator = origin(state.simulatorOrigin)
    if (source === simulator) {
        throw new Error('TMIS origin state does not match the target')
    }
    const changes = state.endpoints.map((endpoint) => {
        const previousEndpoint = origin(endpoint.endpointOrigin)
        const previousAuth = origin(endpoint.authOrigin)
        if (
            ![source, simulator].includes(previousEndpoint) ||
            ![source, simulator].includes(previousAuth)
        ) {
            throw new Error('Unexpected recorded TMIS origin')
        }
        return {
            id: endpoint.id,
            endpointFrom: restoring ? simulator : previousEndpoint,
            endpointTo: restoring ? previousEndpoint : simulator,
            authFrom: restoring ? simulator : previousAuth,
            authTo: restoring ? previousAuth : simulator,
        }
    })
    return tmisOriginChangeScript(target, changes, !restoring)
}

function tmisOriginChangeScript(
    target: CleanupTarget,
    changes: OriginChange[],
    strict: boolean
): string {
    if (
        !changes.length ||
        new Set(changes.map((item) => item.id)).size !== changes.length ||
        changes.some((item) => !/^[0-9a-f]{24}$/i.test(item.id))
    ) {
        throw new Error('Invalid TMIS endpoint selection')
    }
    return `
const plans = ${JSON.stringify(changes)}
const strict = ${JSON.stringify(strict)}
const ids = plans.map(item => item.id)
const byId = new Map(plans.map(item => [item.id, item]))
const wanted = new Set(ids)
const seen = new Set()
const changes = []
const collection = db.getSiblingDB(${JSON.stringify(target.database)}).getCollection(${JSON.stringify(target.collectionPrefix + 'apis')})
function hasOrigin(value, expected) {
    return value === expected || value.startsWith(expected + '/') || value.startsWith(expected + '?') || value.startsWith(expected + '#')
}
function rewrite(value, from, to) {
    if (typeof value !== 'string') throw Error('Missing endpoint origin')
    if (hasOrigin(value, from)) return to + value.slice(from.length)
    if (!strict && hasOrigin(value, to)) return value
    throw Error('Unexpected endpoint origin')
}
const projection = {
    'apiVersions._id': 1,
    'apiVersions.providerApiEndpoints._id': 1,
    'apiVersions.providerApiEndpoints.endpoint': 1,
    'apiVersions.providerApiEndpoints.authRequest.url': 1,
    'apiVersions.providerApiEndpoints.providerProxyConfig.proxyCodeValues': 1,
    'apiVersions.providerApiEndpoints.isDeleted': 1
}
collection.find({ 'apiVersions.providerApiEndpoints._id': { $in: ids.map(id => ObjectId(id)) } }, projection).forEach(doc => {
    for (const version of doc.apiVersions || []) {
        for (const endpoint of version.providerApiEndpoints || []) {
            const id = String(endpoint._id)
            if (!wanted.has(id)) continue
            if (seen.has(id)) throw Error('Duplicate endpoint ID')
            seen.add(id)
            const codes = endpoint.providerProxyConfig?.proxyCodeValues
            if (!Array.isArray(codes) || codes.length !== 1 || codes[0] !== 'TMIS' || endpoint.isDeleted === true)
                throw Error('Endpoint is not exclusively active TMIS')
            const beforeEndpoint = endpoint.endpoint
            const beforeAuth = endpoint.authRequest?.url
            const plan = byId.get(id)
            const nextEndpoint = rewrite(beforeEndpoint, plan.endpointFrom, plan.endpointTo)
            const nextAuth = rewrite(beforeAuth, plan.authFrom, plan.authTo)
            if (nextEndpoint !== beforeEndpoint || nextAuth !== beforeAuth)
                changes.push({ doc: doc._id, version: version._id, id: endpoint._id, beforeEndpoint, beforeAuth, nextEndpoint, nextAuth })
        }
    }
})
if (seen.size !== wanted.size) throw Error('TMIS endpoint selection changed')
let updated = 0
for (const item of changes) {
    const result = collection.updateOne(
        { _id: item.doc },
        { $set: {
            'apiVersions.$[version].providerApiEndpoints.$[endpoint].endpoint': item.nextEndpoint,
            'apiVersions.$[version].providerApiEndpoints.$[endpoint].authRequest.url': item.nextAuth
        } },
        { arrayFilters: [
            { 'version._id': item.version },
            { 'endpoint._id': item.id, 'endpoint.endpoint': item.beforeEndpoint, 'endpoint.authRequest.url': item.beforeAuth,
              'endpoint.providerProxyConfig.proxyCodeValues': ['TMIS'], 'endpoint.isDeleted': { $ne: true } }
        ] }
    )
    if (result.modifiedCount !== 1) throw Error('Concurrent endpoint change; repoint stopped')
    updated++
}
print('PWT_TMIS_REPOINT:' + JSON.stringify({ matched: seen.size, updated }))
`
}

export function repointTmisEndpoints(
    endpointIds: string[],
    from: string,
    to: string,
    projectDir: string
): number {
    if (settings.environment.id !== 'local') {
        throw new Error('TMIS MongoDB repoint is available only in local')
    }
    const target = settings.environment.cleanupTargets['uap-standard-proxy']
    if (!target) throw new Error('UAP cleanup target is unavailable')
    assertLocalMongoTarget(target.database, projectDir)
    return executeTmisScript(
        tmisRepointScript(target, endpointIds, from, to),
        endpointIds.length
    )
}

export function changeCapturedTmisOrigins(
    state: TmisOriginState,
    restoring: boolean,
    projectDir: string
): number {
    if (settings.environment.id !== 'local') {
        throw new Error('TMIS MongoDB repoint is available only in local')
    }
    const target = settings.environment.cleanupTargets['uap-standard-proxy']
    if (!target) throw new Error('UAP cleanup target is unavailable')
    assertLocalMongoTarget(target.database, projectDir)
    return executeTmisScript(
        capturedTmisOriginScript(target, state, restoring),
        state.endpoints.length
    )
}

function executeTmisScript(script: string, expectedCount: number): number {
    const run = runLocalMongoScript(script)
    const line = run.stdout
        .split(/\r?\n/)
        .find((item) => item.startsWith('PWT_TMIS_REPOINT:'))
    let result: { matched?: number; updated?: number } | undefined
    try {
        result = line
            ? JSON.parse(line.slice('PWT_TMIS_REPOINT:'.length))
            : undefined
    } catch {
        result = undefined
    }
    if (
        run.status !== 0 ||
        result?.matched !== expectedCount ||
        typeof result.updated !== 'number'
    ) {
        throw new Error(
            'TMIS repoint failed; review the MongoDB backup before retrying'
        )
    }
    return result.updated
}
