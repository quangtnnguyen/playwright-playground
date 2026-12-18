import type { Product } from '../registry'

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
            health: {
                path: '/__local/config',
                expectStatus: 200,
                timeoutMs: 5000,
            },
        },
    ],
    identities: [],
}
