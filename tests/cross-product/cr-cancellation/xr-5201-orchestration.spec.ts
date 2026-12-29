import {
    agreement,
    cancelAccepted,
    cancellation,
    found,
    httpError,
    noAgreements,
    quote,
    quoteFailed,
    searchFailed,
    slow,
} from '@simulator/tmis/replies'
import type { ScenarioSpec } from '@simulator/tmis/scenarios'
import {
    defineCaseTests,
    test,
} from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5201-orchestration.cases'

defineCaseTests(sections, rows, suiteTags)

const AC03 = 'XR-5201-AC03-full-objects-match-the-outcome'

/** One earlier case of each other outcome kind: contract and quote carry only what was obtained. */
const outcomeKinds: {
    kind: string
    tmis: ScenarioSpec
    contract: boolean
    quote: boolean
}[] = [
    {
        kind: 'not_cancelled, already cancelled',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Cancelled',
                        cancellationDetails: cancellation(),
                    })
                ),
            },
        },
        contract: true,
        quote: true,
    },
    {
        kind: 'search_failed',
        tmis: { search: { firstPass: noAgreements(), secondPass: 'same' } },
        contract: false,
        quote: false,
    },
    {
        kind: 'retry_later at the quote',
        tmis: { quote: httpError(500) },
        contract: true,
        quote: false,
    },
    {
        kind: 'cancel_failed',
        tmis: { cancel: httpError(400, 'Synthetic rejection') },
        contract: true,
        quote: true,
    },
    {
        kind: 'error at the search',
        tmis: {
            search: {
                firstPass: searchFailed('VPP0001', 'Synthetic search error'),
            },
        },
        contract: false,
        quote: false,
    },
    {
        kind: 'error at the quote',
        tmis: { quote: quoteFailed('400', 'Synthetic quote error') },
        contract: true,
        quote: false,
    },
]

test.describe(
    '3. Objects by outcome — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5201',
        ],
    },
    () => {
        // One request per outcome kind, each with its own VIN and replies.
        test(
            'TC-3.1 — Objects match the outcome',
            { tag: ['@regression', '@ac-03'] },
            async ({ runCancellationCase }) => {
                await test.step('cancelled: contract and quote objects', () =>
                    runCancellationCase({
                        id: 'TC-3.1',
                        title: 'Objects match the outcome',
                        purpose: 'regression',
                        ac: 'AC03',
                        legacy: AC03,
                        tmis: {},
                        expect: {
                            outcome: 'cancelled',
                            contract: {},
                            quote: {},
                        },
                    }))
                for (const item of outcomeKinds) {
                    await test.step(`${item.kind}: contract ${item.contract ? 'object' : 'null'}, quote ${item.quote ? 'object' : 'null'}`, () =>
                        runCancellationCase({
                            id: 'TC-3.1',
                            title: 'Objects match the outcome',
                            purpose: 'regression',
                            ac: 'AC03',
                            legacy: AC03,
                            tmis: item.tmis,
                            expect: {
                                contract: item.contract ? {} : null,
                                quote: item.quote ? {} : null,
                            },
                        }))
                }
            }
        )
    }
)

test.describe.serial(
    '6. Time budget',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5201',
            '@time-budget',
        ],
    },
    () => {
        // Budget 29 s with a 2 s margin; per-call ceilings search 20 s, quote 12 s, cancel 7 s (P9).
        // A cancel starts only with 5 s of the budget left. A search or quote needs 3 s. Each call
        // gets the time left minus the margin, up to its ceiling.
        test(
            'TC-6.1 — Too little time for the cancel is a timeout',
            { tag: ['@regression', '@ac-06', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(120_000)
                await runCancellationCase({
                    id: 'TC-6.1',
                    title: 'Too little time for the cancel is a timeout',
                    purpose: 'regression',
                    ac: 'AC06',
                    legacy: 'XR-5201-AC06-full-too-little-time-for-the-cancel-is-timeout',
                    requires: ['P9'],
                    tmis: {
                        search: { firstPass: slow(14_000, found(agreement())) },
                        quote: slow(11_000, quote()),
                    },
                    expect: {
                        outcome: 'error',
                        reasonCode: 'TIMEOUT',
                        cancelCallStatus: 'not_sent',
                        maxMs: 29_000,
                        calls: { quote: 1, cancel: 0 },
                    },
                })
            }
        )
        test(
            'TC-6.2 — Slow second search leaves the quote too little time',
            { tag: ['@regression', '@ac-07', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(120_000)
                await runCancellationCase({
                    id: 'TC-6.2',
                    title: 'Slow second search leaves the quote too little time',
                    purpose: 'regression',
                    ac: 'AC07',
                    legacy: 'XR-5201-AC07-full-slow-second-search-is-timeout',
                    requires: ['P9'],
                    tmis: {
                        search: {
                            firstPass: slow(5_000, noAgreements()),
                            secondPass: slow(15_000, found(agreement())),
                        },
                        // About 8.8 s are left, so the quote is cut off at about 6.8 s.
                        quote: slow(11_000, quote()),
                    },
                    expect: {
                        outcome: 'retry_later',
                        reasonCode: 'PROVIDER_TIMEOUT',
                        cancelCallStatus: 'not_sent',
                        maxMs: 29_000,
                        passes: ['', 'Y'],
                        contract: {
                            agreementNumber: 'PWT00001',
                            mappedStatus: 'Active',
                        },
                        quote: null,
                        calls: { quote: 1, cancel: 0 },
                    },
                })
            }
        )
        test(
            'TC-6.3 — Time runs out after the cancel started',
            { tag: ['@regression', '@ac-08', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(120_000)
                await runCancellationCase({
                    id: 'TC-6.3',
                    title: 'Time runs out after the cancel started',
                    purpose: 'regression',
                    ac: 'AC08',
                    legacy: 'XR-5201-AC08-full-time-runs-out-after-the-cancel-started',
                    requires: ['P9'],
                    tmis: { cancel: slow(9_000, cancelAccepted('430008001')) },
                    expect: {
                        outcome: 'error',
                        reasonCode: 'CANCEL_RESULT_UNKNOWN',
                        cancelCallStatus: 'unknown',
                        calls: { cancel: 1 },
                    },
                })
            }
        )
        test(
            'TC-6.4 — Second search is cut off when the budget ends',
            { tag: ['@regression', '@ac-07', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(120_000)
                await runCancellationCase({
                    id: 'TC-6.4',
                    title: 'Second search is cut off when the budget ends',
                    purpose: 'regression',
                    ac: 'AC07',
                    legacy: [],
                    requires: ['P9'],
                    tmis: {
                        search: {
                            firstPass: slow(10_000, noAgreements()),
                            // Cut off at about 17 s, before its own 20 s ceiling.
                            secondPass: slow(19_000, found(agreement())),
                        },
                    },
                    expect: {
                        outcome: 'retry_later',
                        reasonCode: 'PROVIDER_TIMEOUT',
                        cancelCallStatus: 'not_sent',
                        maxMs: 29_000,
                        passes: ['', 'Y'],
                        contract: null,
                        quote: null,
                        calls: { search: 2, quote: 0, cancel: 0 },
                    },
                })
            }
        )
        // About 7.7 s are left: enough to start the cancel, but it is cut off at about 5.7 s, before its
        // own 7 s ceiling, so the answer still arrives within the budget.
        test(
            'TC-6.5 — Cancel started late still answers within the budget',
            { tag: ['@regression', '@ac-08', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(120_000)
                await runCancellationCase({
                    id: 'TC-6.5',
                    title: 'Cancel started late still answers within the budget',
                    purpose: 'regression',
                    ac: 'AC08',
                    legacy: [],
                    requires: ['P9'],
                    tmis: {
                        search: { firstPass: slow(10_000, found(agreement())) },
                        quote: slow(11_000, quote()),
                        cancel: slow(9_000, cancelAccepted('430008005')),
                    },
                    expect: {
                        outcome: 'error',
                        reasonCode: 'CANCEL_RESULT_UNKNOWN',
                        cancelCallStatus: 'unknown',
                        maxMs: 29_000,
                        calls: { search: 1, quote: 1, cancel: 1 },
                    },
                })
            }
        )
    }
)

test.describe(
    '12. Logging — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5201',
        ],
    },
    () => {
        // Only the log entries are migrated; metrics are not observable locally.
        test(
            'TC-12.1 — Response is logged',
            { tag: ['@regression', '@ac-12'] },
            async ({ runCancellationCase }) => {
                await runCancellationCase({
                    id: 'TC-12.1',
                    title: 'Response is logged',
                    purpose: 'regression',
                    ac: 'AC12',
                    legacy: 'XR-5201-AC12-full-response-is-logged [local-log]',
                    tmis: {},
                    expect: {
                        outcome: 'cancelled',
                        reasonCode: 'CANCEL_CASE_CREATED',
                        logs: {
                            request: {
                                outcome: 'cancelled',
                                reason_code: 'CANCEL_CASE_CREATED',
                            },
                            uapCalls: ['search', 'quote', 'cancel'],
                        },
                    },
                })
            }
        )
    }
)
