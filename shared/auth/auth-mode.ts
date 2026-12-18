import { settings, surfaceBinding } from '@config'
import { test } from '@playwright/test'
import type { SurfaceId } from '@products/registry'
import { annotateAndSkip } from '@shared/reporting/annotations'

export function recordBypass(id: SurfaceId): void {
    let info
    try {
        info = test.info()
    } catch {
        return
    }
    if (
        !info.annotations.some(
            (annotation) =>
                annotation.type === 'surface-bypass' &&
                annotation.description === id
        )
    ) {
        info.annotations.push({ type: 'surface-bypass', description: id })
    }
}

export function requireRealAuth(id: SurfaceId): void {
    if (surfaceBinding(id).authMode === 'bypass') {
        recordBypass(id)
        annotateAndSkip(
            'bypass',
            `real sign-in disabled: ${id} runs in bypass mode in ${settings.environment.id}`
        )
    }
}
