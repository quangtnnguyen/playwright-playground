import type { Product } from '@products/registry'
import { transformerCleanup } from '@products/transformer/cleanup'

export const transformer: Product = {
    id: 'transformer',
    name: 'Transformer',
    owner: 'CoolKid',
    surfaces: [
        {
            id: 'transformer.api',
            product: 'transformer',
            kind: 'api',
            basePath: 'transformers/v1',
            urlVar: 'TRANSFORMER_API_URL',
            health: {
                path: '/transformers/v1/health',
                expectStatus: 200,
                timeoutMs: 5000,
            },
        },
    ],
    identities: [
        {
            id: 'transformer-admin',
            product: 'transformer',
            provider: 'auth0-dev',
            clientIdVars: ['TRANSFORMER_CLIENT_ID', 'AUTH_CLIENT_ID'],
            clientSecretVars: [
                'TRANSFORMER_CLIENT_SECRET',
                'AUTH_CLIENT_SECRET',
            ],
            scopes: ['read:configs', 'write:configs'],
        },
    ],
    cleanup: transformerCleanup,
}
