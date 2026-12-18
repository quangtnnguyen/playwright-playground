import { createHash } from 'crypto'
import { test as base, expect, type APIRequestContext } from '@playwright/test'
import { settings } from '@config'
import { requireIdentity } from '@shared/auth/identities'
import { tokenFailureReason } from '@shared/auth/token-manager'
import { newSurfaceContext } from '@shared/http/contexts'
import { syntheticVin } from '@shared/ids'
import { markBlocked } from '@shared/preflight/blocked'
import { checkPrerequisite } from '@shared/preflight/prerequisites'
import { simulatorDefaultsFailure } from '@shared/preflight/simulator-setup'
import { annotateAndSkip } from '@shared/reporting/annotations'
import { redactEvidence } from '@shared/reporting/redact'
import {
    attachFlowFailure,
    type FlowAttachmentSink,
} from '@shared/reporting/flow-failure'
import { searchTmis } from '@products/uap-standard-proxy/api'
import type { FlowId } from '@relationships/map'
import {
    ProviderSimulator,
    type RecordedCall,
    type RegisteredScenario,
} from '@simulator/provider-simulator'
import { emptySearch, type TmisScenario } from '@simulator/tmis/scenarios'
import type { SurfaceId } from '@products/registry'
import { disposeSurfaceContexts } from './api.fixture'

interface FlowEvidence {
    response: unknown
    logs: unknown
    calls: RecordedCall[]
    hop: string
    correlationId: string
}

type FlowFixtures = {
    requireSimulator: () => Promise<void>
    tmisScenario: (
        builder: (vin: string) => TmisScenario
    ) => Promise<RegisteredScenario>
    liveRouteProbe: () => Promise<void>
    correlationId: string
    flowPreflight: (flow: FlowId) => Promise<void>
    skipStubMode: (body: { reasonCode?: string }) => void
    attachFlowEvidence: (evidence: FlowEvidence) => Promise<string>
}

type FlowWorkers = {
    tmisSimulator: ProviderSimulator
    workerRouteProbe: () => Promise<boolean>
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
            await use(async (builder) => {
                const vin = syntheticVin()
                const scenario = builder(vin)
                if (scenario.vin !== vin)
                    throw new Error(
                        'Scenario builder changed its synthetic VIN'
                    )
                const entry = await tmisSimulator.register(scenario)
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
                            if (failed.length)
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
            let routing = false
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
