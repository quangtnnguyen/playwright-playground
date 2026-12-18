import { createHash } from 'crypto'
import { execFile } from 'child_process'
import path from 'path'
import { promisify } from 'util'
import type { APIRequestContext } from '@playwright/test'
import { test } from '@fixtures'
import { readVar, settings } from '@config'
import type { IdentityId } from '@products/registry'
import {
    createIntegrator,
    getIntegrators,
    getProviderEndpoints,
} from '@products/uap-standard-proxy/api'
import { removeSeedIntegrators } from '@products/uap-standard-proxy/seed-cleanup'
import { changeCapturedTmisOrigins } from '@products/uap-standard-proxy/seed-repoint'
import {
    assertTmisOriginTarget,
    captureTmisOrigins,
    readTmisOriginState,
    removeTmisOriginState,
    tmisOriginsMatch,
    withTmisOriginLock,
    writeTmisOriginState,
    type TmisEndpointOrigin,
} from '@products/uap-standard-proxy/seed-origins'
import { requireIdentity, resolveIdentity } from '@shared/auth/identities'
import { assertLocalMongoTarget } from '@shared/cleanup/local-mongo'
import {
    checkPrerequisite,
    checkSafeTmisRestore,
    checkTmisOrigins,
} from '@shared/preflight/prerequisites'
import { annotateAndSkip } from '@shared/reporting/annotations'
import type { PrerequisiteId } from '@relationships/map'

const execFileAsync = promisify(execFile)
type Status =
    | 'already-present'
    | 'created'
    | 'repointed'
    | 'restored'
    | 'removed'
    | 'manual-action-required'
    | 'error'
interface Outcome {
    status: Status
    detail: string
    missingIdentity?: IdentityId
}
const outcomes: Array<{ id: PrerequisiteId } & Outcome> = []

async function tmisEndpoints(
    context: APIRequestContext
): Promise<TmisEndpointOrigin[]> {
    const groups = (await getProviderEndpoints(context, {
        proxyCode: 'TMIS',
    })) as Array<{
        prefixPath: string
        providerApiEndpoints: TmisEndpointOrigin[]
    }>
    for (const route of ['v1/search', 'v1/cancel/quotes', 'v1/cancel']) {
        const group = groups.find(
            (item) => item.prefixPath.replace(/^\/+|\/+$/g, '') === route
        )
        if (
            !group ||
            !Array.isArray(group.providerApiEndpoints) ||
            !group.providerApiEndpoints.length
        ) {
            throw new Error('TMIS endpoint selection is incomplete')
        }
    }
    if (groups.some((group) => !Array.isArray(group.providerApiEndpoints))) {
        throw new Error('Invalid TMIS endpoint selection')
    }
    return groups.flatMap((group) => group.providerApiEndpoints)
}

async function backupTmisConfig(
    projectDir: string,
    database: string
): Promise<void> {
    const backup = await execFileAsync(
        'docker',
        [
            'compose',
            '--project-directory',
            projectDir,
            '-f',
            path.join(projectDir, 'compose.yaml'),
            'run',
            '--rm',
            '--no-deps',
            '--entrypoint',
            'sh',
            '-e',
            'LABEL=before-pwt-repoint',
            '-e',
            'MONGO_URL=mongodb://mongo:27017/?replicaSet=rs0',
            '-e',
            `MONGO_DB=${database}`,
            'mongo-backup',
            '-c',
            'umask 077; exec sh /usr/local/bin/mongo-backup.sh',
        ],
        { timeout: 60_000, windowsHide: true }
    )
    if (!/^backup written:/m.test(backup.stdout)) {
        throw new Error('MongoDB backup was not confirmed')
    }
    console.log('MongoDB backup completed before scoped TMIS origin update')
}

function missingIdentity(id: IdentityId): Outcome | undefined {
    const identity = resolveIdentity(id)
    return identity.status === 'missing'
        ? {
              status: 'manual-action-required',
              detail: identity.reason,
              missingIdentity: id,
          }
        : undefined
}

async function seedCase(
    id: PrerequisiteId,
    action: () => Promise<Outcome>
): Promise<void> {
    let outcome: Outcome
    try {
        outcome = await action()
    } catch (error) {
        const manual = new Set([
            'Another TMIS seed operation holds the origin lock',
            'Invalid TMIS origin state; inspect the backup manually',
            'TMIS origin state does not match the target',
            'Unexpected TMIS endpoint origin',
            'Cannot verify the fis-local configuration API target',
            'Cannot verify the fis-local MongoDB target for uap-config-api',
            'Cannot verify the fis-local MongoDB target for uap-proxy',
            'FIS_LOCAL_DIR does not match the running uap-config-api project',
            'FIS_LOCAL_DIR does not match the running uap-proxy project',
        ])
        const status =
            error instanceof Error
                ? error.message.match(/\(\d{3}\)/)?.[0]
                : undefined
        outcome =
            error instanceof Error && manual.has(error.message)
                ? { status: 'manual-action-required', detail: error.message }
                : {
                      status: 'error',
                      detail: `${id} operation failed${status ? ` ${status}` : ''}`,
                  }
    }
    outcomes.push({ id, ...outcome })
    test.info().annotations.push({
        type: 'seed',
        description: `${id}: ${outcome.status} - ${outcome.detail}`,
    })
    if (outcome.status === 'error') throw new Error(`${id}: ${outcome.detail}`)
    if (outcome.status === 'manual-action-required') {
        if (outcome.missingIdentity) requireIdentity(outcome.missingIdentity)
        annotateAndSkip(
            'not-available',
            `${id}: manual action: ${outcome.detail}`
        )
    }
}

test.describe.serial('seed environment prerequisites', () => {
    test.afterAll(() => {
        console.log('\nSeed prerequisite outcomes:')
        for (const outcome of outcomes) {
            console.log(`${outcome.id} | ${outcome.status} | ${outcome.detail}`)
        }
    })

    test('P1 Contracts Routing configuration', async ({ surfaceContext }) => {
        await seedCase('P1', async () => {
            if (settings.seedMode === 'restore')
                return {
                    status: 'already-present',
                    detail: 'no restore action',
                }
            const contractsRouting = await surfaceContext(
                'contracts-routing.api'
            )
            const check = await checkPrerequisite('P1', { contractsRouting })
            if (check.status === 'unknown')
                throw new Error('P1 verification failed')
            return check.status === 'present'
                ? { status: 'already-present', detail: check.reason }
                : {
                      status: 'manual-action-required',
                      detail: 'run docker compose run --rm cr-migrations in FIS_LOCAL_DIR',
                  }
        })
    })

    test('P2 UAP integrator', async ({ surfaceContext }) => {
        await seedCase('P2', async () => {
            const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
            if (!clientId)
                return {
                    status: 'manual-action-required',
                    detail: 'set UAP_INTEGRATOR_CLIENT_ID',
                }
            const missing = missingIdentity('uap-config-admin')
            if (missing) return missing
            const config = await surfaceContext(
                'uap-standard-proxy.config-api',
                { identity: 'uap-config-admin' }
            )
            const integrators = await getIntegrators(config)
            if (settings.seedMode === 'restore') {
                const owned = integrators.filter(
                    (item) =>
                        item.name.startsWith('contracts-routing-pwt-') &&
                        item.auth0Id === clientId
                )
                if (!owned.length)
                    return {
                        status: 'already-present',
                        detail: 'no seed-owned integrators',
                    }
                const count = removeSeedIntegrators(clientId, owned)
                return {
                    status: 'removed',
                    detail: `${count} seed-owned integrator(s)`,
                }
            }
            const existing = integrators.find(
                (item) => item.auth0Id === clientId
            )
            if (existing) {
                if (
                    existing.isActive &&
                    (existing.hasUnlimitedProviderAccess ||
                        (existing.allowedProviderProxyCodes ?? []).includes(
                            'TMIS'
                        ))
                ) {
                    return {
                        status: 'already-present',
                        detail: 'matching TMIS integrator exists',
                    }
                }
                return {
                    status: 'manual-action-required',
                    detail: 'matching integrator must be enabled and allowed to access TMIS',
                }
            }
            const suffix = createHash('sha256')
                .update(clientId)
                .digest('hex')
                .slice(0, 12)
            await createIntegrator(
                config,
                {
                    name: `contracts-routing-pwt-${suffix}`,
                    description: 'Playwright Contracts Routing prerequisite',
                    auth0Id: clientId,
                    allowedProviderProxyCodes: ['TMIS'],
                    isActive: true,
                    hasUnlimitedProviderAccess: false,
                    isInternal: true,
                },
                'seed-prerequisites'
            )
            return { status: 'created', detail: 'seed-owned TMIS integrator' }
        })
    })

    test('P3 TMIS configuration', async ({ surfaceContext }) => {
        await seedCase('P3', async () => {
            if (settings.seedMode === 'restore')
                return {
                    status: 'already-present',
                    detail: 'no restore action',
                }
            if (!readVar('UAP_INTEGRATOR_CLIENT_ID'))
                return {
                    status: 'manual-action-required',
                    detail: 'set UAP_INTEGRATOR_CLIENT_ID',
                }
            const missing =
                missingIdentity('uap-config-admin') ??
                missingIdentity('transformer-admin')
            if (missing) return missing
            const config = await surfaceContext(
                'uap-standard-proxy.config-api',
                { identity: 'uap-config-admin' }
            )
            const transformer = await surfaceContext('transformer.api', {
                identity: 'transformer-admin',
            })
            const check = await checkPrerequisite('P3', { config, transformer })
            if (check.status === 'unknown')
                throw new Error('P3 verification failed')
            return check.status === 'present'
                ? { status: 'already-present', detail: check.reason }
                : {
                      status: 'manual-action-required',
                      detail: 'run uap-migrations and TMIS onboarding in fis-local',
                  }
        })
    })

    test('P4 TMIS origins', async ({ surfaceContext }) => {
        await seedCase('P4', async () => {
            const missing = missingIdentity('uap-config-admin')
            if (missing) return missing
            const config = await surfaceContext(
                'uap-standard-proxy.config-api',
                { identity: 'uap-config-admin' }
            )
            const simulator = settings.simulator
            if (!simulator) throw new Error('Simulator binding unavailable')
            const target =
                settings.environment.cleanupTargets['uap-standard-proxy']
            if (!target || settings.environment.id !== 'local') {
                throw new Error(
                    'Scoped TMIS repoint requires the local MongoDB target'
                )
            }
            return withTmisOriginLock(async () => {
                const restoring = settings.seedMode === 'restore'
                const state = readTmisOriginState()
                if (state) {
                    assertTmisOriginTarget(
                        state,
                        target.database,
                        target.collectionPrefix,
                        simulator.repointFrom,
                        simulator.providerBaseUrl
                    )
                    if (state.status === 'prepared') {
                        return {
                            status: 'manual-action-required',
                            detail: 'a previous origin update may be partial; inspect the backup before recovery',
                        }
                    }
                }
                if (!state && restoring) {
                    const check = await checkSafeTmisRestore(
                        config,
                        simulator.repointFrom
                    )
                    if (check.status === 'unknown')
                        throw new Error('P4 verification failed')
                    return check.status === 'present'
                        ? { status: 'already-present', detail: check.reason }
                        : {
                              status: 'manual-action-required',
                              detail: check.reason,
                          }
                }
                if (state) {
                    if (!settings.fisLocalDir) {
                        return {
                            status: 'manual-action-required',
                            detail: 'set FIS_LOCAL_DIR to verify recorded TMIS origins',
                        }
                    }
                    const projectDir = path.resolve(settings.fisLocalDir)
                    assertLocalMongoTarget(target.database, projectDir)
                    const endpoints = await tmisEndpoints(config)
                    if (!restoring) {
                        return tmisOriginsMatch(state, endpoints, 'simulator')
                            ? {
                                  status: 'already-present',
                                  detail: 'recorded simulator origins are present',
                              }
                            : {
                                  status: 'manual-action-required',
                                  detail: 'recorded TMIS origins changed; inspect the backup before proceeding',
                              }
                    }
                    if (tmisOriginsMatch(state, endpoints, 'original')) {
                        removeTmisOriginState()
                        return {
                            status: 'already-present',
                            detail: 'recorded original origins are already restored',
                        }
                    }
                    try {
                        await backupTmisConfig(projectDir, target.database)
                        changeCapturedTmisOrigins(state, true, projectDir)
                        if (
                            !tmisOriginsMatch(
                                state,
                                await tmisEndpoints(config),
                                'original'
                            )
                        ) {
                            throw new Error(
                                'P4 post-restore verification failed'
                            )
                        }
                        removeTmisOriginState()
                        return {
                            status: 'restored',
                            detail: 'recorded origins restored; manually restart uap-proxy',
                        }
                    } finally {
                        console.log(
                            'Manual action: docker compose restart uap-proxy'
                        )
                    }
                }
                const check = await checkTmisOrigins(
                    config,
                    simulator.providerBaseUrl
                )
                if (check.status === 'unknown')
                    throw new Error('P4 verification failed')
                if (check.status === 'present') {
                    return {
                        status: 'already-present',
                        detail: 'simulator origins are present; prior origins were not recorded',
                    }
                }
                if (!settings.fisLocalDir) {
                    return {
                        status: 'manual-action-required',
                        detail: 'set FIS_LOCAL_DIR to use scoped TMIS repointing; then restart uap-proxy',
                    }
                }
                const endpoints = await tmisEndpoints(config)
                const captured = captureTmisOrigins(
                    endpoints,
                    simulator.repointFrom,
                    simulator.providerBaseUrl,
                    target.database,
                    target.collectionPrefix
                )
                const projectDir = path.resolve(settings.fisLocalDir)
                assertLocalMongoTarget(target.database, projectDir)
                try {
                    await backupTmisConfig(projectDir, target.database)
                    writeTmisOriginState(captured, true)
                    changeCapturedTmisOrigins(captured, false, projectDir)
                    if (
                        !tmisOriginsMatch(
                            captured,
                            await tmisEndpoints(config),
                            'simulator'
                        )
                    ) {
                        throw new Error('P4 post-repoint verification failed')
                    }
                    writeTmisOriginState(
                        { ...captured, status: 'applied' },
                        false
                    )
                    return {
                        status: 'repointed',
                        detail: 'origins recorded and updated; manually restart uap-proxy',
                    }
                } catch (error) {
                    console.log(
                        'TMIS repoint may be partial; review the MongoDB backup before retrying'
                    )
                    throw error
                } finally {
                    console.log(
                        'Manual action: docker compose restart uap-proxy'
                    )
                }
            })
        })
    })

    test('P5 provider simulator', async ({ tmisSimulator }) => {
        await seedCase('P5', async () => {
            if (settings.seedMode === 'restore')
                return {
                    status: 'already-present',
                    detail: 'no restore action',
                }
            if (!(await tmisSimulator.health())) {
                return {
                    status: 'manual-action-required',
                    detail: 'run npm run sim:certs and npm run sim:up',
                }
            }
            if (await tmisSimulator.hasDefaults())
                return {
                    status: 'already-present',
                    detail: 'simulator defaults present',
                }
            await tmisSimulator.ensureDefaults()
            return { status: 'created', detail: 'simulator default mappings' }
        })
    })

    test('P6 Contracts Routing flow mode', async () => {
        await seedCase('P6', async () =>
            settings.seedMode === 'restore'
                ? { status: 'already-present', detail: 'no restore action' }
                : {
                      status: 'manual-action-required',
                      detail: 'set CR_CANCELLATION_MODE=flow and the integrator client in .env.docker, then start cr-api',
                  }
        )
    })
})
