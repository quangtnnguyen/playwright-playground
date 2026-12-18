import {
    existsSync,
    mkdirSync,
    readdirSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import path from 'path'
import type { FullConfig } from '@playwright/test'
import { settings } from '@config'
import type { ProductId } from '@products/registry'
import { renderMongoScript } from '@shared/cleanup/mongo-script'
import {
    needingCleanup,
    readEvents,
    type ResourceEvent,
} from '@shared/tracking/resource-tracker'
export default async function globalTeardown(
    config?: FullConfig
): Promise<void> {
    const events = readEvents()
    const seedApply =
        settings.seedMode === 'apply' &&
        Boolean(
            config?.filteredProjects.some((project) => project.name === 'seed')
        )
    const pending = needingCleanup(events)
    const retained = seedApply
        ? pending.filter((item) => item.label === 'seed-prerequisites')
        : []
    const remaining = pending.filter((item) => !retained.includes(item))
    const created = [
        ...new Map(
            events
                .filter((item) => item.event === 'created')
                .map((item) => [
                    `${item.product}:${item.type}:${item.id}`,
                    item,
                ])
        ).values(),
    ]
    const products = [...new Set(created.map((item) => item.product))]

    for (const product of products) {
        const productCreated = created.filter(
            (item) => item.product === product
        )
        const productRemaining = remaining.filter(
            (item) => item.product === product
        )
        const productRetained = retained.filter(
            (item) => item.product === product
        )
        console.log(
            `[cleanup] ${product}: created ${productCreated.length}, cleaned in suite ${productCreated.length - productRemaining.length - productRetained.length}, needing script ${productRemaining.length}`
        )
        for (const resource of productRetained) {
            console.log(
                `[cleanup] Seed prerequisite retained: ${resource.type} ${resource.id}`
            )
        }
        if (productRemaining.length) writeScript(product, productRemaining)
    }

    const runDir = path.resolve('.test-runs', settings.runId)
    const tracker = path.join(runDir, 'resources.ndjson')
    if (existsSync(tracker)) unlinkSync(tracker)
    if (existsSync(runDir)) {
        for (const entry of readdirSync(runDir, { withFileTypes: true })) {
            if (
                entry.isFile() &&
                /^ui-refresh-[0-9a-f]{16}$/.test(entry.name)
            ) {
                unlinkSync(path.join(runDir, entry.name))
            }
        }
        try {
            rmdirSync(runDir)
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY')
                throw error
        }
    }
}

function writeScript(product: ProductId, resources: ResourceEvent[]): void {
    const environment = settings.environment
    const target = environment.cleanupTargets[product]
    if (!target) throw new Error(`No cleanup target for ${product}`)
    if (!/^[a-z0-9-]+$/.test(environment.id)) {
        throw new Error('Invalid environment ID for cleanup output')
    }
    const directory = path.resolve(
        'db-cleanup-scripts',
        environment.id,
        product
    )
    const filename = `${new Date().toISOString().slice(0, 10)}-${settings.runId}.js`
    mkdirSync(directory, { recursive: true })
    const script = renderMongoScript(
        product,
        environment.id,
        settings.runId,
        target,
        resources
    )
    writeFileSync(path.join(directory, filename), script, {
        encoding: 'utf8',
        flag: 'wx',
    })
    console.log(
        `[cleanup] Created -> db-cleanup-scripts/${environment.id}/${product}/${filename} (${resources.length} resources)`
    )
}
