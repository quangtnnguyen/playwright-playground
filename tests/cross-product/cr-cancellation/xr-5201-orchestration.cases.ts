import {
    agreement,
    cancellation,
    found,
    httpError,
    noAgreements,
    zeroRefund,
} from '@simulator/tmis/replies'
import {
    CORRELATION,
    type CancellationCase,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5201'] as const

export const sections = {
    1: 'Order',
    2: 'A stop ends the call',
    4: 'Resolution description',
    5: 'Correlation ID',
} as const

export const rows: readonly CancellationCase[] = [
    // AC01 order
    {
        id: 'TC-1.1',
        title: 'Runs search, quote, and cancel in order',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: 'XR-5201-AC01-full-runs-search-quote-cancel-in-order',
        tmis: {},
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            order: ['search', 'quote', 'cancel'],
        },
    },
    // AC02 a stop ends the call
    {
        id: 'TC-2.1',
        title: 'Search failure stops before the quote',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5201-AC02-full-search-failure-stops-before-the-quote',
        tmis: { search: { firstPass: noAgreements(), secondPass: 'same' } },
        expect: {
            outcome: 'search_failed',
            reasonCode: 'NO_CONTRACT_FOUND',
            cancelCallStatus: 'not_sent',
            contract: null,
            quote: null,
            calls: { quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-2.2',
        title: 'Decision rule stops before the cancel',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5201-AC02-full-decision-rule-stops-before-the-cancel',
        tmis: {
            search: { firstPass: found(agreement({ status: 'Rejected' })) },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'STATUS_NOT_ACTIVE',
            calls: { quote: 1, cancel: 0 },
        },
    },
    {
        id: 'TC-2.3',
        title: 'Retry later stops the call',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5201-AC02-full-retry-later-stops-the-call',
        tmis: { quote: httpError(429, 'Synthetic rate limit') },
        expect: {
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            calls: { quote: 1, cancel: 0 },
        },
    },
    // AC04 resolutionDescription, case by case
    {
        id: 'TC-4.1',
        title: 'Expired before the cancel date resolution',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-expired-before-cancel-date-resolution',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2026-09-30',
                    })
                ),
            },
        },
        expect: {
            reasonCode: 'EXPIRED_BEFORE_CANCEL_DATE',
            calls: { quote: 0 },
            contract: {
                resolutionDescription:
                    "Contract expired in provider's system on 2026-09-30.",
                resolutionCode: 'Expired',
            },
        },
    },
    {
        id: 'TC-4.2',
        title: 'Expired after the cancel date with a zero refund resolution',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-expired-after-cancel-date-zero-refund-resolution',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2027-01-01',
                    })
                ),
            },
            quote: zeroRefund(),
        },
        expect: {
            contract: {
                resolutionDescription:
                    "Contract expired in provider's system on 2027-01-01. Synthetic zero refund reason",
                resolutionCode: 'expired',
            },
        },
    },
    {
        id: 'TC-4.3',
        title: 'Expired after the cancel date resolution',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-expired-after-cancel-date-resolution',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2027-01-01',
                    })
                ),
            },
        },
        expect: {
            contract: {
                resolutionDescription:
                    "Contract expired in provider's system on 2027-01-01.",
                resolutionCode: 'Expired',
            },
        },
    },
    {
        id: 'TC-4.4',
        title: 'Expired without an expiry date resolution is the raw status',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-expired-without-expiry-date-resolution-is-the-raw-status',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ status: 'Expired', expirationDate: undefined })
                ),
            },
        },
        expect: {
            contract: {
                resolutionDescription: 'Expired',
                resolutionCode: 'Expired',
            },
        },
    },
    {
        id: 'TC-4.5',
        title: 'Not expired with a zero refund resolution',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-not-expired-zero-refund-resolution',
        tmis: { quote: zeroRefund() },
        expect: {
            contract: {
                resolutionDescription: 'Synthetic zero refund reason',
                resolutionCode: 'active',
            },
        },
    },
    {
        id: 'TC-4.6',
        title: 'Other results use the raw status',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-other-results-use-the-raw-status',
        tmis: {},
        expect: {
            contract: {
                resolutionDescription: 'Active',
                resolutionCode: 'Active',
            },
        },
    },
    {
        id: 'TC-4.7',
        title: 'Cancelled uses the raw status',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-cancelled-uses-the-raw-status',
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
        expect: {
            contract: {
                resolutionDescription: 'Cancelled',
                resolutionCode: 'Cancelled',
            },
        },
    },
    {
        id: 'TC-4.8',
        title: 'Other status uses the raw status',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5201-AC04-full-other-status-uses-the-raw-status',
        tmis: {
            search: {
                firstPass: found(agreement({ status: 'Pending Review' })),
            },
        },
        expect: {
            contract: {
                resolutionDescription: 'Pending Review',
                resolutionCode: 'Pending Review',
            },
        },
    },
    // AC05 correlation id
    {
        id: 'TC-5.1',
        title: 'Correlation ID reaches UAP and returns',
        purpose: 'regression',
        ac: 'AC05',
        legacy: 'XR-5201-AC05-full-correlation-id-reaches-uap-and-returns',
        tmis: {},
        expect: { headers: { 'x-upstream-trace-id': CORRELATION } },
    },
]
