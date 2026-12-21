'use strict'

/**
 * The route table of every simulated provider, shared by the gateway (plain Node, in the
 * container) and the TypeScript adapter. One shared gateway and WireMock serve all providers;
 * a provider is a set of routes plus its token endpoint and credentials.
 *
 * To add a provider:
 * 1. Add an entry here (URLs must not collide with another provider's).
 * 2. Add its `<ENV_PREFIX>_SIM_CLIENT_ID` and `<ENV_PREFIX>_SIM_CLIENT_SECRET` to the gateway
 *    `environment` in compose.yaml and to `.env.example`.
 * 3. Add its profile under `simulator/<id>/` and register it in `registry.ts`.
 *
 * The routes are the provider's real URLs as configured in the product under test, so an
 * existing provider's routes must not be renamed.
 */

/**
 * @typedef {object} ProviderRoute
 * @property {string} id Provider ID, also the folder name under `simulator/`.
 * @property {string} envPrefix Prefix of the `_SIM_CLIENT_ID` / `_SIM_CLIENT_SECRET` variables.
 * @property {string[]} businessRoutes Exact paths forwarded to WireMock.
 * @property {string} tokenPath Token endpoint, answered by the gateway.
 * @property {string} faultTokenPath Token endpoint of the always-failing provider (401).
 * @property {string} accessToken The token the token endpoint issues. Never recorded or logged.
 * @property {string} tokenScope Scope reported with the issued token.
 */

/** @type {ProviderRoute[]} */
const PROVIDER_ROUTES = [
    {
        id: 'tmis',
        envPrefix: 'TMIS',
        businessRoutes: ['/tmis-search', '/tmis-quote', '/tmis-cancel'],
        tokenPath: '/tmis-token',
        faultTokenPath: '/tmis-token-fault',
        accessToken: 'mock-tmis-token',
        tokenScope: 'API_Accesstoken',
    },
]

/** The route and credentials of each provider, read from `env` (`<PREFIX>_SIM_CLIENT_*`). */
function providersFromEnv(env, routes = PROVIDER_ROUTES) {
    return routes.map((route) => ({
        ...route,
        clientId: env[`${route.envPrefix}_SIM_CLIENT_ID`] || 'mock-client',
        clientSecret:
            env[`${route.envPrefix}_SIM_CLIENT_SECRET`] || 'mock-secret',
    }))
}

module.exports = { PROVIDER_ROUTES, providersFromEnv }
