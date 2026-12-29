import type { CleanupStrategy } from '@products/registry'

export const uapCleanup: CleanupStrategy = {
    types: {
        provider: { collection: 'providers', softDeleted: true },
        integrator: { collection: 'integrators', deleteSupported: false },
        'api-config': { collection: 'apis', deleteSupported: false },
        'api-version': {
            parent: 'api-config',
            embedded: true,
            deleteSupported: false,
        },
        'provider-endpoint': {
            parent: 'api-config',
            embedded: true,
            softDeleted: true,
        },
        'mapper-config': { collection: 'mapperConfigs', softDeleted: true },
        'mapper-snapshot': {
            collection: 'mapperConfigSnapshots',
            parent: 'mapper-config',
            softDeleted: true,
        },
    },
    deletionOrder: [
        'mapper-snapshot',
        'mapper-config',
        'provider-endpoint',
        'api-version',
        'api-config',
        'integrator',
        'provider',
    ],
}
