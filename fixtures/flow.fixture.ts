import { createHash } from 'crypto'
import { test as base, expect, type APIRequestContext } from '@playwright/test'
import { settings, surfaceBinding } from '@config'
import { requireIdentity } from '@shared/auth/identities'
import { tokenFailureReason } from '@shared/auth/token-manager'
import { newSurfaceContext } from '@shared/http/contexts'
import { acquireWithinTest } from '@shared/http/serial-slot'
import { syntheticVin } from '@shared/ids'
import { markBlocked } from '@shared/preflight/blocked'
import {
    checkCasePrerequisite,
    checkPrerequisite,
    type PrerequisiteResult,
    type ProbeOutcome,
} from '@shared/preflight/prerequisites'
import { simulatorDefaultsFailure } from '@shared/preflight/simulator-setup'
import { annotateAndSkip } from '@shared/reporting/annotations'
import { redactEvidence } from '@shared/reporting/redact'
import {
    attachFlowFailure,
    type FlowAttachmentSink,
} from '@shared/reporting/flow-failure'
import { searchTmis } from '@products/uap-standard-proxy/api'
import {
    postCancellation,
    type CancellationResponse,
} from '@products/contracts-routing/api'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import type { FlowId } from '@relationships/map'
import {
    ProviderSimulator,
    SimulatorPrerequisiteError,
    toWireMockResponse,
    type RecordedCall,
    type RegisteredScenario,
} from '@simulator/provider-simulator'
import {
    agreement,
    exact,
    found,
    refund,
    slow,
    type TmisReply,
} from '@simulator/tmis/replies'
import {
    emptySearch,
    scenarioFor,
    type ScenarioSpec,
    type TmisScenario,
} from '@simulator/tmis/scenarios'
import { request as httpsRequest } from 'https'
import type { SurfaceId } from '@products/registry'
import { disposeSurfaceContexts } from '@fixtures/api.fixture'

interface FlowEvidence {
    response: unknown
    logs: unknown
    calls: RecordedCall[]
    hop: string
    correlationId: string
}

type CasePrerequisiteId = 'P7' | 'P8' | 'P9'
type LocalHookPrefix =
    | 'token-fault-search'
    | 'token-fault-quote'
    | 'token-fault-cancel'
    | 'uap-reject-cancel'
    | 'uap-error-search'
    | 'voided-search'

type FlowFixtures = {
    /** Holds the slot of every serial flow surface for the whole cross-product test. */
    serialSurfaces: void
    requireSimulator: () => Promise<void>
    /** Registers replies for a fresh VIN, or only tracks its journal for `'not-reached'`. */
    tmisScenario: (
        input: ((vin: string) => TmisScenario) | 'not-reached'
    ) => Promise<RegisteredScenario>
    liveRouteProbe: () => Promise<void>
    correlationId: string
    /** `<hook prefix>-<correlationId>`: selects a local stack test hook (FR-015, FR-025). */
    hookCorrelationId: (hook: LocalHookPrefix) => string
    /**
     * Marks the case blocked unless the case prerequisite is present (cached per worker).
     * `tokenFault` rows also need UAP to report ProviderToken.Failure (P8).
     */
    requireCasePrerequisite: (
        id: CasePrerequisiteId,
        options?: { tokenFault?: boolean }
    ) => Promise<void>
    flowPreflight: (flow: FlowId) => Promise<void>
    skipStubMode: (body: { reasonCode?: string }) => void
    attachFlowEvidence: (evidence: FlowEvidence) => Promise<string>
}

type FlowWorkers = {
    tmisSimulator: ProviderSimulator
    workerRouteProbe: () => Promise<boolean>
    workerCasePrerequisite: (
        id: CasePrerequisiteId
    ) => Promise<PrerequisiteResult>
}

/** The registered replies as a reader sees them: per operation and pass, with status, body, delay, or fault. */
export function scenarioView(scenario: TmisScenario): object {
    const view = (reply: TmisReply | undefined) => {
        if (!reply) return undefined
        if (reply.kind === 'drop') return { fault: 'connection dropped' }
        const response = toWireMockResponse(reply, scenario.vin)
        let body: unknown = response.body
        if (reply.kind === 'json') {
            try {
                body = JSON.parse(String(response.body))
            } catch {
                body = response.body
            }
        }
        return {
            status: reply.status,
            ...(reply.kind === 'raw' ? { contentType: reply.contentType } : {}),
            ...(reply.delayMs ? { delayMs: reply.delayMs } : {}),
            body,
        }
    }
    return {
        vin: scenario.vin,
        search: {
            firstPass: view(scenario.search.firstPass),
            secondPass: view(scenario.search.secondPass) ?? 'not registered',
        },
        quote: view(scenario.quote) ?? 'not registered',
        cancel: view(scenario.cancel) ?? 'not registered',
    }
}

/** Status of the fault listener's token route, seen from the runner (loopback, self-signed). */
export function faultTokenStatus(probeUrl: string): Promise<number> {
    return new Promise((resolve) => {
        const url = new URL('/tmis-token-fault', probeUrl)
        if (url.hostname !== '127.0.0.1') return resolve(0)
        const request = httpsRequest(
            url,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                rejectUnauthorized: false,
                timeout: 5000,
            },
            (response) => {
                response.resume()
                resolve(response.statusCode ?? 0)
            }
        )
        request.on('timeout', () => request.destroy())
        request.on('error', () => resolve(0))
        request.end('{}')
    })
}

class RouteProbeFailure extends Error {
    constructor(
        readonly hops: string[],
        message:
            | 'Route probe setup failed'
            | 'Route probe cleanup failed'
            | 'Route probe setup and cleanup failed'
    ) {
        super(message)
    }
}

export async function releaseScenarios(
    simulator: Pick<ProviderSimulator, 'calls' | 'release'>,
    registered: RegisteredScenario[],
    info: FlowAttachmentSink,
    correlationId: string
): Promise<void> {
    let failed = false
    const recovery: string[] = []
    for (const entry of registered) {
        let calls: unknown = { unavailable: true }
        try {
            calls = await simulator.calls(entry.vin)
        } catch {
            failed = true
        }
        try {
            await info.attach('provider-calls.json', {
                body: JSON.stringify(redactEvidence(calls), null, 2),
                contentType: 'application/json',
            })
        } catch {
            failed = true
        }
        try {
            await simulator.release(entry)
        } catch (error) {
            failed = true
            const prefix = `Simulator scenario cleanup failed for ${entry.vin}: `
            const message = error instanceof Error ? error.message : ''
            const detail = message.startsWith(prefix)
                ? message.slice(prefix.length)
                : ''
            if (
                /^[A-Z0-9]{17}$/.test(entry.vin) &&
                /^(?:journal|mapping [0-9a-f-]{36})(?:, (?:journal|mapping [0-9a-f-]{36}))*$/i.test(
                    detail
                )
            ) {
                recovery.push(`${prefix}${detail}`)
            }
        }
    }
    if (failed) {
        const header = await attachFlowFailure(
            info,
            'test-runner -> provider-simulator',
            correlationId
        )
        throw new Error(
            `${header}\nSimulator scenario cleanup or evidence collection failed${recovery.length ? `\n${recovery.join('\n')}` : ''}`
        )
    }
}

export const test = base.extend<FlowFixtures, FlowWorkers>({
    serialSurfaces: [
        async ({}, use, info) => {
            const metadata = info.project.metadata as {
                layer?: string
                surfaces?: SurfaceId[]
            }
            const serial =
                metadata.layer === 'cross-product'
                    ? (metadata.surfaces ?? [])
                          .filter((id) => surfaceBinding(id).serialRequests)
                          .sort()
                    : []
            const leases = []
            try {
                for (const id of serial)
                    leases.push(await acquireWithinTest(id))
                await use()
            } finally {
                for (const lease of leases.reverse()) lease.release()
            }
        },
        { auto: true },
    ],
    tmisSimulator: [
        async ({}, use) => {
            await use(new ProviderSimulator())
        },
        { scope: 'worker' },
    ],
    requireSimulator: async ({ tmisSimulator }, use) => {
        await use(async () => {
            if (!(await tmisSimulator.health())) {
                markBlocked(
                    'blocked by provider-simulator: not running (npm run sim:up)'
                )
            }
            let failure = ''
            try {
                await tmisSimulator.ensureDefaults()
            } catch (error) {
                failure = simulatorDefaultsFailure(error)
            }
            if (failure) markBlocked(failure)
        })
    },
    tmisScenario: async ({ tmisSimulator, correlationId }, use, info) => {
        const registered: RegisteredScenario[] = []
        try {
            await use(async (input) => {
                const vin = syntheticVin()
                if (input === 'not-reached') {
                    const entry = await tmisSimulator.track(vin)
                    registered.push(entry)
                    await info.attach('tmis-scenario.json', {
                        body: JSON.stringify(
                            {
                                vin,
                                replies:
                                    'none: the provider must not be called',
                            },
                            null,
                            2
                        ),
                        contentType: 'application/json',
                    })
                    return entry
                }
                const scenario = input(vin)
                if (scenario.vin !== vin)
                    throw new Error(
                        'Scenario builder changed its synthetic VIN'
                    )
                await info.attach('tmis-scenario.json', {
                    body: JSON.stringify(
                        redactEvidence(scenarioView(scenario)),
                        null,
                        2
                    ),
                    contentType: 'application/json',
                })
                let entry: RegisteredScenario
                try {
                    entry = await tmisSimulator.register(scenario)
                } catch (error) {
                    if (error instanceof SimulatorPrerequisiteError)
                        markBlocked(error.message)
                    throw error
                }
                registered.push(entry)
                return entry
            })
        } finally {
            await releaseScenarios(
                tmisSimulator,
                registered,
                info,
                correlationId
            )
        }
    },
    hookCorrelationId: async ({ correlationId }, use) => {
        await use((hook) => `${hook}-${correlationId}`)
    },
    workerCasePrerequisite: [
        async ({ playwright, tmisSimulator }, use) => {
            const cache = new Map<string, Promise<PrerequisiteResult>>()
            const probe = async (
                spec: ScenarioSpec,
                correlationId: string
            ): Promise<ProbeOutcome & { searches: number }> => {
                const vin = syntheticVin()
                const registration = await tmisSimulator.register(
                    scenarioFor(vin, spec)
                )
                const context = await newSurfaceContext(
                    playwright.request,
                    'contracts-routing.api'
                )
                try {
                    const response = await postCancellation(
                        context,
                        cancellationRequest(vin),
                        correlationId
                    )
                    const body = (await response
                        .json()
                        .catch(() => ({}))) as Partial<CancellationResponse>
                    const calls = await tmisSimulator.calls(vin)
                    return {
                        outcome: body.outcome,
                        reasonCode: body.reasonCode,
                        searches: calls.filter(
                            (call) => call.operation === 'search'
                        ).length,
                    }
                } finally {
                    await context.dispose().catch(() => undefined)
                    await tmisSimulator.release(registration)
                }
            }
            const check = async (id: CasePrerequisiteId) => {
                const contexts: APIRequestContext[] = []
                try {
                    const contractsRouting = await newSurfaceContext(
                        playwright.request,
                        'contracts-routing.api'
                    )
                    contexts.push(contractsRouting)
                    let config: APIRequestContext | undefined
                    if (id === 'P8') {
                        config = await newSurfaceContext(
                            playwright.request,
                            'uap-standard-proxy.config-api',
                            { identity: 'uap-config-admin' }
                        )
                        contexts.push(config)
                    }
                    const base = `pwt-${settings.runId}`
                    return await checkCasePrerequisite(id, {
                        config,
                        contractsRouting,
                        faultBaseUrl: settings.simulator?.faultBaseUrl,
                        faultTokenStatus: () =>
                            faultTokenStatus(
                                settings.simulator?.faultProbeUrl ?? ''
                            ),
                        hookProbe: () =>
                            probe({}, `token-fault-search-${base}-p8`),
                        timeoutProbes: async () => {
                            const [search, quote] = await Promise.all([
                                probe(
                                    {
                                        search: {
                                            firstPass: slow(
                                                15_500,
                                                found(
                                                    agreement({
                                                        status: 'Expired',
                                                        expirationDate:
                                                            '2026-09-30',
                                                    })
                                                )
                                            ),
                                        },
                                    },
                                    `${base}-p9-search`
                                ),
                                probe(
                                    {
                                        quote: slow(
                                            11_500,
                                            refund(exact('0.50'))
                                        ),
                                    },
                                    `${base}-p9-quote`
                                ),
                            ])
                            return { search, quote }
                        },
                    })
                } catch (error) {
                    const reason = tokenFailureReason(error)
                    return {
                        id,
                        status: 'unknown' as const,
                        reason: `unavailable (${reason || 'setup failed'})`,
                    }
                } finally {
                    await Promise.allSettled(
                        contexts.map((context) => context.dispose())
                    )
                }
            }
            await use((id) => {
                if (!cache.has(id)) cache.set(id, check(id))
                return cache.get(id)!
            })
        },
        { scope: 'worker' },
    ],
    requireCasePrerequisite: async ({ workerCasePrerequisite }, use) => {
        await use(async (id, options) => {
            if (id === 'P8') requireIdentity('uap-config-admin')
            const check = await workerCasePrerequisite(id)
            if (check.status !== 'present')
                markBlocked(`blocked by prerequisite ${id}: ${check.reason}`)
            if (options?.tokenFault && check.tokenFailure)
                markBlocked(
                    `blocked by prerequisite ${id}: ${check.tokenFailure}`
                )
        })
    },
    workerRouteProbe: [
        async ({ playwright, tmisSimulator }, use) => {
            let cached: Promise<boolean> | undefined
            await use(() => {
                if (!cached) {
                    cached = (async () => {
                        const vin = syntheticVin()
                        let registration: RegisteredScenario | undefined
                        let context
                        let stage: 'registration' | 'context' | 'route' =
                            'registration'
                        let setupFailure: RouteProbeFailure | undefined
                        try {
                            registration = await tmisSimulator.register(
                                emptySearch(vin)
                            )
                            stage = 'context'
                            context = await newSurfaceContext(
                                playwright.request,
                                'uap-standard-proxy.proxy-runtime',
                                {
                                    identity:
                                        'uap-integrator-contracts-routing',
                                    correlationId: `pwt-${settings.runId}-probe`,
                                }
                            )
                            stage = 'route'
                            await searchTmis(context, {
                                vin,
                                coreSystems: '',
                                providerId: '14868882622884533813',
                                lenderId: '28894464156139754',
                            })
                            await expect
                                .poll(
                                    async () =>
                                        (await tmisSimulator.calls(vin)).filter(
                                            (call) =>
                                                call.operation === 'search'
                                        ).length,
                                    {
                                        timeout: 5000,
                                        intervals: [100, 250, 500],
                                    }
                                )
                                .toBe(1)
                            return true
                        } catch (error) {
                            if (tokenFailureReason(error)) throw error
                            if (stage !== 'route') {
                                setupFailure = new RouteProbeFailure(
                                    [
                                        stage === 'registration'
                                            ? 'test-runner -> provider-simulator'
                                            : 'test-runner -> uap-standard-proxy.proxy-runtime',
                                    ],
                                    'Route probe setup failed'
                                )
                                throw setupFailure
                            }
                            return false
                        } finally {
                            const failed: string[] = []
                            if (context) {
                                try {
                                    await context.dispose()
                                } catch {
                                    failed.push(
                                        'test-runner -> uap-standard-proxy.proxy-runtime'
                                    )
                                }
                            }
                            if (registration) {
                                try {
                                    await tmisSimulator.release(registration)
                                } catch {
                                    failed.push(
                                        'test-runner -> provider-simulator'
                                    )
                                }
                            }
                            // Throwing here is intended: it reports setup and cleanup failures together.
                            if (failed.length)
                                // eslint-disable-next-line no-unsafe-finally
                                throw new RouteProbeFailure(
                                    [...(setupFailure?.hops ?? []), ...failed],
                                    setupFailure
                                        ? 'Route probe setup and cleanup failed'
                                        : 'Route probe cleanup failed'
                                )
                        }
                    })()
                }
                return cached
            })
        },
        { scope: 'worker' },
    ],
    liveRouteProbe: async (
        { requireSimulator, workerRouteProbe, correlationId },
        use,
        info
    ) => {
        await use(async () => {
            requireIdentity('uap-integrator-contracts-routing')
            await requireSimulator()
            let routing: boolean
            try {
                routing = await workerRouteProbe()
            } catch (error) {
                if (error instanceof RouteProbeFailure) {
                    const headers = []
                    for (const hop of error.hops) {
                        headers.push(
                            await attachFlowFailure(info, hop, correlationId)
                        )
                    }
                    throw new Error(`${headers.join('\n')}\n${error.message}`)
                }
                const reason = tokenFailureReason(error)
                if (reason) markBlocked(`blocked by prerequisite: ${reason}`)
                routing = false
            }
            if (!routing) {
                markBlocked(
                    `blocked by prerequisite P4: uap-proxy is not routing TMIS to ${settings.simulator?.providerBaseUrl ?? 'the simulator'} (check endpoint origins and provider authentication; restart uap-proxy if configuration changed)`
                )
            }
        })
    },
    correlationId: async ({}, use, info) => {
        const hash = createHash('sha256')
            .update(`${info.testId}:${info.retry}`)
            .digest('hex')
            .slice(0, 12)
        await use(`pwt-${settings.runId}-${hash}`)
    },
    flowPreflight: async ({ playwright, correlationId }, use, info) => {
        await use(async (flow) => {
            if (flow !== 'cr-cancellation')
                throw new Error(`Unknown flow: ${flow}`)
            requireIdentity('uap-config-admin')
            requireIdentity('transformer-admin')
            requireIdentity('uap-integrator-contracts-routing')
            const contexts: Array<{
                surface: SurfaceId
                correlationId: string
                context: APIRequestContext
            }> = []
            let failure = ''
            try {
                const config = await newSurfaceContext(
                    playwright.request,
                    'uap-standard-proxy.config-api',
                    { identity: 'uap-config-admin' }
                )
                contexts.push({
                    surface: 'uap-standard-proxy.config-api',
                    correlationId,
                    context: config,
                })
                const transformer = await newSurfaceContext(
                    playwright.request,
                    'transformer.api',
                    { identity: 'transformer-admin' }
                )
                contexts.push({
                    surface: 'transformer.api',
                    correlationId,
                    context: transformer,
                })
                const contractsRouting = await newSurfaceContext(
                    playwright.request,
                    'contracts-routing.api'
                )
                contexts.push({
                    surface: 'contracts-routing.api',
                    correlationId,
                    context: contractsRouting,
                })
                for (const id of ['P1', 'P2', 'P3'] as const) {
                    const check = await checkPrerequisite(id, {
                        config,
                        transformer,
                        contractsRouting,
                    })
                    if (check.status !== 'present') {
                        failure = `blocked by prerequisite ${id}: ${check.reason}`
                        break
                    }
                }
            } catch (error) {
                const reason = tokenFailureReason(error)
                failure = reason
                    ? `blocked by prerequisite: ${reason}`
                    : 'blocked by prerequisite: authentication or configuration unavailable'
            } finally {
                await disposeSurfaceContexts(contexts, info)
            }
            if (failure) markBlocked(failure)
        })
    },
    skipStubMode: async ({}, use) => {
        await use((body) => {
            if (body.reasonCode === 'STUB_RESPONSE') {
                annotateAndSkip(
                    'stub-mode',
                    'Contracts Routing in stub mode (STUB_RESPONSE): enable CR_CANCELLATION_MODE=flow'
                )
            }
        })
    },
    attachFlowEvidence: async ({}, use, info) => {
        await use(async (evidence) => {
            for (const [name, value] of [
                ['cr-response.json', evidence.response],
                ['cr-logs.json', evidence.logs],
                ['provider-calls.json', evidence.calls],
            ] as const) {
                await info.attach(name, {
                    body: JSON.stringify(
                        redactEvidence(value) ?? null,
                        null,
                        2
                    ),
                    contentType: 'application/json',
                })
            }
            const header = `failing hop: ${redactEvidence(evidence.hop)} | correlation id: ${redactEvidence(evidence.correlationId)}`
            await info.attach('flow-hop.txt', {
                body: header,
                contentType: 'text/plain',
            })
            return header
        })
    },
})
