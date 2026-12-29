import { expect, test } from '@fixtures'
import { assertStatus } from '@shared/assertions'
import { requireRealAuth } from '@shared/auth/auth-mode'
import { requireIdentity } from '@shared/auth/identities'
import { markBlocked } from '@shared/preflight/blocked'
import { redactEvidence } from '@shared/reporting/redact'
import {
    assertCancellationError,
    assertCancellationResponseContract,
    assertOutcomeConsistency,
    cancellationHeaders,
    cancellationUrl,
    getLocalLogs,
    postCancellation,
    type CancellationRequest,
    type CancellationResponse,
    type LocalLogEntry,
} from '@products/contracts-routing/api'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import type { APIRequestContext, APIResponse } from '@playwright/test'
import type { IdentityId } from '@products/registry'
import type { FlowId } from '@relationships/map'
import type {
    ProviderSimulator,
    RecordedCall,
    RegisteredScenario,
} from '@simulator/provider-simulator'
import { scenarioFor, type TmisScenario } from '@simulator/tmis/scenarios'
import type {
    CancellationCase,
    CasePrerequisite,
    CaseVariant,
    ExpectedOutcome,
    LocalHook,
    Operation,
    RequestChanges,
} from '@tests/cross-product/cr-cancellation/case-table'
import {
    knownGaps,
    type KnownGapId,
} from '@tests/cross-product/cr-cancellation/known-gaps'

/** In `request` or `headers`: remove the key. */
export const DROP = '__drop__' as const
/** In an expected body: today's date (UTC), as Contracts Routing sends `receivedDate`. */
export const TODAY = '__today__' as const
/** In expected headers or bodies: the correlation ID the case sent. */
export const CORRELATION = '__correlation__' as const
/** In an expected body: the case's synthetic VIN. */
export const CASE_VIN = '__case_vin__' as const

export type ScenarioInput = ((vin: string) => TmisScenario) | 'not-reached'

export interface CancellationCaseFixtures {
    flowPreflight: (flow: FlowId) => Promise<void>
    liveRouteProbe: () => Promise<void>
    tmisScenario: (input: ScenarioInput) => Promise<RegisteredScenario>
    tmisSimulator: Pick<ProviderSimulator, 'calls'>
    correlationId: string
    hookCorrelationId: (hook: LocalHook) => string
    requireCasePrerequisite: (
        id: CasePrerequisite,
        options?: { tokenFault?: boolean }
    ) => Promise<void>
    surfaceContext: (
        surface: 'contracts-routing.api',
        options?: { correlationId?: string; identity?: IdentityId }
    ) => Promise<APIRequestContext>
    skipStubMode: (body: { reasonCode?: string }) => void
    attachFlowEvidence: (evidence: {
        response: unknown
        logs: unknown
        calls: RecordedCall[]
        hop: string
        correlationId: string
    }) => Promise<string>
}

export function today(): string {
    return new Date().toISOString().slice(0, 10)
}

export function caseRequires(row: CancellationCase): CasePrerequisite[] {
    const required = [...(row.requires ?? [])]
    if (row.hook && !required.includes('P8')) required.push('P8')
    return required
}

/** `cancellationRequest(vin)` with the changes applied; `DROP` removes a key. */
export function applyChanges(
    base: CancellationRequest,
    changes: RequestChanges = {}
): Record<string, unknown> {
    const body = structuredClone(base) as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(changes)) {
        if (value === DROP) {
            delete body[key]
        } else if (
            value &&
            typeof value === 'object' &&
            body[key] &&
            typeof body[key] === 'object'
        ) {
            const nested = { ...(body[key] as Record<string, unknown>) }
            for (const [field, item] of Object.entries(value)) {
                if (item === DROP) delete nested[field]
                else nested[field] = item
            }
            body[key] = nested
        } else {
            body[key] = value
        }
    }
    return body
}

interface FillValues {
    vin: string
    correlation: string
}

export function fill(value: unknown, values: FillValues): unknown {
    if (value === TODAY) return today()
    if (value === CASE_VIN) return values.vin
    if (value === CORRELATION) return values.correlation
    if (Array.isArray(value)) return value.map((item) => fill(item, values))
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
                key,
                fill(item, values),
            ])
        )
    }
    return value
}

/** Every key of `expected` matches in `actual`; arrays element by element and of equal length. */
export function partialProblems(
    actual: unknown,
    expected: unknown,
    path = '$',
    out: string[] = []
): string[] {
    if (expected !== null && typeof expected === 'object') {
        if (actual === null || typeof actual !== 'object') {
            out.push(
                `${path}: expected an object or array, got ${JSON.stringify(actual)}`
            )
            return out
        }
        if (
            Array.isArray(expected) &&
            (!Array.isArray(actual) || actual.length !== expected.length)
        ) {
            out.push(
                `${path}: expected ${expected.length} items, got ${JSON.stringify(actual)}`
            )
            return out
        }
        for (const [key, item] of Object.entries(expected)) {
            partialProblems(
                (actual as Record<string, unknown>)[key],
                item,
                `${path}.${key}`,
                out
            )
        }
        return out
    }
    if (actual !== expected) {
        out.push(
            `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        )
    }
    return out
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

function assertPartial(
    title: string,
    actual: unknown,
    expected: unknown,
    exact = false
) {
    expect(partialProblems(actual, expected), title).toEqual([])
    if (exact) expect(actual, `${title}, every field`).toEqual(expected)
}

function ofKind(calls: RecordedCall[], operation: Operation): RecordedCall[] {
    return calls.filter((call) => call.operation === operation)
}

function counts(calls: RecordedCall[]) {
    return {
        search: ofKind(calls, 'search').length,
        quote: ofKind(calls, 'quote').length,
        cancel: ofKind(calls, 'cancel').length,
    }
}

function divertedOperation(hook: LocalHook): Operation | undefined {
    if (hook === 'uap-reject-cancel') return 'cancel'
    if (hook === 'uap-error-search') return 'search'
    if (hook.startsWith('token-fault-'))
        return hook.slice('token-fault-'.length) as Operation
    return undefined
}

async function parse(response: APIResponse): Promise<unknown> {
    const text = await response.text()
    try {
        return JSON.parse(text)
    } catch {
        return text
    }
}

/** The response-level expectations shared by a case and its variants. */
function assertResponse(
    response: APIResponse,
    body: unknown,
    expected: Pick<
        ExpectedOutcome,
        | 'status'
        | 'outcome'
        | 'reasonCode'
        | 'cancelCallStatus'
        | 'title'
        | 'errors'
        | 'detail'
    >,
    vin: string
): void {
    const status = expected.status ?? 200
    assertStatus(response, status)
    expect(
        response.headers()['x-correlation-id'],
        'the response carries X-Correlation-ID'
    ).toBeTruthy()
    if (status === 200) {
        assertCancellationResponseContract(body)
        const result = body as CancellationResponse
        assertOutcomeConsistency(result)
        expect(result.vin, 'vin').toBe(vin)
        for (const key of [
            'outcome',
            'reasonCode',
            'cancelCallStatus',
        ] as const)
            if (expected[key] !== undefined)
                expect(result[key], key).toBe(expected[key])
    } else if (status >= 400 && status < 500) {
        expect(
            response.headers()['content-type'] ?? '',
            'problem content type'
        ).toContain('application/problem+json')
        assertCancellationError(body, {
            status,
            title: expected.title,
            errors: expected.errors as string[] | Record<string, string[]>,
            detail: expected.detail,
        })
    }
}

async function waitForCalls(
    simulator: Pick<ProviderSimulator, 'calls'>,
    vin: string,
    ready: (calls: RecordedCall[]) => boolean
): Promise<RecordedCall[]> {
    let calls: RecordedCall[] = []
    // A timeout is not an error here: the caller's assertions report what was missing.
    await expect
        .poll(
            async () => {
                calls = await simulator.calls(vin)
                return ready(calls)
            },
            { timeout: 5000, intervals: [200] }
        )
        .toBe(true)
        .catch(() => undefined)
    return calls
}

function callsMatch(calls: RecordedCall[], expected: ExpectedOutcome): boolean {
    const actual = counts(calls)
    return (
        Object.entries(expected.calls ?? {}).every(
            ([operation, count]) => actual[operation as Operation] === count
        ) &&
        (!expected.order ||
            JSON.stringify(calls.map((call) => call.operation)) ===
                JSON.stringify(expected.order))
    )
}

/** The response is exactly the known gap's `actual` result; the caller marks the failure as expected. */
export class KnownGapReproduced extends Error {
    constructor(
        readonly gap: KnownGapId,
        message: string
    ) {
        super(message)
        this.name = 'KnownGapReproduced'
    }
}

export async function runCancellationCase(
    fixtures: CancellationCaseFixtures,
    row: CancellationCase
): Promise<void> {
    if (row.auth) {
        requireRealAuth('contracts-routing.api')
        if (row.auth === 'token-without-scope')
            requireIdentity('contracts-routing-no-cancel-scope', {
                authCase: true,
            })
    }
    await fixtures.flowPreflight('cr-cancellation')
    await fixtures.liveRouteProbe()
    for (const id of caseRequires(row))
        await fixtures.requireCasePrerequisite(id, {
            tokenFault: id === 'P8' && row.hook?.startsWith('token-fault-'),
        })

    const baseCorrelation = row.hook
        ? fixtures.hookCorrelationId(row.hook)
        : fixtures.correlationId
    const headerChange = row.headers?.['X-Correlation-ID']
    const sent =
        headerChange === undefined
            ? baseCorrelation
            : headerChange === DROP
              ? null
              : headerChange
    const generated = sent === null || sent === ''
    const providerHeader = row.headers?.['X-Api-Provider']
    const extraHeaders: Record<string, string | null> =
        providerHeader === undefined
            ? {}
            : {
                  'X-Api-Provider':
                      providerHeader === DROP ? null : providerHeader,
              }

    let scenario: RegisteredScenario | undefined
    let context: APIRequestContext | undefined
    let response: APIResponse | undefined
    let responseEvidence: unknown = null
    let elapsed = 0
    let stage: 'scenario' | 'context' | 'request' | 'assertions' = 'scenario'
    let evidenceCorrelation = sent || baseCorrelation

    async function fail(error: unknown, gap?: KnownGapId): Promise<never> {
        const calls = scenario
            ? await fixtures.tmisSimulator.calls(scenario.vin).catch(() => [])
            : []
        const logs = context
            ? await getLocalLogs(context, evidenceCorrelation).catch(() => [])
            : []
        const reason =
            (responseEvidence as { reasonCode?: string } | null)?.reasonCode ??
            ''
        const hop =
            stage === 'scenario'
                ? 'test-runner -> provider-simulator'
                : stage === 'context'
                  ? 'test-runner -> contracts-routing.api'
                  : /TRANSFORM|SCHEMA|UAP_ERROR/i.test(reason)
                    ? 'uap-standard-proxy -> transformer'
                    : !calls.length
                      ? 'contracts-routing -> uap-standard-proxy'
                      : reason.startsWith('PROVIDER_')
                        ? 'uap-standard-proxy -> tmis-provider'
                        : 'contracts-routing -> uap-standard-proxy'
        let header = `failing hop: ${String(redactEvidence(hop))} | correlation id: ${String(redactEvidence(evidenceCorrelation))}`
        try {
            header = await fixtures.attachFlowEvidence({
                response: responseEvidence,
                logs,
                calls,
                hop,
                correlationId: evidenceCorrelation,
            })
        } catch {
            // Preserve the failure header even if attaching evidence fails.
        }
        const reported = `${header}\n${String(redactEvidence(messageOf(error)))}`
        throw gap ? new KnownGapReproduced(gap, reported) : new Error(reported)
    }

    try {
        scenario = await fixtures.tmisScenario(
            row.tmis === 'not-reached'
                ? 'not-reached'
                : (vin) =>
                      scenarioFor(
                          vin,
                          row.tmis as Exclude<
                              CancellationCase['tmis'],
                              'not-reached'
                          >
                      )
        )
        stage = 'context'
        context = await fixtures.surfaceContext('contracts-routing.api', {
            ...(headerChange === undefined
                ? { correlationId: baseCorrelation }
                : {}),
            ...(row.auth === 'token-without-scope'
                ? { identity: 'contracts-routing-no-cancel-scope' as const }
                : {}),
        })
        stage = 'request'
        const started = Date.now()
        const payload =
            row.rawBody ??
            applyChanges(cancellationRequest(scenario.vin), row.request)
        response = await postCancellation(context, payload, sent, extraHeaders)
        elapsed = Date.now() - started
        responseEvidence = await parse(response)
        await attachExchange('cr-exchange.json', {
            label: `${row.id} — ${row.title}`,
            payload,
            headers: cancellationHeaders(sent, extraHeaders),
            response,
            body: responseEvidence,
            elapsed,
        })
    } catch (error) {
        await fail(error)
    }
    const vin = scenario!.vin
    if (response!.status() === 200 && responseEvidence)
        fixtures.skipStubMode(responseEvidence as { reasonCode?: string })
    if (row.hook) {
        const diverted = divertedOperation(row.hook)
        const calls = await fixtures.tmisSimulator.calls(vin)
        if (diverted && calls.some((call) => call.operation === diverted))
            markBlocked('blocked by prerequisite P8: local fault hook inactive')
    }

    stage = 'assertions'
    async function assertCase(expected: ExpectedOutcome): Promise<void> {
        assertResponse(response!, responseEvidence, expected, vin)
        const echoed = response!.headers()['x-correlation-id']
        const body = responseEvidence as Record<string, unknown>
        const correlation = generated
            ? String(body?.correlationId ?? echoed ?? '')
            : sent!
        evidenceCorrelation = correlation
        if (!generated) expect(echoed, 'X-Correlation-ID').toBe(sent)
        if (response!.status() === 200) {
            if (generated) {
                expect(correlation, 'a generated correlationId').not.toBe('')
                expect(echoed, 'the header echoes the generated id').toBe(
                    correlation
                )
            } else {
                expect(body.correlationId, 'correlationId').toBe(sent)
            }
            if (expected.correlation && expected.correlation !== 'generated')
                expect(body.correlationId).toBe(expected.correlation)
        }
        const values = { vin, correlation }
        const top = {
            retryable: 'retryable',
            message: 'message',
            payee: 'calculatedPayee',
            refNumber: 'refNumber',
        } as const
        for (const [key, field] of Object.entries(top)) {
            const want = expected[key as keyof typeof top]
            if (want !== undefined) expect(body[field], field).toEqual(want)
        }
        for (const text of expected.messageIncludes ?? [])
            expect(String(body.message), 'message').toContain(text)
        for (const key of ['contract', 'quote'] as const) {
            const want = expected[key]
            if (want === null) expect(body[key], key).toBeNull()
            else if (want) assertPartial(key, body[key], fill(want, values))
        }
        if (expected.fields)
            assertPartial('response', body, fill(expected.fields, values))
        if (expected.maxMs !== undefined)
            expect(elapsed, 'response time (ms)').toBeLessThan(expected.maxMs)

        const calls = await waitForCalls(fixtures.tmisSimulator, vin, (list) =>
            callsMatch(list, expected)
        )
        if (row.tmis === 'not-reached')
            expect(calls, 'no provider call for the VIN').toEqual([])
        const actualCounts = counts(calls)
        for (const [operation, count] of Object.entries(expected.calls ?? {}))
            expect(
                actualCounts[operation as Operation],
                `${operation} calls`
            ).toBe(count)
        if (expected.order)
            expect(
                calls.map((call) => call.operation),
                'call order'
            ).toEqual(expected.order)
        const searches = ofKind(calls, 'search')
        if (expected.passes)
            expect(
                searches.map(
                    (call) =>
                        (call.body as { coreSystems?: string }).coreSystems
                ),
                'search passes'
            ).toEqual(expected.passes)
        const firstQuote = ofKind(calls, 'quote')[0]
        if (expected.quotedAgreement) {
            expect(firstQuote, 'a quote call').toBeDefined()
            expect(
                (
                    firstQuote.body as {
                        agreementCancelQuoteRequests?: Array<{
                            agreementNumber?: string
                        }>
                    }
                ).agreementCancelQuoteRequests?.[0]?.agreementNumber,
                'quoted agreement'
            ).toBe(expected.quotedAgreement)
        }
        if (expected.searchBody) {
            expect(searches[0], 'a search call').toBeDefined()
            expect(searches[0].body, 'search body').toEqual(
                fill(expected.searchBody, values)
            )
        }
        if (expected.quoteBody)
            assertPartial(
                'quote body',
                firstQuote?.body,
                fill(expected.quoteBody, values),
                expected.exactBodies
            )
        if (expected.cancelBody)
            assertPartial(
                'cancel body',
                ofKind(calls, 'cancel')[0]?.body,
                fill(expected.cancelBody, values),
                expected.exactBodies
            )
        for (const [index, call] of calls.entries()) {
            expect(
                call.headers['x-upstream-trace-id'],
                `trace id of ${call.operation} call ${index + 1}`
            ).toBe(correlation)
            for (const [name, want] of Object.entries(expected.headers ?? {})) {
                if (name === 'authorization')
                    expect(
                        call.authorizationPresent,
                        `authorization present on ${call.operation} call ${index + 1}`
                    ).toBe(want)
                else
                    expect(
                        call.headers[name],
                        `${name} of ${call.operation} call ${index + 1}`
                    ).toBe(fill(want, values))
            }
        }
        if (expected.logs) await assertLogs(context!, correlation, expected)
        const caseResult = { status: response!.status(), body }
        for (const [index, variant] of (row.variants ?? []).entries()) {
            // A failing variant reports its own correlation, response, and logs.
            evidenceCorrelation = `${baseCorrelation}-v${index + 1}`
            responseEvidence = null
            await runVariant(
                fixtures,
                context!,
                vin,
                evidenceCorrelation,
                mergeHeaders(extraHeaders, variant.headers),
                variant,
                caseResult,
                (variantBody) => {
                    responseEvidence = variantBody
                }
            )
        }
    }

    const mismatch = await assertCase(row.expect).then(
        () => undefined,
        (error: unknown) => ({ error })
    )
    if (!row.knownGap) {
        if (mismatch) await fail(mismatch.error)
        return
    }
    const gap = row.knownGap
    if (!mismatch)
        await fail(
            new Error(`known gap ${gap} no longer reproduces: remove knownGap`)
        )
    const other = await assertCase({
        ...row.expect,
        ...knownGaps[gap].actual,
    }).then(
        () => undefined,
        (error: unknown) => ({ error })
    )
    if (other)
        await fail(
            new Error(
                `the case fails for a reason other than known gap ${gap}: ${messageOf(other.error)}`
            )
        )
    await fail(mismatch!.error, gap)
}

/**
 * One Contracts Routing request and its answer, as sent and received: the evidence a passing case
 * keeps. Authorization comes from the context and is never recorded.
 */
async function attachExchange(
    name: string,
    exchange: {
        label: string
        payload: unknown
        headers: Record<string, string>
        response: APIResponse
        body: unknown
        elapsed: number
    }
): Promise<void> {
    const received = exchange.response.headers()
    await test.info().attach(name, {
        body: JSON.stringify(
            redactEvidence({
                label: exchange.label,
                request: {
                    method: 'POST',
                    url: cancellationUrl(),
                    headers: exchange.headers,
                    body: exchange.payload,
                },
                response: {
                    status: exchange.response.status(),
                    headers: Object.fromEntries(
                        ['content-type', 'x-correlation-id']
                            .filter((key) => received[key] !== undefined)
                            .map((key) => [key, received[key]])
                    ),
                    body: exchange.body,
                },
                elapsedMs: exchange.elapsed,
            }),
            null,
            2
        ),
        contentType: 'application/json',
    })
}

async function assertLogs(
    context: APIRequestContext,
    correlation: string,
    expected: ExpectedOutcome
): Promise<void> {
    let entries: LocalLogEntry[] = []
    // A timeout is not an error here: the assertions below report the missing entry.
    await expect
        .poll(
            async () => {
                entries = await getLocalLogs(context, correlation)
                return entries.some(
                    (entry) => entry.message === 'cancellation_request'
                )
            },
            { timeout: 5000, intervals: [250] }
        )
        .toBe(true)
        .catch(() => undefined)
    await test.info().attach('cr-logs.json', {
        body: JSON.stringify(redactEvidence(entries), null, 2),
        contentType: 'application/json',
    })
    const requests = entries.filter(
        (entry) => entry.message === 'cancellation_request'
    )
    expect(requests, 'one cancellation_request log entry').toHaveLength(1)
    if (expected.logs?.request)
        assertPartial(
            'cancellation_request log entry',
            requests[0],
            fill(expected.logs.request, {
                vin: '',
                correlation,
            })
        )
    if (expected.logs?.uapCalls) {
        const uap = entries.filter(
            (entry) => entry.message === 'uap_call'
        ) as Array<Record<string, unknown>>
        expect(
            uap.map((entry) => String(entry.operation)).sort(),
            'one uap_call entry per operation'
        ).toEqual([...expected.logs.uapCalls].sort())
        for (const entry of uap) {
            expect(typeof entry.duration_ms, 'uap_call duration_ms').toBe(
                'number'
            )
            expect(typeof entry.result, 'uap_call result').toBe('string')
        }
    }
    if (expected.logs?.resolved) {
        const resolved = entries.filter(
            (entry) => entry.message === 'cancellation_resolved'
        )
        expect(resolved, 'one cancellation_resolved log entry').toHaveLength(1)
        assertPartial(
            'cancellation_resolved log entry',
            resolved[0],
            fill(expected.logs.resolved, { vin: '', correlation })
        )
    }
    if (expected.logs?.exactRequestKeys && requests[0])
        expect(
            Object.keys(requests[0])
                .filter((key) => !LOG_ENVELOPE_KEYS.includes(key))
                .sort(),
            'cancellation_request keys besides the log envelope'
        ).toEqual([...REQUEST_LOG_KEYS].sort())
    if (expected.logs?.absentText?.length) {
        // Rows without this correlation ID count too, so read the recent window unfiltered.
        const recent = await getLocalLogs(context, undefined, 300)
        const leaking = recent.filter((entry) => {
            const text = JSON.stringify(entry)
            return expected.logs!.absentText!.some((item) =>
                text.includes(item)
            )
        })
        expect(
            leaking.map((entry) => `${entry.message} ${entry.correlation_id}`),
            'log rows that contain the absent text'
        ).toEqual([])
    }
}

/** `log_events.RequestRecord.fields()` in Contracts Routing: the twelve keys, nothing else. */
const REQUEST_LOG_KEYS = [
    'correlation_id',
    'caller_id',
    'vin',
    'agreement_number',
    'product_type',
    'outcome',
    'reason_code',
    'cancel_call_status',
    'calculated_payee',
    'refund_due',
    'cancel_fee',
    'http_status',
] as const

/** Keys the logger adds to every row (AWS Lambda Powertools), not part of a record's own fields. */
const LOG_ENVELOPE_KEYS: readonly string[] = [
    'api_request_id',
    'cold_start',
    'function_arn',
    'function_memory_size',
    'function_name',
    'function_request_id',
    'level',
    'location',
    'message',
    'service',
    'timestamp',
    'xray_trace_id',
]

/** The case's headers with a variant's changes over them; `DROP` omits the header. */
export function mergeHeaders(
    base: Record<string, string | null>,
    changes: CaseVariant['headers'] = {}
): Record<string, string | null> {
    const merged = { ...base }
    for (const [name, value] of Object.entries(changes))
        merged[name] = value === DROP ? null : value
    return merged
}

/** JSON with object keys sorted, so key order alone never makes two bodies differ. */
function canonical(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) =>
        item && typeof item === 'object' && !Array.isArray(item)
            ? Object.fromEntries(
                  Object.entries(item).sort(([a], [b]) => a.localeCompare(b))
              )
            : item
    )
}

/** Status and body equal to the case's; `correlationId` differs by design and is left out. */
export function sameBodyProblems(
    actual: { status: number; body: unknown },
    expected: { status: number; body: unknown }
): string[] {
    const strip = (body: unknown) => {
        if (!body || typeof body !== 'object' || Array.isArray(body))
            return body
        const { correlationId: _ignored, ...rest } = body as Record<
            string,
            unknown
        >
        return rest
    }
    const want = canonical(strip(expected.body))
    const got = canonical(strip(actual.body))
    return [
        ...(actual.status === expected.status
            ? []
            : [`status ${actual.status}, the case's ${expected.status}`]),
        ...(got === want ? [] : [`body ${got}, the case's ${want}`]),
    ]
}

async function runVariant(
    fixtures: CancellationCaseFixtures,
    context: APIRequestContext,
    vin: string,
    correlation: string,
    headers: Record<string, string | null>,
    variant: CaseVariant,
    caseResult: { status: number; body: unknown },
    onResponse: (body: unknown) => void
): Promise<void> {
    try {
        const before = await fixtures.tmisSimulator.calls(vin)
        const payload =
            variant.rawBody ??
            applyChanges(cancellationRequest(vin), variant.request)
        const started = Date.now()
        const response = await postCancellation(
            context,
            payload,
            correlation,
            headers
        )
        const elapsed = Date.now() - started
        const body = await parse(response)
        onResponse(body)
        await attachExchange(
            `cr-exchange-${correlation.split('-').at(-1)}.json`,
            {
                label: `variant ${variant.label}`,
                payload,
                headers: cancellationHeaders(correlation, headers),
                response,
                body,
                elapsed,
            }
        )
        const expected = variant.expect
        assertResponse(
            response,
            body,
            {
                ...expected,
                status:
                    expected.status ??
                    (expected.sameBodyAsCase ? caseResult.status : 200),
            },
            vin
        )
        if (expected.sameBodyAsCase)
            expect(
                sameBodyProblems(
                    { status: response.status(), body },
                    caseResult
                ),
                'the same response as the case'
            ).toEqual([])
        if (expected.payee !== undefined)
            expect(
                (body as { calculatedPayee?: unknown }).calculatedPayee,
                'calculatedPayee'
            ).toEqual(expected.payee)
        const after = await waitForCalls(
            fixtures.tmisSimulator,
            vin,
            (list) =>
                Object.entries(expected.calls ?? {}).every(
                    ([operation, count]) =>
                        counts(list.slice(before.length))[
                            operation as Operation
                        ] === count
                ) &&
                (!expected.cancelBody ||
                    ofKind(list.slice(before.length), 'cancel').length > 0)
        )
        const added = after.slice(before.length)
        for (const [operation, count] of Object.entries(expected.calls ?? {}))
            expect(
                counts(added)[operation as Operation],
                `${operation} calls`
            ).toBe(count)
        if (expected.cancelBody)
            assertPartial(
                'cancel body',
                ofKind(added, 'cancel').at(-1)?.body,
                fill(expected.cancelBody, { vin, correlation })
            )
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`variant ${variant.label}: ${message}`)
    }
}
