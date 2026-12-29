/** The typed route table; the data lives in provider-routes.cjs so the gateway can load it too. */
export interface ProviderRoute {
    id: string
    envPrefix: string
    businessRoutes: string[]
    tokenPath: string
    faultTokenPath: string
    accessToken: string
    tokenScope: string
}

const { PROVIDER_ROUTES } = require('@simulator/provider-routes.cjs') as {
    PROVIDER_ROUTES: ProviderRoute[]
}

export { PROVIDER_ROUTES }

export function providerRoute(id: string): ProviderRoute {
    const route = PROVIDER_ROUTES.find((item) => item.id === id)
    if (!route) throw new Error(`Unknown simulated provider: ${id}`)
    return route
}
