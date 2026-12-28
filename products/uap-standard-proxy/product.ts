import type { Product } from '@products/registry'
import { uapCleanup } from '@products/uap-standard-proxy/cleanup'

export const uapStandardProxy: Product = {
    id: 'uap-standard-proxy',
    name: 'UAP Standard Proxy',
    owner: 'CoolKid',
    surfaces: [
        {
            id: 'uap-standard-proxy.config-api',
            product: 'uap-standard-proxy',
            kind: 'api',
            basePath: 'proxy-configs/v1',
            urlVar: 'UAP_CONFIG_API_URL',
            alternativeIdentities: ['uap-config-reader'],
            health: {
                path: '/proxy-configs/v1/health',
                expectStatus: 200,
                timeoutMs: 5000,
            },
        },
        {
            id: 'uap-standard-proxy.proxy-runtime',
            product: 'uap-standard-proxy',
            kind: 'api',
            urlVar: 'UAP_PROXY_RUNTIME_URL',
            alternativeIdentities: ['uap-config-admin'],
            health: { path: '/health', expectStatus: 200, timeoutMs: 5000 },
        },
        {
            id: 'uap-standard-proxy.config-ui',
            product: 'uap-standard-proxy',
            kind: 'ui',
            health: { path: '/', expectStatus: 200, timeoutMs: 5000 },
        },
    ],
    identities: [
        {
            id: 'uap-config-admin',
            product: 'uap-standard-proxy',
            provider: 'uap-config-issuer',
            clientIdVars: ['UAP_CONFIG_CLIENT_ID', 'AUTH_CLIENT_ID'],
            clientSecretVars: [
                'UAP_CONFIG_CLIENT_SECRET',
                'AUTH_CLIENT_SECRET',
            ],
            scopes: ['read:configs', 'write:configs'],
        },
        {
            id: 'uap-integrator-contracts-routing',
            product: 'uap-standard-proxy',
            provider: 'auth0-dev',
            clientIdVars: ['UAP_INTEGRATOR_CLIENT_ID'],
            clientSecretVars: ['UAP_INTEGRATOR_CLIENT_SECRET'],
            scopes: [],
        },
        {
            id: 'uap-config-reader',
            product: 'uap-standard-proxy',
            provider: 'uap-config-issuer',
            clientIdVars: ['UAP_CONFIG_READER_CLIENT_ID'],
            clientSecretVars: ['UAP_CONFIG_READER_CLIENT_SECRET'],
            scopes: ['read:configs'],
        },
    ],
    cleanup: uapCleanup,
}
