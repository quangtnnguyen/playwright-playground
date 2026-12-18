import { request } from '@playwright/test'
import { surfaceBinding } from '@config'
import { surface, type SurfaceId } from '@products/registry'
import { withSlot } from '@shared/http/serial-slot'

export async function checkSurfaceHealth(id: SurfaceId): Promise<void> {
    const binding = surfaceBinding(id)
    if (!binding.available || !binding.baseUrl) {
        throw new Error(`Surface is not available: ${id}`)
    }
    const health = surface(id).health
    const url = new URL(health.path, binding.baseUrl).toString()
    const context = await request.newContext()
    try {
        let response
        try {
            const get = () =>
                context.get(url, { timeout: health.timeoutMs || 5000 })
            response = binding.serialRequests
                ? await withSlot(id, get)
                : await get()
        } catch {
            throw new Error(`blocked by preflight: ${id} unreachable at ${url}`)
        }
        if (response.status() !== health.expectStatus) {
            throw new Error(
                `blocked by preflight: ${id} returned ${response.status()} at ${url}`
            )
        }
    } finally {
        await context.dispose()
    }
}
