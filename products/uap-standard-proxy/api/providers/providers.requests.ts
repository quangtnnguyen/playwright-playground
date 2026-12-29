import { APIRequestContext } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { markCleaned, trackResource } from '@shared/tracking/resource-tracker'
import { getMapperSnapshots } from '@products/uap-standard-proxy/api/mappers/mappers.requests'
import {
    getProviderEndpoints,
    hasProviderEndpoint,
} from '@products/uap-standard-proxy/api/provider-endpoints/provider-endpoints.requests'
import {
    ProviderItem,
    CreateProviderPayload,
    UpdateProviderPayload,
    OnboardProviderPayload,
    OnboardProviderResult,
} from '@products/uap-standard-proxy/api/providers/providers.types'

const BASE = routeUrl('uap-standard-proxy.config-api', 'providers')

/** GET /proxy-configs/v1/providers — handles both flat-array and { items } response shapes */
export const getProviders = async (
    ctx: APIRequestContext
): Promise<ProviderItem[]> => {
    const res = await ctx.get(BASE)
    if (res.status() !== 200) {
        throw new Error(`getProviders failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body) ? body : (body as { items: ProviderItem[] }).items
    ) as ProviderItem[]
}

/** POST /proxy-configs/v1/providers */
export const createProvider = async (
    ctx: APIRequestContext,
    payload: CreateProviderPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(BASE, { data: payload })
    if (!res.ok()) {
        throw new Error(`createProvider failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        id: result.id,
        type: 'provider',
        description: payload.name,
        label,
    })
    return result
}

/** PUT /proxy-configs/v1/providers/{id} */
export const updateProvider = async (
    ctx: APIRequestContext,
    id: string,
    payload: UpdateProviderPayload
): Promise<ProviderItem> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${BASE}/${id}`, { data: payload })
    if (!res.ok()) {
        throw new Error(`updateProvider failed (${res.status()})`)
    }
    return res.json() as Promise<ProviderItem>
}

/** DELETE /proxy-configs/v1/providers/{id} */
export const deleteProvider = async (
    ctx: APIRequestContext,
    id: string
): Promise<void> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(`${BASE}/${id}`)
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteProvider failed (${res.status()})`)
    }
    markCleaned({ product: 'uap-standard-proxy', type: 'provider', id })
}

/** POST /proxy-configs/v1/providers/onboard */
export const onboardProvider = async (
    ctx: APIRequestContext,
    payload: OnboardProviderPayload,
    label?: string
): Promise<OnboardProviderResult> => {
    assertDataChangesAllowed()
    const parents = payload.onboardingApiEndpoints.map(
        ({ providerApiEndpoint }) => {
            const apiId = providerApiEndpoint.apiId
            const apiVersionId = providerApiEndpoint.apiVersionId
            if (
                typeof apiId !== 'string' ||
                typeof apiVersionId !== 'string' ||
                !/^[0-9a-f]{24}$/i.test(apiId) ||
                !/^[0-9a-f]{24}$/i.test(apiVersionId)
            ) {
                throw new Error(
                    'onboardProvider requires valid API and version IDs'
                )
            }
            return { apiId, apiVersionId }
        }
    )
    const before = payload.provider ? await getProviders(ctx) : []
    const res = await ctx.post(`${BASE}/onboard`, { data: payload })
    if (!res.ok()) {
        throw new Error(`onboardProvider failed (${res.status()})`)
    }
    const result = (await res.json()) as OnboardProviderResult
    const failures: string[] = []
    if (payload.provider) {
        try {
            const provider =
                result.providerProxyCode === payload.provider.proxyCode
                    ? (await getProviders(ctx)).find(
                          (item) => item.proxyCode === result.providerProxyCode
                      )
                    : undefined
            if (!provider || before.some((item) => item.id === provider.id)) {
                failures.push('created provider lookup failed')
            } else {
                trackResource({
                    product: 'uap-standard-proxy',
                    type: 'provider',
                    id: provider.id,
                    description: provider.name,
                    label,
                })
            }
        } catch {
            failures.push('created provider lookup failed')
        }
    }
    const endpoints = Array.isArray(result.apiEndpoints)
        ? result.apiEndpoints
        : []
    if (endpoints.length !== parents.length) {
        failures.push('unexpected endpoint list')
    }
    const possibleParents = [...new Set(parents.map((parent) => parent.apiId))]
    const possibleVersions = [
        ...new Map(
            parents.map((parent) => [
                `${parent.apiId}:${parent.apiVersionId}`,
                parent,
            ])
        ).values(),
    ]
    const endpointParents = new Map<string, string[]>()
    if (possibleParents.length > 1) {
        try {
            for (const parent of possibleParents) {
                const groups = await getProviderEndpoints(ctx, {
                    apiId: parent,
                })
                for (const endpoint of endpoints) {
                    if (
                        endpoint &&
                        typeof endpoint.providerApiEndpointId === 'string' &&
                        hasProviderEndpoint(
                            groups,
                            endpoint.providerApiEndpointId
                        )
                    ) {
                        const id = endpoint.providerApiEndpointId
                        endpointParents.set(id, [
                            ...(endpointParents.get(id) ?? []),
                            parent,
                        ])
                    }
                }
            }
        } catch {
            endpointParents.clear()
            failures.push('endpoint parent lookup failed')
        }
    }
    const validId = (id: unknown): id is string =>
        typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id)
    for (const endpoint of endpoints) {
        if (!endpoint) {
            failures.push('invalid endpoint ID')
            continue
        }
        if (validId(endpoint.providerApiEndpointId)) {
            const candidates =
                possibleParents.length === 1
                    ? possibleParents
                    : (endpointParents.get(endpoint.providerApiEndpointId) ??
                      [])
            if (candidates.length === 1) {
                trackResource({
                    product: 'uap-standard-proxy',
                    type: 'provider-endpoint',
                    id: endpoint.providerApiEndpointId,
                    parent: { type: 'api-config', id: candidates[0] },
                    description: 'onboarded provider endpoint',
                    label,
                })
            } else {
                if (possibleParents.length > 1) {
                    trackResource({
                        product: 'uap-standard-proxy',
                        type: 'provider-endpoint',
                        id: endpoint.providerApiEndpointId,
                        parentCandidates: possibleVersions.map(
                            ({ apiId, apiVersionId }) => ({
                                type: 'api-config',
                                id: apiId,
                                versionId: apiVersionId,
                            })
                        ),
                        description: 'onboarded provider endpoint',
                        label,
                    })
                }
                failures.push(
                    `endpoint ${endpoint.providerApiEndpointId} has unresolved parent among ${possibleParents.join(', ')}`
                )
            }
        } else {
            failures.push('invalid endpoint ID')
        }
        if (endpoint.mapperConfigId && validId(endpoint.mapperConfigId)) {
            trackResource({
                product: 'uap-standard-proxy',
                type: 'mapper-config',
                id: endpoint.mapperConfigId,
                description: 'onboarded mapper',
                label,
            })
        } else if (endpoint.mapperConfigId) {
            failures.push('invalid mapper ID')
        }
    }
    for (const endpoint of endpoints) {
        if (!endpoint || !validId(endpoint.mapperConfigId)) continue
        try {
            const snapshots = await getMapperSnapshots(
                ctx,
                endpoint.mapperConfigId
            )
            for (const snapshot of snapshots) {
                trackResource({
                    product: 'uap-standard-proxy',
                    type: 'mapper-snapshot',
                    id: snapshot.id,
                    parent: {
                        type: 'mapper-config',
                        id: endpoint.mapperConfigId,
                    },
                    description: `snapshot of ${endpoint.mapperConfigId}`,
                    label,
                })
            }
        } catch {
            failures.push('mapper snapshot lookup failed')
        }
    }
    if (failures.length) {
        throw new Error(
            `onboardProvider could not fully track created resources: ${[
                ...new Set(failures),
            ].join('; ')}`
        )
    }
    return result
}
