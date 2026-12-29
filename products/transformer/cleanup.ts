import type { CleanupStrategy } from '@products/registry'

export const transformerCleanup: CleanupStrategy = {
    types: {
        transformer: { collection: 'transformers', softDeleted: true },
    },
    deletionOrder: ['transformer'],
}
