import type { APIRequestContext } from '@playwright/test'
import { readVar, settings } from '@config'
import { getLocalConfig } from '@products/contracts-routing/api'
import { getTransformers } from '@products/transformer/api'
import {
    getIntegrators,
    getMapperConfigs,
    getProviderEndpoints,
    getProviders,
} from '@products/uap-standard-proxy/api'
import type { PrerequisiteId } from '@relationships/map'
import type { ProviderSimulator } from '@simulator/provider-simulator'

export interface PrerequisiteResult {
    id: PrerequisiteId
    status: 'present' | 'missing' | 'unknown'
    reason: string
}

export interface PrerequisiteContexts {
    config?: APIRequestContext
    transformer?: APIRequestContext
    contractsRouting?: APIRequestContext
    simulator?: ProviderSimulator
}

interface EndpointGroup {
    prefixPath: string
    providerApiEndpoints: Array<{
        id: string
        endpoint: string
        authRequest?: { url?: string | null } | null
        requestTransformer?: { transformerId?: string | null } | null
        responseTransformer?: { transformerId?: string | null } | null
    }>
}

const routes = ['v1/search', 'v1/cancel/quotes', 'v1/cancel']
const providerId = '14868882622884533813'
const lenderId = '28894464156139754'

function result(
    id: PrerequisiteId,
    status: PrerequisiteResult['status'],
    reason: string
): PrerequisiteResult {
    return { id, status, reason }
}

async function endpoints(context: APIRequestContext): Promise<EndpointGroup[]> {
    return (await getProviderEndpoints(context, {
        proxyCode: 'TMIS',
    })) as EndpointGroup[]
}

function origin(value: string | null | undefined): string | undefined {
    try {
        return value ? new URL(value).origin : undefined
    } catch {
        return undefined
    }
}

export async function checkTmisOrigins(
    context: APIRequestContext,
    expectedUrl: string
): Promise<PrerequisiteResult> {
    try {
        const groups = await endpoints(context)
        const target = origin(expectedUrl)
        for (const route of routes) {
            const group = groups.find(
                (item) => item.prefixPath.replace(/^\/+|\/+$/g, '') === route
            )
            if (!group?.providerApiEndpoints.length) {
                return result('P4', 'missing', `TMIS ${route} endpoint missing`)
            }
            for (const endpoint of group.providerApiEndpoints) {
                if (
                    !target ||
                    origin(endpoint.endpoint) !== target ||
                    origin(endpoint.authRequest?.url) !== target
                ) {
                    return result(
                        'P4',
                        'missing',
                        `TMIS ${route} does not point to the expected origin`
                    )
                }
            }
        }
        return result('P4', 'present', 'TMIS endpoint origins match')
    } catch {
        return result('P4', 'unknown', 'Prerequisite P4 could not be verified')
    }
}

export async function checkSafeTmisRestore(
    context: APIRequestContext,
    expectedUrl: string
): Promise<PrerequisiteResult> {
    const check = await checkTmisOrigins(context, expectedUrl)
    if (check.status !== 'missing') return check
    return result(
        'P4',
        'missing',
        'previous TMIS endpoint origins are not recorded; verify the backup and restore manually'
    )
}

export async function checkPrerequisite(
    id: PrerequisiteId,
    contexts: PrerequisiteContexts
): Promise<PrerequisiteResult> {
    try {
        if (id === 'P1') {
            if (!contexts.contractsRouting)
                return result(
                    id,
                    'unknown',
                    'Contracts Routing context unavailable'
                )
            const config = await getLocalConfig(contexts.contractsRouting)
            const keys = new Set(
                config.items.map((item) => `${item.PK}:${item.SK}`)
            )
            const present = [
                `PROVIDER:${providerId}`,
                `LENDER:${lenderId}`,
                `LINK:PROVIDER#${providerId}#LENDER#${lenderId}`,
            ].every((key) => keys.has(key))
            return result(
                id,
                present ? 'present' : 'missing',
                present
                    ? 'Contracts Routing TMIS configuration present'
                    : 'Contracts Routing TMIS configuration missing'
            )
        }
        if (id === 'P2') {
            const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
            if (!clientId)
                return result(id, 'missing', 'UAP_INTEGRATOR_CLIENT_ID not set')
            if (!contexts.config)
                return result(
                    id,
                    'unknown',
                    'UAP configuration context unavailable'
                )
            const integrators = await getIntegrators(contexts.config)
            const found = integrators.some(
                (item) =>
                    item.auth0Id === clientId &&
                    item.isActive &&
                    (item.hasUnlimitedProviderAccess ||
                        (item.allowedProviderProxyCodes ?? []).includes('TMIS'))
            )
            return result(
                id,
                found ? 'present' : 'missing',
                found ? 'TMIS integrator present' : 'TMIS integrator missing'
            )
        }
        if (id === 'P3') {
            if (!contexts.config || !contexts.transformer)
                return result(
                    id,
                    'unknown',
                    'UAP or Transformer context unavailable'
                )
            const [providers, groups, mappers, transformers, integrators] =
                await Promise.all([
                    getProviders(contexts.config),
                    endpoints(contexts.config),
                    getMapperConfigs(contexts.config),
                    getTransformers(contexts.transformer),
                    getIntegrators(contexts.config),
                ])
            if (!providers.some((item) => item.proxyCode === 'TMIS'))
                return result(id, 'missing', 'TMIS provider missing')
            const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
            const integratorIds = new Set(
                integrators
                    .filter((item) => item.auth0Id === clientId)
                    .map((item) => item.id)
            )
            const transformerIds = new Set(
                transformers.items.map((item) => item.id)
            )
            for (const route of routes) {
                const group = groups.find(
                    (item) =>
                        item.prefixPath.replace(/^\/+|\/+$/g, '') === route
                )
                const valid = group?.providerApiEndpoints.some((item) => {
                    const requestId = item.requestTransformer?.transformerId
                    const responseId = item.responseTransformer?.transformerId
                    return Boolean(
                        requestId &&
                        responseId &&
                        transformerIds.has(requestId) &&
                        transformerIds.has(responseId) &&
                        mappers.some(
                            (mapper) =>
                                mapper.active &&
                                mapper.providerApiEndpointId === item.id &&
                                integratorIds.has(mapper.integratorId)
                        )
                    )
                })
                if (!valid)
                    return result(
                        id,
                        'missing',
                        `TMIS ${route} endpoint, transformers, or integrator mapper missing`
                    )
            }
            return result(
                id,
                'present',
                'TMIS endpoints, transformers, and mappers present'
            )
        }
        if (id === 'P4') {
            if (!contexts.config || !settings.simulator)
                return result(
                    id,
                    'unknown',
                    'UAP or simulator configuration unavailable'
                )
            return checkTmisOrigins(
                contexts.config,
                settings.simulator.providerBaseUrl
            )
        }
        if (id === 'P5') {
            if (!contexts.simulator)
                return result(id, 'unknown', 'Simulator adapter unavailable')
            if (!(await contexts.simulator.health()))
                return result(id, 'missing', 'Simulator is not healthy')
            const present = await contexts.simulator.hasDefaults()
            return result(
                id,
                present ? 'present' : 'missing',
                present
                    ? 'Simulator defaults present'
                    : 'Simulator default mappings missing'
            )
        }
        return result(
            id,
            'unknown',
            'Flow mode is verified by the cancellation response'
        )
    } catch {
        return result(id, 'unknown', `Prerequisite ${id} could not be verified`)
    }
}
