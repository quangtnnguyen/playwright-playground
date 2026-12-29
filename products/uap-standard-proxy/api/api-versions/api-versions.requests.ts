import { APIRequestContext } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { trackResource } from '@shared/tracking/resource-tracker'
import {
    ApiVersionItem,
    CreateApiVersionPayload,
    UpdateApiVersionPayload,
} from '@products/uap-standard-proxy/api/api-versions/api-versions.types'

const versionsBase = (apiId: string) =>
    routeUrl('uap-standard-proxy.config-api', `api-configs/${apiId}/versions`)

/** GET /proxy-configs/v1/api-configs/{apiId}/versions — handles both flat-array and { items } shapes */
export const getApiVersions = async (
    ctx: APIRequestContext,
    apiId: string
): Promise<ApiVersionItem[]> => {
    const res = await ctx.get(versionsBase(apiId))
    if (!res.ok()) {
        throw new Error(`getApiVersions failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body) ? body : (body as { items: ApiVersionItem[] }).items
    ) as ApiVersionItem[]
}

/** POST /proxy-configs/v1/api-configs/{apiId}/versions */
export const createApiVersion = async (
    ctx: APIRequestContext,
    apiId: string,
    payload: CreateApiVersionPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(versionsBase(apiId), {
        data: payload,
    })
    if (!res.ok()) {
        throw new Error(`createApiVersion failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        type: 'api-version',
        id: result.id,
        parent: { type: 'api-config', id: apiId },
        description: payload.prefixPath,
        label,
    })
    return result
}

/** PUT /proxy-configs/v1/api-configs/{apiId}/versions/{apiVersionId} */
export const updateApiVersion = async (
    ctx: APIRequestContext,
    apiId: string,
    apiVersionId: string,
    payload: UpdateApiVersionPayload
): Promise<ApiVersionItem> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${versionsBase(apiId)}/${apiVersionId}`, {
        data: payload,
    })
    if (!res.ok()) {
        throw new Error(`updateApiVersion failed (${res.status()})`)
    }
    return res.json() as Promise<ApiVersionItem>
}
