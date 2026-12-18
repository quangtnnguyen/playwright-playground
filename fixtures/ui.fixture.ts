import { existsSync } from 'fs'
import { test as base, type Page } from '@playwright/test'
import { settings, surfaceBinding } from '@config'
import {
    productOf,
    surface,
    type Identity,
    type SurfaceId,
} from '@products/registry'
import { requireIdentity } from '@shared/auth/identities'
import { recordBypass } from '@shared/auth/auth-mode'
import { recoverUiSession, uiSessionPath } from '@shared/auth/ui-session'

type UiFixtures = {
    uiSurface: SurfaceId | undefined
    role: string | undefined
    recoverSession: () => Promise<void>
    pageModels: Record<string, object>
}

function roleIdentity(surfaceId: SurfaceId, role: string): Identity {
    const descriptor = surface(surfaceId)
    const user = productOf(surfaceId).identities.find(
        (candidate) =>
            candidate.role === role && descriptor.roles?.includes(candidate.id)
    )
    if (!user) throw new Error(`Unknown UI role ${role} for ${surfaceId}`)
    return user
}

export const test = base.extend<UiFixtures>({
    uiSurface: [undefined, { option: true }],
    role: [undefined, { option: true }],
    storageState: async ({ uiSurface, role }, use) => {
        if (uiSurface && surfaceBinding(uiSurface).authMode === 'bypass') {
            recordBypass(uiSurface)
            await use(undefined)
            return
        }
        if (!uiSurface || !role) {
            await use(undefined)
            return
        }
        const user = roleIdentity(uiSurface, role)
        requireIdentity(user.id)
        const session = uiSessionPath(
            settings.environment.id,
            user.product,
            role,
            settings.runId
        )
        if (!existsSync(session))
            throw new Error(`UI session is missing for ${user.product}/${role}`)
        await use(session)
    },
    recoverSession: async ({ page, uiSurface, role }, use) => {
        await use(async () => {
            if (uiSurface && surfaceBinding(uiSurface).authMode === 'bypass') {
                return
            }
            if (!uiSurface || !role)
                throw new Error(
                    'UI surface and role are required for session recovery'
                )
            const user = roleIdentity(uiSurface, role)
            await recoverUiSession(page, uiSurface, user.id)
        })
    },
    pageModels: async ({ page, uiSurface, recoverSession }, use) => {
        if (!uiSurface)
            throw new Error('UI surface is required for page models')
        const factory = surface(uiSurface).pageModels
        if (!factory)
            throw new Error(`No page models registered for ${uiSurface}`)
        await use(factory(page as Page, recoverSession))
    },
})
