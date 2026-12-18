import {
    products,
    type CleanupTarget,
    type ProductId,
} from '@products/registry'
import type { ResourceEvent } from '@shared/tracking/resource-tracker'
import { redactEvidence } from '@shared/reporting/redact'

function comment(value: string): string {
    return String(redactEvidence(value)).replace(/[\r\n]/g, ' ')
}

export function renderMongoScript(
    product: ProductId,
    environment: string,
    runId: string,
    target: CleanupTarget,
    resources: ResourceEvent[]
): string {
    const strategy = products.find((item) => item.id === product)?.cleanup
    if (!strategy) throw new Error(`No cleanup strategy for ${product}`)
    if (
        resources.some(
            (item) =>
                item.product !== product ||
                item.environment !== environment ||
                item.runId !== runId
        )
    ) {
        throw new Error(
            'Cleanup script contains resources from another run or product'
        )
    }
    for (const resource of resources) {
        const definition = strategy.types[resource.type]
        if (!definition)
            throw new Error(`Unknown cleanup type: ${product}/${resource.type}`)
        const candidates = resource.parentCandidates
        const validCandidates =
            product === 'uap-standard-proxy' &&
            resource.type === 'provider-endpoint' &&
            !resource.parent &&
            candidates &&
            candidates.length > 1 &&
            candidates.every(
                (parent) =>
                    parent.type === 'api-config' &&
                    /^[0-9a-f]{24}$/i.test(parent.id) &&
                    /^[0-9a-f]{24}$/i.test(parent.versionId)
            ) &&
            new Set(
                candidates.map((parent) => `${parent.id}:${parent.versionId}`)
            ).size === candidates.length
        if (
            (resource.parent && candidates) ||
            (candidates && !validCandidates) ||
            (definition.parent &&
                resource.parent?.type !== definition.parent &&
                !validCandidates)
        ) {
            throw new Error(
                `Cannot clean ${resource.type} without its ${definition.parent} parent`
            )
        }
    }
    const hint = new URL(target.connectionHint)
    if (hint.username || hint.password) {
        throw new Error('Cleanup connection hint must not contain credentials')
    }
    const labels = [
        ...new Set(resources.map((item) => item.label).filter(Boolean)),
    ]
    const lines = [
        `// Cleanup script - product: ${comment(product)} | env: ${comment(environment)} | run: ${comment(runId)}`,
        `// Generated: ${new Date().toISOString()} | Resources: ${resources.length} | Tests: ${comment(labels.join(', '))}`,
        `// Run: mongosh ${JSON.stringify(target.connectionHint)} --file <this file>`,
        `const DB_NAME = ${JSON.stringify(target.database)}`,
        `const COLLECTION_PREFIX = ${JSON.stringify(target.collectionPrefix)}`,
    ]
    for (const resource of resources) {
        lines.push(
            `// ${comment(resource.type)} ${comment(resource.id)}: ${comment(resource.description)} | ${comment(resource.testTitle)} | ${comment(resource.createdAt)}`
        )
    }
    for (const type of strategy.deletionOrder) {
        const definition = strategy.types[type]
        const collection = definition?.collection
        const items = resources.filter((item) => item.type === type)
        if (definition?.embedded) {
            const groups = new Map<string, string[]>()
            for (const item of items) {
                if (item.parentCandidates) {
                    if (!/^[0-9a-f]{24}$/i.test(item.id)) {
                        throw new Error(
                            `Invalid embedded resource ID for ${product}/${type}`
                        )
                    }
                    lines.push(
                        '',
                        ';(() => {',
                        `    const collection = db.getSiblingDB(DB_NAME).getCollection(COLLECTION_PREFIX + "apis")`,
                        `    const endpointId = ObjectId(${JSON.stringify(item.id)})`,
                        `    const candidates = ${JSON.stringify(item.parentCandidates.map(({ id, versionId }) => ({ id, versionId })))}`,
                        '    const parents = collection.find({ _id: { $in: candidates.map(item => ObjectId(item.id)) }, "apiVersions.providerApiEndpoints._id": endpointId }, { "apiVersions._id": 1, "apiVersions.providerApiEndpoints._id": 1 }).toArray()',
                        '    const matches = []',
                        '    for (const parent of parents) for (const version of parent.apiVersions || []) {',
                        '        if (!candidates.some(item => item.id === String(parent._id) && item.versionId === String(version._id))) continue',
                        '        for (const endpoint of version.providerApiEndpoints || []) if (String(endpoint._id) === String(endpointId)) matches.push({ parent: parent._id, version: version._id })',
                        '    }',
                        '    if (matches.length !== 1) throw Error("Cannot resolve exactly one parent for tracked endpoint")',
                        '    const result = collection.updateOne(',
                        '        { _id: matches[0].parent, "apiVersions._id": matches[0].version },',
                        '        { $pull: { "apiVersions.$[version].providerApiEndpoints": { _id: endpointId } } },',
                        '        { arrayFilters: [{ "version._id": matches[0].version }] }',
                        '    )',
                        '    if (result.modifiedCount !== 1) throw Error("Tracked endpoint changed before cleanup")',
                        '})()'
                    )
                    continue
                }
                const parent = item.parent
                if (
                    !parent ||
                    !/^[0-9a-f]{24}$/i.test(parent.id) ||
                    !/^[0-9a-f]{24}$/i.test(item.id)
                ) {
                    throw new Error(
                        `Invalid embedded resource ID for ${product}/${type}`
                    )
                }
                if (
                    resources.some(
                        (record) =>
                            record.type === parent.type &&
                            record.id === parent.id
                    )
                )
                    continue
                groups.set(parent.id, [
                    ...(groups.get(parent.id) ?? []),
                    item.id,
                ])
            }
            for (const [parentId, ids] of groups) {
                const field =
                    type === 'provider-endpoint'
                        ? 'apiVersions.$[version].providerApiEndpoints'
                        : 'apiVersions'
                const options =
                    type === 'provider-endpoint'
                        ? ', { arrayFilters: [{ "version.providerApiEndpoints": { $type: "array" } }] }'
                        : ''
                lines.push(
                    '',
                    `db.getSiblingDB(DB_NAME).getCollection(COLLECTION_PREFIX + "apis").updateOne(`,
                    `    { _id: ObjectId(${JSON.stringify(parentId)}) },`,
                    `    { $pull: { ${JSON.stringify(field)}: { _id: { $in: [${ids.map((id) => `ObjectId(${JSON.stringify(id)})`).join(', ')}] } } } }${options}`,
                    ')'
                )
            }
            continue
        }
        if (!collection) continue
        if (type === 'mapper-snapshot') {
            const parents = resources.filter(
                (item) => item.type === 'mapper-config'
            )
            if (parents.some((item) => !/^[0-9a-f]{24}$/i.test(item.id))) {
                throw new Error('Invalid mapper-config ID')
            }
            if (parents.length) {
                lines.push(
                    '',
                    `db.getSiblingDB(DB_NAME).getCollection(COLLECTION_PREFIX + ${JSON.stringify(collection)}).deleteMany({`,
                    `    mapperConfigId: { $in: [${parents.map((item) => `ObjectId(${JSON.stringify(item.id)})`).join(', ')}] },`,
                    '})'
                )
            }
        }
        if (!items.length) continue
        if (items.some((item) => !/^[0-9a-f]{24}$/i.test(item.id))) {
            throw new Error(`Invalid resource ID for ${product}/${type}`)
        }
        lines.push(
            '',
            `db.getSiblingDB(DB_NAME).getCollection(COLLECTION_PREFIX + ${JSON.stringify(collection)}).deleteMany({`,
            `    _id: { $in: [${items.map((item) => `ObjectId(${JSON.stringify(item.id)})`).join(', ')}] },`,
            '})'
        )
    }
    return `${lines.join('\n')}\n`
}
