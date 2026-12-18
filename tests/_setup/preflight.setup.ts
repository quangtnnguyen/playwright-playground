import { test } from '@playwright/test'
import { runPreflightSurfaces, surfaceBinding } from '@config'
import { surfaces } from '@products/registry'
import { checkSurfaceHealth } from '@shared/preflight/health'
import { annotateAndSkip } from '@shared/reporting/annotations'

for (const item of surfaces.filter(
    (entry) => surfaceBinding(entry.id).available
)) {
    test(
        `health ${item.id}`,
        {
            tag: [
                `@preflight:${item.product}`,
                `@preflight-surface:${item.id}`,
            ],
        },
        async ({}, info) => {
            test.skip(info.project.metadata.product !== item.product)
            const selected = runPreflightSurfaces()
            if (selected && !selected.has(item.id)) {
                annotateAndSkip(
                    'not-available',
                    `surface not selected: ${item.id}`
                )
            }
            await checkSurfaceHealth(item.id)
        }
    )
}
