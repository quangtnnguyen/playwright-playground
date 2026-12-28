import { APIRequestContext } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { trackResource } from '@shared/tracking/resource-tracker'
import {
    ApiConfigItem,
    CreateApiConfigPayload,
    UpdateApiConfigPayload,
} from '@products/uap-standard-proxy/api/api-configs/api-configs.types'

const BASE = routeUrl('uap-standard-proxy.config-api', 'api-configs')

/** GET /proxy-configs/v1/api-configs — handles both flat-array and { items } response shapes */
export const getApiConfigs = async (
    ctx: APIRequestContext
): Promise<ApiConfigItem[]> => {
    const res = await ctx.get(BASE)
    if (!res.ok()) {
        throw new Error(`getApiConfigs failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body) ? body : (body as { items: ApiConfigItem[] }).items
    ) as ApiConfigItem[]
}

/** POST /proxy-configs/v1/api-configs */
export const createApiConfig = async (
    ctx: APIRequestContext,
    payload: CreateApiConfigPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(BASE, { data: payload })
    if (!res.ok()) {
        throw new Error(`createApiConfig failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        id: result.id,
        type: 'api-config',
        description: payload.name,
        label,
    })
    return result
}

/** PUT /proxy-configs/v1/api-configs/{id} */
export const updateApiConfig = async (
    ctx: APIRequestContext,
    id: string,
    payload: UpdateApiConfigPayload
): Promise<ApiConfigItem> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${BASE}/${id}`, { data: payload })
    if (!res.ok()) {
        throw new Error(`updateApiConfig failed (${res.status()})`)
    }
    return res.json() as Promise<ApiConfigItem>
}
