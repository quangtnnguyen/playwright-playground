import type { Product } from '@products/registry'

export const expressRecoveries: Product = {
    id: 'express-recoveries',
    name: 'Express Recoveries',
    owner: 'CoolKid',
    surfaces: [
        {
            id: 'express-recoveries.api',
            product: 'express-recoveries',
            kind: 'api',
            health: {
                path: '/er-api/health',
                expectStatus: 200,
                timeoutMs: 5000,
            },
        },
        {
            id: 'express-recoveries.web',
            product: 'express-recoveries',
            kind: 'ui',
            health: { path: '/', expectStatus: 200, timeoutMs: 5000 },
        },
        {
            id: 'express-recoveries.legacy-web',
            product: 'express-recoveries',
            kind: 'ui',
            health: { path: '/', expectStatus: 200, timeoutMs: 5000 },
        },
    ],
    identities: [],
}
