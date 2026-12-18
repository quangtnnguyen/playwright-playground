import { test } from '@playwright/test'
import { settings } from '@config'
import type { EnvironmentId } from '@products/registry'

export type SkipCategory =
    | 'missing-identity'
    | 'bypass'
    | 'blocked'
    | 'stub-mode'
    | 'not-available'

export function annotateAndSkip(type: SkipCategory, reason: string): void {
    test.info().annotations.push({ type, description: reason })
    test.skip(true, reason)
}

export function skipInEnvironment(envs: EnvironmentId[], reason: string): void {
    if (envs.includes(settings.environment.id)) {
        annotateAndSkip(
            'not-available',
            `not applicable in ${settings.environment.id}: ${reason}`
        )
    }
}
