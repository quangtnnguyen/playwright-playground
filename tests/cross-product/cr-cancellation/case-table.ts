import { test as base } from '@fixtures'
import type {
    CancellationErrorTitle,
    CancellationParty,
    CancellationRequest,
    CancellationResponse,
} from '@products/contracts-routing/api'
import type { TmisReply } from '@simulator/tmis/replies'
import type { ScenarioSpec } from '@simulator/tmis/scenarios'
import {
    knownGaps,
    type KnownGapId,
} from '@tests/cross-product/cr-cancellation/known-gaps'
import {
    KnownGapReproduced,
    CASE_VIN,
    CORRELATION,
    DROP,
    TODAY,
    caseRequires,
    runCancellationCase,
} from '@tests/cross-product/cr-cancellation/cancellation-case'

export { CASE_VIN, CORRELATION, DROP, TODAY, caseRequires }

/** The default cancel date of `cancellationRequest()`. */
export const CANCEL_DATE = '2026-10-01'
/** Lender ID that matches no Contracts Routing record (unconfigured: channel FIS, Dealer payee). */
export const UNCONFIGURED_LENDER = '99999999999999999'
/** The second tenant's (T002) Mazda provider; prerequisite P7. */
export const MAZDA_PROVIDER = '14439473524072747789'

export type Drop = typeof DROP
export type Operation = 'search' | 'quote' | 'cancel'
export type CasePrerequisite = 'P7' | 'P8' | 'P9'
export type LocalHook =
    | 'token-fault-search'
    | 'token-fault-quote'
    | 'token-fault-cancel'
    | 'uap-reject-cancel'
    | 'uap-error-search'
    | 'voided-search'

type PartyChanges = {
    [K in keyof CancellationParty]?: CancellationParty[K] | Drop
}

/** Changes to `cancellationRequest(vin)`; `DROP` removes the key. */
export type RequestChanges = { vin?: Drop } & {
    [K in Exclude<keyof CancellationRequest, 'vin'>]?:
        | (CancellationRequest[K] extends CancellationParty
              ? PartyChanges | (K extends 'dealer' ? null : never)
              : CancellationRequest[K])
        | Drop
}

/** Changes to the request headers; `DROP` omits the header. */
export interface HeaderChanges {
    'X-Api-Provider'?: string | Drop
    'X-Correlation-ID'?: string | Drop
}

/** A deep PartialMatch match: arrays element by element; `TODAY`, `CASE_VIN`, `CORRELATION` are filled in. */
export type PartialMatch = { [key: string]: unknown }

export interface ExpectedOutcome {
    /** HTTP status; default 200. */
    status?: number
    outcome?: CancellationResponse['outcome']
    reasonCode?: string
    cancelCallStatus?: CancellationResponse['cancelCallStatus']
    retryable?: boolean
    message?: string | null
    messageIncludes?: readonly string[]
    /** `calculatedPayee`. */
    payee?: CancellationResponse['calculatedPayee']
    contract?: PartialMatch | null
    quote?: PartialMatch | null
    refNumber?: string | null
    /** Other top-level response fields. */
    fields?: PartialMatch
    /** Problem title, error fields (or fields with their messages), and detail of a 4xx. */
    title?: CancellationErrorTitle
    errors?: readonly string[] | Record<string, string[]>
    detail?: string
    /** Echoed correlation ID when the header is changed: a value, or a generated one. */
    correlation?: 'generated' | string
    /** Exact call counts for the case's VIN. */
    calls?: { search?: number; quote?: number; cancel?: number }
    order?: readonly Operation[]
    passes?: readonly ('' | 'Y')[]
    /** agreementNumber of the quoted agreement. */
    quotedAgreement?: string
    /** Exact body of the first search call. */
    searchBody?: PartialMatch
    quoteBody?: PartialMatch
    cancelBody?: PartialMatch
    /** `quoteBody` and `cancelBody` list every field: an extra one fails the case. */
    exactBodies?: true
    /** PartialMatch match on every recorded call; `authorization` compares presence only. */
    headers?: Record<string, string | boolean>
    /** Contracts Routing local log entries for the correlation ID. */
    logs?: {
        request?: PartialMatch
        uapCalls?: readonly Operation[]
        /** The one `cancellation_resolved` entry. */
        resolved?: PartialMatch
        /** `cancellation_request` has exactly its twelve keys plus the log envelope. */
        exactRequestKeys?: boolean
        /** Text that appears in no row of the recent log window, whatever its correlation ID. */
        absentText?: readonly string[]
    }
    /** Response time limit of the business request. */
    maxMs?: number
}

/** The case's body sent again with changes, for a check that covers several values. */
export interface CaseVariant {
    label: string
    request: RequestChanges
    /** As `rawBody` of a case. */
    rawBody?: unknown
    /** Changes over the case's headers; `DROP` omits the header. */
    headers?: Pick<HeaderChanges, 'X-Api-Provider'>
    expect: {
        status?: number
        /** The case's status, and its body except `correlationId`. */
        sameBodyAsCase?: true
        outcome?: CancellationResponse['outcome']
        reasonCode?: string
        cancelCallStatus?: CancellationResponse['cancelCallStatus']
        errors?: readonly string[]
        title?: CancellationErrorTitle
        detail?: string
        /** `calculatedPayee`. */
        payee?: CancellationResponse['calculatedPayee']
        /** Calls this variant added. */
        calls?: { search?: number; quote?: number; cancel?: number }
        /** PartialMatch match on this variant's cancel call. */
        cancelBody?: PartialMatch
    }
}

export interface CancellationCase {
    id: `TC-${number}.${number}`
    title: string
    purpose: 'smoke' | 'regression'
    ac: `AC${string}`
    /** Exact legacy request name(s), without `.request.yaml`. */
    legacy: string | readonly string[]
    request?: RequestChanges
    /** Sent as it is in place of the request body, for a body that is not an object. */
    rawBody?: unknown
    headers?: HeaderChanges
    hook?: LocalHook
    tmis: ScenarioSpec | 'not-reached'
    expect: ExpectedOutcome
    variants?: readonly CaseVariant[]
    requires?: readonly CasePrerequisite[]
    knownGap?: KnownGapId
    auth?: 'missing-token' | 'token-without-scope'
    /** Why an expectation differs from legacy because of repository data. */
    rewritten?: string
}

export const FLOW_TAGS = [
    '@contracts-routing',
    '@uap-standard-proxy',
    '@transformer',
    '@cross-product',
    '@flow:cr-cancellation',
] as const

export function sectionOf(id: string): number {
    const match = /^TC-(\d+)\.\d+$/.exec(id)
    if (!match) throw new Error(`Invalid case ID: ${id}`)
    return Number(match[1])
}

function replies(row: CancellationCase): TmisReply[] {
    if (row.tmis === 'not-reached') return []
    const { search, quote, cancel } = row.tmis
    return [search?.firstPass, search?.secondPass, quote, cancel].filter(
        (reply): reply is TmisReply =>
            Boolean(reply) && reply !== 'same' && reply !== 'none'
    )
}

export function isTransportFault(row: CancellationCase): boolean {
    return replies(row).some(
        (reply) =>
            reply.kind === 'drop' ||
            reply.kind === 'raw' ||
            (reply.kind === 'json' && reply.body === null)
    )
}

export function isTiming(row: CancellationCase): boolean {
    return replies(row).some(
        (reply) => reply.kind !== 'drop' && Boolean(reply.delayMs)
    )
}

export function caseTags(row: CancellationCase): string[] {
    return [
        `@${row.purpose}`,
        `@ac-${row.ac.slice(2).toLowerCase()}`,
        ...(row.auth ? ['@auth'] : []),
        ...(row.hook ? ['@hook'] : []),
        ...(isTransportFault(row) ? ['@transport-fault'] : []),
        ...(isTiming(row) ? ['@timing'] : []),
    ]
}

export function validateRows(
    sections: Record<number, string>,
    rows: readonly CancellationCase[]
): void {
    const ids = new Set<string>()
    const legacy = new Set<string>()
    for (const row of rows) {
        if (ids.has(row.id)) throw new Error(`Duplicate case ID: ${row.id}`)
        ids.add(row.id)
        if (!sections[sectionOf(row.id)])
            throw new Error(`${row.id}: section ${sectionOf(row.id)} missing`)
        for (const name of [row.legacy].flat()) {
            if (legacy.has(name))
                throw new Error(`Duplicate legacy request: ${name}`)
            legacy.add(name)
        }
        if (row.hook && row.tmis === 'not-reached')
            throw new Error(`${row.id}: hook and 'not-reached' are exclusive`)
        if (row.knownGap && !(row.knownGap in knownGaps))
            throw new Error(`${row.id}: unknown known gap ${row.knownGap}`)
        if (row.knownGap && row.variants?.length)
            throw new Error(
                `${row.id}: a known gap describes one response; give each variant its own row`
            )
    }
}

export const test = base.extend<{
    runCancellationCase: (row: CancellationCase) => Promise<void>
}>({
    runCancellationCase: async (
        {
            flowPreflight,
            liveRouteProbe,
            tmisScenario,
            tmisSimulator,
            correlationId,
            hookCorrelationId,
            requireCasePrerequisite,
            surfaceContext,
            skipStubMode,
            attachFlowEvidence,
        },
        use
    ) => {
        await use(async (row) => {
            await runCancellationCase(
                {
                    flowPreflight,
                    liveRouteProbe,
                    tmisScenario,
                    tmisSimulator,
                    correlationId,
                    hookCorrelationId,
                    requireCasePrerequisite,
                    surfaceContext,
                    skipStubMode,
                    attachFlowEvidence,
                },
                row
            ).catch((error: unknown) => {
                // Only a confirmed gap is an expected failure; every other error stays a failure.
                if (error instanceof KnownGapReproduced)
                    base.fail(
                        true,
                        `known gap ${error.gap}: ${knownGaps[error.gap].description}`
                    )
                throw error
            })
        })
    },
})

/**
 * One `test.describe('<n>. <title>')` per section, in numeric order, and one test per row titled
 * `<id> — <title>` (contracts/case-table.md).
 */
export function defineCaseTests(
    sections: Record<number, string>,
    rows: readonly CancellationCase[],
    suiteTags: readonly string[]
): void {
    validateRows(sections, rows)
    const numbers = Object.keys(sections)
        .map(Number)
        .sort((a, b) => a - b)
    for (const number of numbers) {
        const inSection = rows.filter((row) => sectionOf(row.id) === number)
        if (!inSection.length) continue
        test.describe(
            `${number}. ${sections[number]}`,
            { tag: [...FLOW_TAGS, ...suiteTags] },
            () => {
                for (const row of inSection) {
                    // `caseTags` returns an array, which the rule cannot see; platform checks cover tags.
                    // eslint-disable-next-line playwright/valid-test-tags
                    test(
                        `${row.id} — ${row.title}`,
                        {
                            tag: caseTags(row),
                            annotation: row.knownGap
                                ? [
                                      {
                                          type: 'known-gap',
                                          description: `${row.knownGap}: ${knownGaps[row.knownGap].description}`,
                                      },
                                  ]
                                : [],
                        },
                        async ({ runCancellationCase }) => {
                            if (isTiming(row)) test.slow()
                            await runCancellationCase(row)
                        }
                    )
                }
            }
        )
    }
}
