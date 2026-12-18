import type { CleanupStrategy } from '../registry'

export const transformerCleanup: CleanupStrategy = {
    types: {
        transformer: { collection: 'transformers', softDeleted: true },
    },
    deletionOrder: ['transformer'],
}
