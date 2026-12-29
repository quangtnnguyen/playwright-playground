import { APIRequestContext, type APIResponse } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { markCleaned, trackResource } from '@shared/tracking/resource-tracker'
import {
    CreateProviderEndpointPayload,
    UpdateProviderEndpointPayload,
    ProviderEndpointQueryParams,
} from '@products/uap-standard-proxy/api/provider-endpoints/provider-endpoints.types'

/** Build path prefix for nested provider-endpoint routes */
const versionBase = (apiId: string, apiVersionId: string) =>
    routeUrl(
        'uap-standard-proxy.config-api',
        `api-configs/${apiId}/versions/${apiVersionId}/provider-endpoints`
    )

export function hasProviderEndpoint(
    groups: unknown[],
    endpointId: string
): boolean {
    let found = false
    for (const group of groups) {
        if (
            !group ||
            typeof group !== 'object' ||
            !Array.isArray(
                (group as { providerApiEndpoints?: unknown })
                    .providerApiEndpoints
            )
        ) {
            throw new Error('Invalid provider endpoint group')
        }
        for (const endpoint of (group as { providerApiEndpoints: unknown[] })
            .providerApiEndpoints) {
            if (
                !endpoint ||
                typeof endpoint !== 'object' ||
                typeof (endpoint as { id?: unknown }).id !== 'string'
            ) {
                throw new Error('Invalid provider endpoint')
            }
            if ((endpoint as { id: string }).id === endpointId) found = true
        }
    }
    return found
}

/** GET /proxy-configs/v1/api-configs/provider-endpoints (query string filter) */
export const getProviderEndpoints = async (
    ctx: APIRequestContext,
    params: ProviderEndpointQueryParams
): Promise<unknown[]> => {
    const defined = Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined)
    ) as Record<string, string>
    const qs = new URLSearchParams(defined).toString()
    const url = `${routeUrl('uap-standard-proxy.config-api', 'api-configs/provider-endpoints')}${qs ? `?${qs}` : ''}`
    const res = await ctx.get(url)
    if (!res.ok()) {
        throw new Error(`getProviderEndpoints failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body) ? body : (body as { items: unknown[] }).items
    ) as unknown[]
}

/** POST /proxy-configs/v1/api-configs/{apiId}/versions/{apiVersionId}/provider-endpoints */
export const createProviderEndpoint = async (
    ctx: APIRequestContext,
    apiId: string,
    apiVersionId: string,
    payload: CreateProviderEndpointPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(versionBase(apiId, apiVersionId), {
        data: payload,
    })
    if (!res.ok()) {
        throw new Error(`createProviderEndpoint failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        type: 'provider-endpoint',
        id: result.id,
        parent: { type: 'api-config', id: apiId },
        description: payload.name,
        label,
    })
    return result
}

/** PUT /proxy-configs/v1/api-configs/{apiId}/versions/{apiVersionId}/provider-endpoints/{endpointId} */
export const updateProviderEndpoint = async (
    ctx: APIRequestContext,
    apiId: string,
    apiVersionId: string,
    endpointId: string,
    payload: UpdateProviderEndpointPayload
): Promise<unknown> => {
    assertDataChangesAllowed()
    const res = await ctx.put(
        `${versionBase(apiId, apiVersionId)}/${endpointId}`,
        {
            data: payload,
        }
    )
    if (!res.ok()) {
        throw new Error(`updateProviderEndpoint failed (${res.status()})`)
    }
    return res.json()
}

/** DELETE /proxy-configs/v1/api-configs/{apiId}/versions/{apiVersionId}/provider-endpoints/{endpointId} */
export const deleteProviderEndpoint = async (
    ctx: APIRequestContext,
    apiId: string,
    apiVersionId: string,
    endpointId: string
): Promise<APIResponse> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(
        `${versionBase(apiId, apiVersionId)}/${endpointId}`
    )
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteProviderEndpoint failed (${res.status()})`)
    }
    markCleaned({
        product: 'uap-standard-proxy',
        type: 'provider-endpoint',
        id: endpointId,
    })
    return res
}
