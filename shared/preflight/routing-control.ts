import { expect, type APIRequestContext } from '@playwright/test'
import type {
    ProviderSimulator,
    RegisteredRoutingProbe,
} from '@simulator/provider-simulator'

export function routingControlEndpoint(
    baseUrl: string,
    marker: string
): string {
    const url = new URL('/tmis-search', baseUrl)
    url.searchParams.set('pwtRouteProbe', marker)
    return url.toString()
}

export async function routingControlReached(
    context: APIRequestContext,
    path: string,
    proxyCode: string,
    simulator: Pick<ProviderSimulator, 'routingProbeCalls'>,
    probe: RegisteredRoutingProbe
): Promise<boolean> {
    try {
        const response = await context.get(path, {
            headers: { 'X-Api-Provider': proxyCode },
        })
        if (response.status() !== 200) return false
        const body = (await response.json()) as { routeProbe?: unknown }
        if (body?.routeProbe !== probe.marker) return false
        await expect
            .poll(() => simulator.routingProbeCalls(probe), {
                timeout: 1500,
                intervals: [100, 250, 500],
            })
            .toBe(1)
        return true
    } catch {
        return false
    }
}
