import { test } from '@playwright/test'
import { surfaceBinding } from '@config'
import { identity, surfaces } from '@products/registry'
import { requireIdentity } from '@shared/auth/identities'
import { signInRole } from '@shared/auth/ui-session'

export { signInRole } from '@shared/auth/ui-session'

const registered = new Set<string>()
for (const item of surfaces) {
    const binding = surfaceBinding(item.id)
    if (item.kind !== 'ui' || !binding.available || binding.authMode !== 'real')
        continue
    for (const id of item.roles ?? []) {
        const role = identity(id)
        if (role.product !== item.product || !role.role) {
            throw new Error(`Invalid UI role ${id} for ${item.id}`)
        }
        const key = `${item.product}:${role.role}`
        if (registered.has(key)) continue
        registered.add(key)
        test(
            `sign in ${item.id}/${id}`,
            { tag: `@ui-session:${item.product}` },
            async ({ page }, info) => {
                test.skip(info.project.metadata.product !== item.product)
                requireIdentity(id)
                await signInRole(page, item.id, id)
            }
        )
    }
}
