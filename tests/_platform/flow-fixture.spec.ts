import {
    test as base,
    expect,
    releaseScenarios,
    disposeSurfaceContexts,
} from '@fixtures'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { request, type APIRequestContext } from '@playwright/test'
import {
    applyChanges,
    DROP,
    fill,
    KnownGapReproduced,
    mergeHeaders,
    partialProblems,
    runCancellationCase,
    sameBodyProblems,
    TODAY,
    type CancellationCaseFixtures,
} from '@tests/cross-product/cr-cancellation/cancellation-case'
import type { CancellationCase } from '@tests/cross-product/cr-cancellation/case-table'
import type {
    ProviderSimulator,
    RegisteredScenario,
} from '@simulator/provider-simulator'
import { emptySearch } from '@simulator/tmis/scenarios'
import {
    assertCancellationResponseContract,
    assertOutcomeConsistency,
    postCancellation,
    type CancellationResponse,
} from '@products/contracts-routing/api'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import { settings } from '@config'

const registered: RegisteredScenario[] = []
const released: RegisteredScenario[] = []
let defaults = 0
const simulator = {
    health: async () => true,
    ensureDefaults: async () => {
        defaults++
    },
    register: async (scenario: { vin: string }) => {
        const entry = { vin: scenario.vin, stubIds: ['test-mapping'] }
        registered.push(entry)
        return entry
    },
    calls: async (vin: string) => [
        {
            operation: 'search',
            body: { vin, client_secret: 'fake-secret-value' },
            headers: {},
            loggedAt: '2026-12-17T12:00:00Z',
        },
    ],
    release: async (entry: RegisteredScenario) => {
        released.push(entry)
    },
} as unknown as ProviderSimulator

const test = base.extend<{}, { tmisSimulator: ProviderSimulator }>({
    tmisSimulator: [
        async ({}, use) => {
            await use(simulator)
        },
        { scope: 'worker' },
    ],
})

let setupProbeReleases = 0
const setupFailureTest = base.extend<{}, { tmisSimulator: ProviderSimulator }>({
    tmisSimulator: [
        async ({}, use) => {
            await use({
                health: async () => true,
                ensureDefaults: async () => {},
                register: async (scenario: { vin: string }) => ({
                    vin: scenario.vin,
                    stubIds: [],
                }),
                release: async () => {
                    setupProbeReleases++
                    throw new Error('sensitive-release-detail')
                },
            } as unknown as ProviderSimulator)
        },
        { scope: 'worker' },
    ],
})

test.describe.serial('flow fixture lifecycle', () => {
    test('registers a unique scenario and redacts failure evidence', async ({
        requireSimulator,
        tmisScenario,
        correlationId,
        attachFlowEvidence,
    }, info) => {
        await requireSimulator()
        const entry = await tmisScenario(emptySearch)
        expect(entry.vin).toMatch(/^PWT[A-Z0-9]{14}$/)
        expect(correlationId).toMatch(
            /^pwt-\d{8}-\d{6}-[a-f0-9]{6}-[a-f0-9]{12}$/
        )
        const failureHeader = await attachFlowEvidence({
            response: { access_token: 'fake-secret-value' },
            logs: [{ authorization: 'Bearer fake-secret-value' }],
            calls: [],
            hop: 'contracts-routing -> uap-standard-proxy',
            correlationId,
        })
        expect(failureHeader).toMatch(/^failing hop:/)
        const attachments = info.attachments.filter((entry) => entry.body)
        expect(attachments.map((entry) => entry.name)).toContain(
            'cr-response.json'
        )
        expect(attachments.map((entry) => entry.name)).toContain('flow-hop.txt')
        expect(
            attachments.map((entry) => entry.body!.toString()).join()
        ).not.toContain('fake-secret-value')
        expect(defaults).toBe(1)
    })

    test('releases the previous scenario after the test', async () => {
        expect(released).toEqual(registered)
        expect(released).toHaveLength(1)
    })
})

test('flow setup failures report the hop and correlation without leaking secrets', async () => {
    const old = process.env.PWT_FLOW_FAILURE_SECRET
    process.env.PWT_FLOW_FAILURE_SECRET = 'sensitive-fake-value'
    const evidence: Array<{ hop: string; correlationId: string }> = []
    const fixtures = {
        flowPreflight: async () => {},
        liveRouteProbe: async () => {},
        tmisScenario: async () => {
            throw new Error('registration sensitive-fake-value')
        },
        tmisSimulator: { calls: async () => [] },
        correlationId: 'pwt-correlation',
        surfaceContext: async () => {
            throw new Error('context sensitive-fake-value')
        },
        attachFlowEvidence: async (item: {
            hop: string
            correlationId: string
        }) => {
            evidence.push(item)
            return `failing hop: ${item.hop} | correlation id: ${item.correlationId}`
        },
    } as unknown as CancellationCaseFixtures
    const row: CancellationCase = {
        id: 'TC-1.1',
        title: 'Sample',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'sample',
        tmis: {},
        expect: {},
    }
    try {
        await expect(runCancellationCase(fixtures, row)).rejects.toThrow(
            /failing hop: test-runner -> provider-simulator \| correlation id: pwt-correlation/
        )
        expect(evidence[0]).toMatchObject({
            hop: 'test-runner -> provider-simulator',
            correlationId: 'pwt-correlation',
        })
        fixtures.tmisScenario = async () => ({
            vin: 'PWT12345678901234',
            stubIds: [],
        })
        const error = await runCancellationCase(fixtures, row).catch(
            (reason: unknown) => reason
        )
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toContain(
            'failing hop: test-runner -> contracts-routing.api | correlation id: pwt-correlation'
        )
        expect((error as Error).message).not.toContain('sensitive-fake-value')
    } finally {
        if (old === undefined) delete process.env.PWT_FLOW_FAILURE_SECRET
        else process.env.PWT_FLOW_FAILURE_SECRET = old
    }
})

/** A cancelled 200 body that pays the customer and echoes the correlation ID. */
function cancelledBody(vin: string, correlationId: string) {
    return {
        correlationId,
        vin,
        productType: 'VSC',
        outcome: 'cancelled',
        reasonCode: 'CANCEL_CASE_CREATED',
        cancelCallStatus: 'sent_succeeded',
        retryable: false,
        message: null,
        contract: {
            agreementNumber: 'PWT00001',
            status: 'Active',
            mappedStatus: 'Active',
            resolutionCode: 'Active',
            resolutionDescription: 'Active',
            providerCancelDate: null,
            providerExpireDate: '2029-01-15',
            retailCost: '1000.00',
            termMonths: '60',
        },
        quote: {
            refundDue: '250.00',
            cancelFee: '25.00',
            cancelPercent: '25.0',
            providerObligation: '50.00',
            dealerObligation: '100.00',
        },
        calculatedPayee: 'Customer',
        refNumber: 'PWT-CANCEL',
    }
}

/**
 * Offline case fixtures: every POST answers `respond(headers)` (default `cancelledBody`), every
 * posted header set is kept in `posted`, and evidence attachments are kept in `evidence`. The
 * simulator recorded one call for each of `operations`.
 */
function offlineCase(
    vin: string,
    respond?: (headers: Record<string, string>) => unknown,
    operations: readonly string[] = []
) {
    const posted: Array<Record<string, string>> = []
    const evidence: Array<{ response: unknown; correlationId: string }> = []
    const context = {
        post: async (
            _url: string,
            options: { headers: Record<string, string> }
        ) => {
            posted.push(options.headers)
            const correlationId = options.headers['X-Correlation-ID']
            const body = respond
                ? respond(options.headers)
                : cancelledBody(vin, correlationId)
            return {
                status: () => 200,
                url: () =>
                    'http://localhost/v1/product-contracts/cancellations',
                headers: () => ({ 'x-correlation-id': correlationId }),
                text: async () => JSON.stringify(body),
            }
        },
        get: async () => ({ ok: () => false }),
    }
    const fixtures = {
        flowPreflight: async () => {},
        liveRouteProbe: async () => {},
        tmisScenario: async () => ({ vin, stubIds: [] }),
        tmisSimulator: {
            calls: async () =>
                operations.map((operation) => ({
                    operation,
                    body: {},
                    headers: { 'x-upstream-trace-id': 'pwt-correlation' },
                })),
        },
        correlationId: 'pwt-correlation',
        surfaceContext: async () => context,
        skipStubMode: () => {},
        attachFlowEvidence: async (item: {
            response: unknown
            correlationId: string
        }) => {
            evidence.push(item)
            return `failing hop: test | correlation id: ${item.correlationId}`
        },
    } as unknown as CancellationCaseFixtures
    return { fixtures, posted, evidence }
}

test('a failing variant payee is reported with the variant evidence', async () => {
    const vin = 'PWT12345678901234'
    const { fixtures, evidence } = offlineCase(vin)
    const row: CancellationCase = {
        id: 'TC-1.1',
        title: 'Sample',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        expect: { payee: 'Customer' },
        variants: [{ label: 'no payee', request: {}, expect: { payee: null } }],
    }
    const error = await runCancellationCase(fixtures, row).catch(
        (reason: unknown) => reason
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('variant no payee:')
    expect((error as Error).message).toContain('calculatedPayee')
    expect(evidence).toHaveLength(1)
    expect(evidence[0].correlationId).toBe('pwt-correlation-v1')
    expect(evidence[0].response).toMatchObject({
        correlationId: 'pwt-correlation-v1',
    })
})

test('a known gap is confirmed only by its own wrong result', async () => {
    const vin = 'PWT12345678901234'
    const row: CancellationCase = {
        id: 'TC-1.1',
        title: 'Sample',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        knownGap: 'search-without-success',
        tmis: {},
        expect: {
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            cancelCallStatus: 'not_sent',
            retryable: false,
            contract: null,
            quote: null,
            calls: { search: 1, quote: 0, cancel: 0 },
        },
    }
    const run = async (
        changes: Record<string, unknown>,
        operations: readonly string[]
    ) => {
        const { fixtures, evidence } = offlineCase(
            vin,
            (headers) => ({
                ...cancelledBody(vin, headers['X-Correlation-ID']),
                ...changes,
            }),
            operations
        )
        const error = await runCancellationCase(fixtures, row).catch(
            (reason: unknown) => reason
        )
        expect(error).toBeInstanceOf(Error)
        expect(evidence).toHaveLength(1)
        return error as Error
    }
    const cancelled = ['search', 'quote', 'cancel']
    const notCancelled = ['search']
    const searchError = {
        outcome: 'error',
        reasonCode: 'PROVIDER_SEARCH_ERROR',
        message: 'Unknown Error from TMIS',
        cancelCallStatus: 'not_sent',
        contract: null,
        quote: null,
        calculatedPayee: null,
        refNumber: null,
    }

    const confirmed = await run({}, cancelled)
    expect(confirmed).toBeInstanceOf(KnownGapReproduced)
    expect((confirmed as KnownGapReproduced).gap).toBe('search-without-success')

    const fixed = await run(searchError, notCancelled)
    expect(fixed).not.toBeInstanceOf(KnownGapReproduced)
    expect(fixed.message).toContain(
        'known gap search-without-success no longer reproduces: remove knownGap'
    )

    const temporary = {
        ...searchError,
        outcome: 'retry_later',
        retryable: true,
        reasonCode: 'PROVIDER_TEMPORARY_ERROR',
        message: '503: Synthetic service unavailable',
    }
    for (const [changes, operations] of [
        [temporary, notCancelled],
        // The gap's own result, with another expectation of the row broken.
        [{ retryable: true }, cancelled],
    ] as const) {
        const other = await run(changes, operations)
        expect(other).not.toBeInstanceOf(KnownGapReproduced)
        expect(other.message).toContain(
            'fails for a reason other than known gap search-without-success'
        )
    }
})

test('a variant header change goes over the case headers, and only there', async () => {
    const vin = 'PWT12345678901234'
    const { fixtures, posted } = offlineCase(vin)
    const row: CancellationCase = {
        id: 'TC-1.1',
        title: 'Sample',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        headers: { 'X-Api-Provider': DROP },
        tmis: {},
        expect: { payee: 'Customer' },
        variants: [
            {
                label: 'ALLSTATE',
                request: {},
                headers: { 'X-Api-Provider': 'ALLSTATE' },
                expect: { sameBodyAsCase: true },
            },
            {
                label: 'unchanged',
                request: {},
                expect: { sameBodyAsCase: true },
            },
        ],
    }
    await runCancellationCase(fixtures, row)
    expect(posted.map((headers) => headers['X-Api-Provider'])).toEqual([
        undefined,
        'ALLSTATE',
        undefined,
    ])
    expect(
        mergeHeaders({ 'X-Api-Provider': 'TMIS' }, { 'X-Api-Provider': DROP })
    ).toEqual({
        'X-Api-Provider': null,
    })
})

test('sameBodyAsCase fails on any body difference but correlationId', async () => {
    const vin = 'PWT12345678901234'
    const body = cancelledBody(vin, 'one')
    const reordered = Object.fromEntries(Object.entries(body).reverse())
    expect(
        sameBodyProblems(
            { status: 200, body: { ...reordered, correlationId: 'two' } },
            { status: 200, body }
        )
    ).toEqual([])
    expect(
        sameBodyProblems(
            {
                status: 200,
                body: { ...body, quote: { ...body.quote, refundDue: '0.00' } },
            },
            { status: 200, body }
        )
    ).toHaveLength(1)
    expect(
        sameBodyProblems({ status: 404, body }, { status: 200, body })
    ).toHaveLength(1)

    // Through the runner: the variant's answer differs in one nested field.
    const { fixtures } = offlineCase(vin, (headers) => {
        const answer = cancelledBody(vin, headers['X-Correlation-ID'])
        if (headers['X-Api-Provider'] === 'ALLSTATE')
            answer.contract.termMonths = '48'
        return answer
    })
    const row: CancellationCase = {
        id: 'TC-1.1',
        title: 'Sample',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        headers: { 'X-Api-Provider': DROP },
        tmis: {},
        expect: {},
        variants: [
            {
                label: 'ALLSTATE',
                request: {},
                headers: { 'X-Api-Provider': 'ALLSTATE' },
                expect: { sameBodyAsCase: true },
            },
        ],
    }
    const error = await runCancellationCase(fixtures, row).catch(
        (reason: unknown) => reason
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('variant ALLSTATE:')
    expect((error as Error).message).toContain('the same response as the case')
})

test('postCancellation sends an empty or blank X-Api-Provider on the wire', async () => {
    const received: Array<string | undefined> = []
    const server = http.createServer((req, res) => {
        const index = req.rawHeaders.findIndex(
            (name, at) =>
                at % 2 === 0 && name.toLowerCase() === 'x-api-provider'
        )
        received.push(index < 0 ? undefined : req.rawHeaders[index + 1])
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    const real = await request.newContext()
    try {
        // Playwright's own request context, aimed at the local server instead of the route.
        const context = {
            post: (
                _url: string,
                options: Parameters<APIRequestContext['post']>[1]
            ) => real.post(`http://127.0.0.1:${port}/`, options),
        } as unknown as APIRequestContext
        const payload = cancellationRequest('PWT12345678901234')
        for (const value of ['', '   ', 'ALLSTATE'])
            await postCancellation(context, payload, 'pwt-wire', {
                'X-Api-Provider': value,
            })
        await postCancellation(context, payload, 'pwt-wire', {
            'X-Api-Provider': null,
        })
    } finally {
        await real.dispose()
        await new Promise((resolve) => server.close(resolve))
    }
    // Node trims the surrounding whitespace, as the service's HTTP parser does.
    expect(received).toEqual(['', '', 'ALLSTATE', undefined])
})

test('a party change merges, and only dropped keys leave the party', () => {
    const base = cancellationRequest('PWT12345678901234')
    expect(
        applyChanges(base, {
            customer: {
                firstName: DROP,
                lastName: DROP,
                addressLine1: DROP,
                city: DROP,
                state: DROP,
                zipCode: DROP,
            },
        }).customer
    ).toEqual({})
    expect(applyChanges(base, { customer: {} }).customer).toEqual(base.customer)
})

test('scenario teardown reports cleanup failures and still releases owned mappings', async () => {
    let releases = 0
    const attached: string[] = []
    const simulator = {
        calls: async () => {
            throw new Error('sensitive-fake-value')
        },
        release: async () => {
            releases++
        },
    }
    const info = {
        attach: async (name: string, value: { body: string | Buffer }) => {
            attached.push(`${name}:${value.body.toString()}`)
        },
    }
    await expect(
        releaseScenarios(
            simulator,
            [{ vin: 'PWT12345678901234', stubIds: ['mapping'] }],
            info,
            'pwt-correlation'
        )
    ).rejects.toThrow(
        /failing hop: test-runner -> provider-simulator \| correlation id: pwt-correlation/
    )
    expect(releases).toBe(1)
    expect(attached.join('\n')).toContain('flow-hop.txt')
    expect(attached.join('\n')).toContain('provider-calls.json')
    expect(attached.join('\n')).toContain('"unavailable": true')
    expect(attached.join('\n')).not.toContain('sensitive-fake-value')
})

test('scenario teardown reports safe recovery identifiers', async () => {
    const vin = 'PWT12345678901234'
    const mapping = '12345678-1234-1234-1234-123456789abc'
    const simulator = {
        calls: async () => [],
        release: async () => {
            throw new Error(
                `Simulator scenario cleanup failed for ${vin}: mapping ${mapping}, journal`
            )
        },
    }
    const info = { attach: async () => {} }
    const error = await releaseScenarios(
        simulator,
        [{ vin, stubIds: [mapping] }],
        info,
        'pwt-correlation'
    ).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain(`mapping ${mapping}, journal`)
    expect((error as Error).message).toContain(vin)
})

test('context teardown disposes all contexts and reports a safe flow hop', async () => {
    let disposed = 0
    const info = {
        attach: async () => {},
    }
    await expect(
        disposeSurfaceContexts(
            [
                {
                    surface: 'contracts-routing.api',
                    correlationId: 'pwt-correlation',
                    context: {
                        dispose: async () => {
                            disposed++
                            throw new Error('sensitive-fake-value')
                        },
                    },
                },
                {
                    surface: 'contracts-routing.api',
                    context: {
                        dispose: async () => {
                            disposed++
                        },
                    },
                },
            ],
            info
        )
    ).rejects.toThrow(
        /failing hop: test-runner -> contracts-routing.api \| correlation id: pwt-correlation/
    )
    expect(disposed).toBe(2)
    await expect(
        disposeSurfaceContexts(
            [
                {
                    surface: 'transformer.api',
                    context: {
                        dispose: async () => {
                            throw new Error('failure')
                        },
                    },
                },
                {
                    surface: 'contracts-routing.api',
                    correlationId: 'pwt-correlation',
                    context: { dispose: async () => {} },
                },
            ],
            info
        )
    ).rejects.toThrow(
        /failing hop: test-runner -> transformer.api \| correlation id: pwt-correlation/
    )
})

test('preflight context disposal failures report the hop and correlation', async ({
    flowPreflight,
    correlationId,
    playwright,
}) => {
    const names = [
        'UAP_CONFIG_CLIENT_ID',
        'UAP_CONFIG_CLIENT_SECRET',
        'TRANSFORMER_CLIENT_ID',
        'TRANSFORMER_CLIENT_SECRET',
        'UAP_INTEGRATOR_CLIENT_ID',
        'UAP_INTEGRATOR_CLIENT_SECRET',
        'AUTH0_TOKEN_URL',
        'AUTH0_AUDIENCE',
    ]
    const previous = new Map(names.map((name) => [name, process.env[name]]))
    const config =
        settings.environment.bindings['uap-standard-proxy.config-api']
    const transformer = settings.environment.bindings['transformer.api']
    const originalConfig = { ...config }
    const originalTransformer = { ...transformer }
    const request = playwright.request as unknown as {
        newContext: () => Promise<unknown>
    }
    const originalNewContext = request.newContext
    let contexts = 0
    try {
        for (const name of names) process.env[name] = 'fake-value'
        config.authMode = 'bypass'
        config.bypassToken = 'local'
        transformer.authMode = 'bypass'
        transformer.bypassToken = 'local'
        request.newContext = async () => {
            if (contexts++) throw new Error('context creation failed')
            return {
                dispose: async () => {
                    throw new Error('sensitive-disposal-detail')
                },
            }
        }
        const error = await flowPreflight('cr-cancellation').catch(
            (reason: unknown) => reason
        )
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toContain(
            `failing hop: test-runner -> uap-standard-proxy.config-api | correlation id: ${correlationId}`
        )
        expect((error as Error).message).not.toContain(
            'sensitive-disposal-detail'
        )
    } finally {
        request.newContext = originalNewContext
        Object.assign(config, originalConfig)
        config.bypassToken = originalConfig.bypassToken
        Object.assign(transformer, originalTransformer)
        transformer.bypassToken = originalTransformer.bypassToken
        for (const [name, value] of previous) {
            if (value === undefined) delete process.env[name]
            else process.env[name] = value
        }
    }
})

test('route probe releases its scenario when context disposal fails', async ({
    workerRouteProbe,
    liveRouteProbe,
    correlationId,
    playwright,
}) => {
    const binding =
        settings.environment.bindings['uap-standard-proxy.proxy-runtime']
    const original = { ...binding }
    const request = playwright.request as unknown as {
        newContext: () => Promise<unknown>
    }
    const originalNewContext = request.newContext
    const originalRelease = simulator.release
    const releasedBefore = released.length
    const names = [
        'UAP_INTEGRATOR_CLIENT_ID',
        'UAP_INTEGRATOR_CLIENT_SECRET',
        'AUTH0_TOKEN_URL',
        'AUTH0_AUDIENCE',
    ]
    const previous = new Map(names.map((name) => [name, process.env[name]]))
    try {
        for (const name of names) process.env[name] = 'fake-value'
        binding.authMode = 'bypass'
        binding.bypassToken = 'local'
        request.newContext = async () => ({
            post: async () => ({}),
            dispose: async () => {
                throw new Error('sensitive-disposal-detail')
            },
        })
        simulator.release = async (entry) => {
            await originalRelease.call(simulator, entry)
            throw new Error('sensitive-release-detail')
        }
        const error = await workerRouteProbe().catch(
            (reason: unknown) => reason
        )
        expect(released).toHaveLength(releasedBefore + 1)
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).not.toContain(
            'sensitive-disposal-detail'
        )
        expect((error as Error).message).not.toContain(
            'sensitive-release-detail'
        )
        const probe = liveRouteProbe()
        await expect(probe).rejects.toThrow(
            `failing hop: test-runner -> uap-standard-proxy.proxy-runtime | correlation id: ${correlationId}`
        )
        await expect(probe).rejects.toThrow(
            `failing hop: test-runner -> provider-simulator | correlation id: ${correlationId}`
        )
    } finally {
        request.newContext = originalNewContext
        simulator.release = originalRelease
        Object.assign(binding, original)
        binding.bypassToken = original.bypassToken
        for (const [name, value] of previous) {
            if (value === undefined) delete process.env[name]
            else process.env[name] = value
        }
    }
})

setupFailureTest(
    'route probe reports context setup failures with the test correlation',
    async ({ workerRouteProbe, liveRouteProbe, correlationId, playwright }) => {
        const binding =
            settings.environment.bindings['uap-standard-proxy.proxy-runtime']
        const original = { ...binding }
        const request = playwright.request as unknown as {
            newContext: () => Promise<unknown>
        }
        const originalNewContext = request.newContext
        const names = [
            'UAP_INTEGRATOR_CLIENT_ID',
            'UAP_INTEGRATOR_CLIENT_SECRET',
            'AUTH0_TOKEN_URL',
            'AUTH0_AUDIENCE',
        ]
        const previous = new Map(names.map((name) => [name, process.env[name]]))
        const releasedBefore = setupProbeReleases
        try {
            for (const name of names) process.env[name] = 'fake-value'
            binding.authMode = 'bypass'
            binding.bypassToken = 'local'
            request.newContext = async () => {
                throw new Error('sensitive-context-detail')
            }
            const error = await workerRouteProbe().catch(
                (reason: unknown) => reason
            )
            expect(error).toBeInstanceOf(Error)
            expect((error as Error).message).not.toContain(
                'sensitive-context-detail'
            )
            expect((error as Error).message).not.toContain(
                'sensitive-release-detail'
            )
            expect(setupProbeReleases).toBe(releasedBefore + 1)
            const probe = liveRouteProbe()
            await expect(probe).rejects.toThrow(
                `failing hop: test-runner -> uap-standard-proxy.proxy-runtime | correlation id: ${correlationId}`
            )
            await expect(probe).rejects.toThrow(
                `failing hop: test-runner -> provider-simulator | correlation id: ${correlationId}`
            )
        } finally {
            request.newContext = originalNewContext
            Object.assign(binding, original)
            binding.bypassToken = original.bypassToken
            for (const [name, value] of previous) {
                if (value === undefined) delete process.env[name]
                else process.env[name] = value
            }
        }
    }
)

test('flow assertions reject incorrect response and provider-call fields', () => {
    const vin = 'PWT12345678901234'
    const request = applyChanges(cancellationRequest(vin), {
        lenderId: DROP,
        dealer: { addressLine2: 'Suite 5', name: DROP },
    })
    expect(request).not.toHaveProperty('lenderId')
    expect(request.dealer).toMatchObject({ addressLine2: 'Suite 5' })
    expect(request.dealer).not.toHaveProperty('name')
    expect(request.customer).toMatchObject({ firstName: 'PWT' })

    const call = {
        agreementCancelQuoteRequests: [
            { agreementNumber: 'PWT00001', odometer: 40000 },
        ],
        receivedDate: new Date().toISOString().slice(0, 10),
    }
    const values = { vin, correlation: 'pwt-correlation' }
    expect(
        partialProblems(
            call,
            fill(
                {
                    agreementCancelQuoteRequests: [{ odometer: 40000 }],
                    receivedDate: TODAY,
                },
                values
            )
        )
    ).toEqual([])
    expect(
        partialProblems(call, {
            agreementCancelQuoteRequests: [{ odometer: 1 }],
        })
    ).toEqual([
        '$.agreementCancelQuoteRequests.0.odometer: expected 1, got 40000',
    ])
    expect(
        partialProblems(call, { agreementCancelQuoteRequests: [{}, {}] })
    ).toHaveLength(1)

    const response: CancellationResponse = {
        correlationId: 'pwt-correlation',
        vin,
        productType: 'VSC',
        outcome: 'cancelled',
        reasonCode: 'CANCEL_CASE_CREATED',
        cancelCallStatus: 'sent_succeeded',
        retryable: false,
        message: null,
        contract: {
            agreementNumber: 'PWT00001',
            status: 'Active',
            mappedStatus: 'Active',
            resolutionCode: 'Active',
            resolutionDescription: 'Active',
            providerCancelDate: null,
            providerExpireDate: '2029-01-15',
            retailCost: '1000.00',
            termMonths: '60',
        },
        quote: {
            refundDue: '250.00',
            cancelFee: '25.00',
            cancelPercent: '25.0',
            providerObligation: '50.00',
            dealerObligation: '100.00',
        },
        calculatedPayee: 'Customer',
        refNumber: 'PWT-CANCEL',
    }
    expect(() => assertCancellationResponseContract(response)).not.toThrow()
    expect(() => assertOutcomeConsistency(response)).not.toThrow()
    expect(() =>
        assertCancellationResponseContract({
            ...response,
            quote: { ...response.quote, refundDue: '250' },
        })
    ).toThrow()
    expect(() =>
        assertOutcomeConsistency({ ...response, cancelCallStatus: 'not_sent' })
    ).toThrow()
    expect(() =>
        assertOutcomeConsistency({ ...response, retryable: true })
    ).toThrow()
})
