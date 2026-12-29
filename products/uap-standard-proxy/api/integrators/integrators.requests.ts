import { APIRequestContext } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { markCleaned, trackResource } from '@shared/tracking/resource-tracker'
import {
    IntegratorItem,
    CreateIntegratorPayload,
    UpdateIntegratorPayload,
} from '@products/uap-standard-proxy/api/integrators/integrators.types'

const BASE = routeUrl('uap-standard-proxy.config-api', 'integrators')

/** GET /proxy-configs/v1/integrators — handles both flat-array and { items } response shapes */
export const getIntegrators = async (
    ctx: APIRequestContext
): Promise<IntegratorItem[]> => {
    const res = await ctx.get(BASE)
    if (!res.ok()) {
        throw new Error(`getIntegrators failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body) ? body : (body as { items: IntegratorItem[] }).items
    ) as IntegratorItem[]
}

/** POST /proxy-configs/v1/integrators */
export const createIntegrator = async (
    ctx: APIRequestContext,
    payload: CreateIntegratorPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(BASE, { data: payload })
    if (!res.ok()) {
        throw new Error(`createIntegrator failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        id: result.id,
        type: 'integrator',
        description: payload.name,
        label,
    })
    return result
}

/** PUT /proxy-configs/v1/integrators/{id} */
export const updateIntegrator = async (
    ctx: APIRequestContext,
    id: string,
    payload: UpdateIntegratorPayload
): Promise<IntegratorItem> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${BASE}/${id}`, { data: payload })
    if (!res.ok()) {
        throw new Error(`updateIntegrator failed (${res.status()})`)
    }
    return res.json() as Promise<IntegratorItem>
}

/** DELETE /proxy-configs/v1/integrators/{id} */
export const deleteIntegrator = async (
    ctx: APIRequestContext,
    id: string
): Promise<void> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(`${BASE}/${id}`)
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteIntegrator failed (${res.status()})`)
    }
    markCleaned({ product: 'uap-standard-proxy', type: 'integrator', id })
}
