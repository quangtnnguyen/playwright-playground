import type { Product } from '@products/registry'

export const contractsRouting: Product = {
    id: 'contracts-routing',
    name: 'Contracts Routing',
    owner: 'CoolKid',
    surfaces: [
        {
            id: 'contracts-routing.api',
            product: 'contracts-routing',
            kind: 'api',
            urlVar: 'CONTRACTS_ROUTING_API_URL',
            alternativeIdentities: ['contracts-routing-no-cancel-scope'],
            health: {
                path: '/__local/config',
                expectStatus: 200,
                timeoutMs: 5000,
            },
        },
    ],
    identities: [
        {
            id: 'contracts-routing-no-cancel-scope',
            product: 'contracts-routing',
            provider: 'auth0-dev',
            clientIdVars: ['CONTRACTS_ROUTING_NO_SCOPE_CLIENT_ID'],
            clientSecretVars: ['CONTRACTS_ROUTING_NO_SCOPE_CLIENT_SECRET'],
            scopes: [],
        },
    ],
}
