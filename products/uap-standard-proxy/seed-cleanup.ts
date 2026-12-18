import { settings } from '@config'
import type { CleanupTarget } from '@products/registry'
import {
    assertLocalMongoTarget,
    runLocalMongoScript,
} from '@shared/cleanup/local-mongo'

export interface SeedIntegrator {
    id: string
    name: string
    auth0Id: string
}

export function seedIntegratorCleanupScript(
    target: CleanupTarget,
    clientId: string,
    integrators: SeedIntegrator[]
): string {
    if (!clientId || !integrators.length)
        throw new Error('No seed integrators selected')
    if (
        new Set(integrators.map((item) => item.id)).size !== integrators.length
    ) {
        throw new Error('Duplicate seed integrator IDs')
    }
    for (const item of integrators) {
        if (
            !/^[0-9a-f]{24}$/i.test(item.id) ||
            !item.name.startsWith('contracts-routing-pwt-') ||
            item.auth0Id !== clientId
        ) {
            throw new Error(
                'Refusing to remove an integrator outside the seed scope'
            )
        }
    }
    const records = integrators.map(({ id, name }) => ({ id, name }))
    return [
        `const records = ${JSON.stringify(records)}`,
        `const clientId = ${JSON.stringify(clientId)}`,
        `const collection = db.getSiblingDB(${JSON.stringify(target.database)}).getCollection(${JSON.stringify(target.collectionPrefix + 'integrators')})`,
        'const filter = { $or: records.map(item => ({ _id: ObjectId(item.id), name: item.name, auth0Id: clientId })) }',
        'const deleted = collection.deleteMany(filter).deletedCount',
        'const remaining = collection.countDocuments({ _id: { $in: records.map(item => ObjectId(item.id)) } })',
        "print('PWT_SEED_CLEANUP:' + JSON.stringify({ deleted, remaining }))",
        'if (deleted !== records.length || remaining !== 0) quit(1)',
    ].join('\n')
}

export function removeSeedIntegrators(
    clientId: string,
    integrators: SeedIntegrator[]
): number {
    if (!integrators.length) return 0
    if (settings.environment.id !== 'local') {
        throw new Error('MongoDB seed restore is available only in local')
    }
    const target = settings.environment.cleanupTargets['uap-standard-proxy']
    if (!target) throw new Error('UAP cleanup target is unavailable')
    assertLocalMongoTarget(target.database)
    const script = seedIntegratorCleanupScript(target, clientId, integrators)
    const run = runLocalMongoScript(script)
    const line = run.stdout
        .split(/\r?\n/)
        .find((item) => item.startsWith('PWT_SEED_CLEANUP:'))
    let result: { deleted?: number; remaining?: number } | undefined
    try {
        result = line
            ? JSON.parse(line.slice('PWT_SEED_CLEANUP:'.length))
            : undefined
    } catch {
        result = undefined
    }
    if (
        run.status !== 0 ||
        result?.deleted !== integrators.length ||
        result.remaining !== 0
    ) {
        throw new Error(
            'Seed integrator cleanup failed or did not remove every selected record'
        )
    }
    return result.deleted
}
