import { APIRequestContext, type APIResponse } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { markCleaned, trackResource } from '@shared/tracking/resource-tracker'
import {
    MapperConfigItem,
    CreateMapperConfigPayload,
    UpdateMapperConfigPayload,
    MapperSnapshotItem,
    CreateMapperSnapshotPayload,
    ProxyMapperConfig,
} from '@products/uap-standard-proxy/api/mappers/mappers.types'

const BASE = routeUrl('uap-standard-proxy.config-api', 'mappers')

/** GET /proxy-configs/v1/mappers — handles both flat-array and { items } response shapes */
export const getMapperConfigs = async (
    ctx: APIRequestContext
): Promise<MapperConfigItem[]> => {
    const res = await ctx.get(BASE)
    if (!res.ok()) {
        throw new Error(`getMapperConfigs failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body)
            ? body
            : (body as { items: MapperConfigItem[] }).items
    ) as MapperConfigItem[]
}

/** POST /proxy-configs/v1/mappers */
export const createMapperConfig = async (
    ctx: APIRequestContext,
    payload: CreateMapperConfigPayload,
    label?: string
): Promise<{ id: string }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(BASE, { data: payload })
    if (!res.ok()) {
        throw new Error(`createMapperConfig failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string }
    trackResource({
        product: 'uap-standard-proxy',
        id: result.id,
        type: 'mapper-config',
        description: `integrator=${payload.integratorId} endpoint=${payload.providerApiEndpointId}`,
        label,
    })
    for (const snapshot of await getMapperSnapshots(ctx, result.id)) {
        trackResource({
            product: 'uap-standard-proxy',
            id: snapshot.id,
            type: 'mapper-snapshot',
            parent: { type: 'mapper-config', id: result.id },
            description: `snapshot of ${result.id}`,
            label,
        })
    }
    return result
}

/** PUT /proxy-configs/v1/mappers/{mapperConfigId} */
export const updateMapperConfig = async (
    ctx: APIRequestContext,
    mapperConfigId: string,
    payload: UpdateMapperConfigPayload
): Promise<MapperConfigItem> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${BASE}/${mapperConfigId}`, { data: payload })
    if (!res.ok()) {
        throw new Error(`updateMapperConfig failed (${res.status()})`)
    }
    return res.json() as Promise<MapperConfigItem>
}

/** DELETE /proxy-configs/v1/mappers/{mapperConfigId} */
export const deleteMapperConfig = async (
    ctx: APIRequestContext,
    mapperConfigId: string
): Promise<APIResponse> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(`${BASE}/${mapperConfigId}`)
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteMapperConfig failed (${res.status()})`)
    }
    markCleaned({
        product: 'uap-standard-proxy',
        type: 'mapper-config',
        id: mapperConfigId,
    })
    return res
}

/** GET /proxy-configs/v1/mappers/{mapperConfigId}/snapshots — handles both flat-array and { items } shapes */
export const getMapperSnapshots = async (
    ctx: APIRequestContext,
    mapperConfigId: string
): Promise<MapperSnapshotItem[]> => {
    const res = await ctx.get(`${BASE}/${mapperConfigId}/snapshots`)
    if (!res.ok()) {
        throw new Error(`getMapperSnapshots failed (${res.status()})`)
    }
    const body = await res.json()
    return (
        Array.isArray(body)
            ? body
            : (body as { items: MapperSnapshotItem[] }).items
    ) as MapperSnapshotItem[]
}

/** POST /proxy-configs/v1/mappers/{mapperConfigId}/snapshots */
export const createMapperSnapshot = async (
    ctx: APIRequestContext,
    mapperConfigId: string,
    payload: CreateMapperSnapshotPayload,
    label?: string
): Promise<{ id: string; version: number }> => {
    assertDataChangesAllowed()
    const res = await ctx.post(`${BASE}/${mapperConfigId}/snapshots`, {
        data: payload,
    })
    if (!res.ok()) {
        throw new Error(`createMapperSnapshot failed (${res.status()})`)
    }
    const result = (await res.json()) as { id: string; version: number }
    trackResource({
        product: 'uap-standard-proxy',
        type: 'mapper-snapshot',
        id: result.id,
        parent: { type: 'mapper-config', id: mapperConfigId },
        description: `snapshot of ${mapperConfigId}`,
        label,
    })
    return result
}

/** DELETE /proxy-configs/v1/mappers/{mapperConfigId}/snapshots/{snapshotId} */
export const deleteMapperSnapshot = async (
    ctx: APIRequestContext,
    mapperConfigId: string,
    snapshotId: string
): Promise<void> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(
        `${BASE}/${mapperConfigId}/snapshots/${snapshotId}`
    )
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteMapperSnapshot failed (${res.status()})`)
    }
    markCleaned({
        product: 'uap-standard-proxy',
        type: 'mapper-snapshot',
        id: snapshotId,
    })
}

/** GET /proxy-configs/v1/mappers/{endpointId}/{integratorId} — response shape unknown until tested */
export const getProxyMapperConfig = async (
    ctx: APIRequestContext,
    endpointId: string,
    integratorId: string
): Promise<ProxyMapperConfig> => {
    const res = await ctx.get(`${BASE}/${endpointId}/${integratorId}`)
    if (!res.ok()) {
        throw new Error(`getProxyMapperConfig failed (${res.status()})`)
    }
    return res.json() as Promise<ProxyMapperConfig>
}
