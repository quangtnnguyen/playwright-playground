import type { FullConfig, FullProject } from '@playwright/test'
import { settings } from '@config'
import { validateEnvironment } from '@config/validate'
import { identity, surfaces } from '@products/registry'
import { resolveIdentity } from '@shared/auth/identities'
import { startTokenBroker } from '@shared/auth/token-broker'
import { getTokenRecord, tokenCacheKey } from '@shared/auth/token-manager'

export default async function globalSetup(
    config: FullConfig
): Promise<() => Promise<void>> {
    const byName = new Map(
        config.projects.map((project) => [project.name, project])
    )
    const selected = new Map<string, FullProject>()
    const queue = [...config.filteredProjects]
    while (queue.length) {
        const project = queue.shift()!
        if (selected.has(project.name)) continue
        selected.set(project.name, project)
        for (const dependency of project.dependencies) {
            const target = byName.get(dependency)
            if (!target)
                throw new Error(`Unknown project dependency: ${dependency}`)
            queue.push(target)
        }
    }
    const rootProjects = config.filteredProjects
    const hasSurfaceSelection = rootProjects.some((project) =>
        Array.isArray(project.metadata.surfaces)
    )
    const selectedSurfaces = new Set(
        rootProjects.flatMap((project) =>
            Array.isArray(project.metadata.surfaces)
                ? (project.metadata.surfaces as string[])
                : []
        )
    )
    const selectedVars = new Set(
        surfaces.flatMap((item) =>
            selectedSurfaces.has(item.id) && item.urlVar ? [item.urlVar] : []
        )
    )
    const projects = [...selected.values()].map((project) => {
        if (
            !hasSurfaceSelection ||
            !project.name.endsWith('-preflight') ||
            !Array.isArray(project.metadata.requires)
        ) {
            return project
        }
        return {
            ...project,
            metadata: {
                ...project.metadata,
                requires: (project.metadata.requires as string[]).filter(
                    (name) => selectedVars.has(name)
                ),
            },
        }
    })
    const errors = validateEnvironment(
        settings.environment,
        projects,
        process.env
    )
    if (errors.length) throw new Error(errors.join('\n'))
    const broker = await startTokenBroker(async (id, key) => {
        const descriptor = identity(id)
        const resolved = resolveIdentity(id)
        if (
            resolved.status !== 'available' ||
            tokenCacheKey(
                descriptor,
                resolved.provider,
                resolved.credentials
            ) !== key
        ) {
            throw new Error('Identity configuration mismatch')
        }
        return getTokenRecord(
            descriptor,
            resolved.provider,
            resolved.credentials
        )
    })
    const previousUrl = process.env.PWT_RUN_TOKEN_BROKER_URL
    const previousToken = process.env.PWT_RUN_TOKEN_BROKER_TOKEN
    const previousSurfaces = process.env.PWT_RUN_PREFLIGHT_SURFACES
    process.env.PWT_RUN_TOKEN_BROKER_URL = broker.url
    process.env.PWT_RUN_TOKEN_BROKER_TOKEN = broker.capability
    if (hasSurfaceSelection) {
        process.env.PWT_RUN_PREFLIGHT_SURFACES = JSON.stringify([
            ...selectedSurfaces,
        ])
    } else {
        delete process.env.PWT_RUN_PREFLIGHT_SURFACES
    }
    return async () => {
        await broker.close()
        if (previousUrl === undefined)
            delete process.env.PWT_RUN_TOKEN_BROKER_URL
        else process.env.PWT_RUN_TOKEN_BROKER_URL = previousUrl
        if (previousToken === undefined)
            delete process.env.PWT_RUN_TOKEN_BROKER_TOKEN
        else process.env.PWT_RUN_TOKEN_BROKER_TOKEN = previousToken
        if (previousSurfaces === undefined)
            delete process.env.PWT_RUN_PREFLIGHT_SURFACES
        else process.env.PWT_RUN_PREFLIGHT_SURFACES = previousSurfaces
    }
}
