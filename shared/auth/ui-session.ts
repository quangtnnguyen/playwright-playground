import { createHash, randomBytes } from 'crypto'
import {
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    renameSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import path from 'path'
import type { Page } from '@playwright/test'
import { settings, surfaceBinding } from '@config'
import {
    identity,
    surface,
    type IdentityId,
    type ProductId,
    type SurfaceId,
} from '@products/registry'

function safeSegment(value: string): string {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(value))
        throw new Error('Invalid UI session path component')
    return value
}

export function uiSessionPath(
    environment: string,
    product: ProductId,
    role: string,
    runId: string
): string {
    if (!/^\d{8}-\d{6}-[0-9a-f]{6}$/.test(runId)) {
        throw new Error('Invalid test run ID')
    }
    return path.resolve(
        '.auth',
        safeSegment(environment),
        runId,
        `${safeSegment(product)}-${safeSegment(role)}.json`
    )
}

function roleDetails(surfaceId: SurfaceId, identityId: IdentityId) {
    const descriptor = surface(surfaceId)
    const user = identity(identityId)
    const binding = surfaceBinding(surfaceId)
    if (
        descriptor.kind !== 'ui' ||
        !binding.available ||
        binding.authMode !== 'real' ||
        user.product !== descriptor.product ||
        !user.role ||
        !descriptor.roles?.includes(identityId) ||
        !descriptor.signIn
    ) {
        throw new Error(
            `UI role is not configured for ${surfaceId}/${identityId}`
        )
    }
    return { descriptor, user, role: user.role }
}

export async function signInRole(
    page: Page,
    surfaceId: SurfaceId,
    identityId: IdentityId
): Promise<void> {
    const { descriptor, user, role } = roleDetails(surfaceId, identityId)
    await descriptor.signIn!(page, user)
    const state = await page.context().storageState()
    const target = uiSessionPath(
        settings.environment.id,
        descriptor.product,
        role,
        settings.runId
    )
    mkdirSync(path.dirname(target), { recursive: true })
    const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`
    try {
        writeFileSync(temporary, JSON.stringify(state), {
            encoding: 'utf8',
            mode: 0o600,
            flag: 'wx',
        })
        renameSync(temporary, target)
    } finally {
        if (existsSync(temporary)) unlinkSync(temporary)
    }
}

export async function recoverUiSession(
    page: Page,
    surfaceId: SurfaceId,
    identityId: IdentityId
): Promise<void> {
    if (surfaceBinding(surfaceId).authMode === 'bypass') return
    const { descriptor, role } = roleDetails(surfaceId, identityId)
    if (!/^\d{8}-\d{6}-[0-9a-f]{6}$/.test(settings.runId)) {
        throw new Error('Invalid test run ID')
    }
    const hash = createHash('sha256')
        .update(`${descriptor.product}\0${role}`)
        .digest('hex')
        .slice(0, 16)
    const directory = path.resolve('.test-runs', settings.runId)
    mkdirSync(directory, { recursive: true })
    const marker = path.join(directory, `ui-refresh-${hash}`)
    try {
        closeSync(openSync(marker, 'wx', 0o600))
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new Error(
                `UI session expired again for ${descriptor.product}/${role}`
            )
        }
        throw error
    }
    await signInRole(page, surfaceId, identityId)
    if (
        descriptor.sessionRejected &&
        (await descriptor.sessionRejected(page))
    ) {
        throw new Error(
            `UI session expired again for ${descriptor.product}/${role}`
        )
    }
}
