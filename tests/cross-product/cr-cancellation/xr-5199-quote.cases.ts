import {
    ECHO_AGREEMENT_NUMBER,
    ECHO_CANCEL_DATE,
    agreement,
    cancellation,
    dropped,
    errorList,
    exact,
    found,
    httpError,
    jsonNull,
    quote,
    quoteFailed,
    raw,
    refund,
    reply,
    slow,
    zeroRefund,
} from '@simulator/tmis/replies'
import {
    CASE_VIN,
    MAZDA_PROVIDER,
    TODAY,
    type CancellationCase,
    type ExpectedOutcome,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5199'] as const

export const sections = {
    1: 'Rules before and after the quote',
    3: 'Amounts',
    4: 'Quote failures by tenant',
    5: 'A quote with values and an error',
    6: 'No retry',
    8: "UAP's own error",
    9: 'What reaches TMIS',
    10: 'Zero refund reason',
} as const

/** A quote failure: quoted once, never cancelled. */
function quoteFailure(expect: ExpectedOutcome): ExpectedOutcome {
    return {
        cancelCallStatus: 'not_sent',
        calls: { quote: 1, cancel: 0 },
        ...expect,
    }
}

/** An answer UAP made itself: its own text is in the message. */
function uapError(text: string): ExpectedOutcome {
    return quoteFailure({
        outcome: 'error',
        reasonCode: 'UAP_ERROR',
        messageIncludes: [text],
    })
}

const CODED_MESSAGE =
    "XR-5512: TMIS's error code comes before its text; legacy expected the message without it"

const HOST_RESPONSE_CODE = `${CODED_MESSAGE}; XR-5199: that code is VPP0018, legacy sent 18`

const retryTomorrow = {
    outcome: 'retry_later',
    reasonCode: 'PROVIDER_QUOTE_RETRY_24_HOURS',
    message: 'Cannot quote at this time, please try again tomorrow.',
} as const
const notActiveQuoted = {
    outcome: 'not_cancelled',
    reasonCode: 'STATUS_NOT_ACTIVE',
    calls: { quote: 1, cancel: 0 },
} as const

/** `success: true` with an errors entry and no quote values. */
function errorWithoutValues(code: string, message: string) {
    return quote(
        {
            totalCustomerRefund: undefined,
            customerRefundAmount: undefined,
            cancelFee: undefined,
            adminPortionAmount: undefined,
            dealerProfitRefundAmount: undefined,
        },
        errorList(code, message)
    )
}

const invalidPercent = {
    outcome: 'error',
    reasonCode: 'PROVIDER_QUOTE_ERROR',
    message: "The provider's refund percentage is outside 0 to 100",
    cancelCallStatus: 'not_sent',
    calls: { quote: 1, cancel: 0 },
} as const

const cancelledWithoutPercent = {
    outcome: 'cancelled',
    reasonCode: 'CANCEL_CASE_CREATED',
    calls: { quote: 1, cancel: 1 },
    quote: { refundDue: '250.00', cancelPercent: null },
} as const

export const rows: readonly CancellationCase[] = [
    // AC01 rules before and after the quote
    {
        id: 'TC-1.1',
        title: 'Expired before the cancel date is not quoted',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-expired-before-the-cancel-date-is-not-quoted',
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
            outcome: 'not_cancelled',
            reasonCode: 'EXPIRED_BEFORE_CANCEL_DATE',
            quote: null,
            calls: { quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-1.2',
        title: 'Expired on the cancel date is not quoted',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-expired-on-the-cancel-date-is-not-quoted',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2026-10-01',
                    })
                ),
            },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'EXPIRED_BEFORE_CANCEL_DATE',
            quote: null,
            calls: { quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-1.3',
        title: 'Expired without an expiry date is quoted',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-expired-without-expiry-date-is-quoted',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ status: 'Expired', expirationDate: undefined })
                ),
            },
        },
        expect: notActiveQuoted,
    },
    {
        id: 'TC-1.4',
        title: 'Expired after the cancel date is quoted, not cancelled',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-expired-after-the-cancel-date-is-quoted-not-cancelled',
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
        expect: { ...notActiveQuoted, quote: { refundDue: '250.00' } },
    },
    {
        id: 'TC-1.5',
        title: 'Already cancelled takes the refund from the search',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-already-cancelled-takes-refund-from-the-search',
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
            outcome: 'not_cancelled',
            reasonCode: 'ALREADY_CANCELLED',
            calls: { quote: 0, cancel: 0 },
            quote: { refundDue: '125.50', cancelFee: '25.00' },
            contract: { providerCancelDate: '2026-09-01' },
        },
    },
    {
        id: 'TC-1.6',
        title: 'Already cancelled without details leaves them null',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-already-cancelled-without-details-leaves-them-null',
        tmis: {
            search: { firstPass: found(agreement({ status: 'Cancelled' })) },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'ALREADY_CANCELLED',
            cancelCallStatus: 'not_sent',
            message: null,
            calls: { quote: 0, cancel: 0 },
            quote: null,
            contract: {
                providerCancelDate: null,
                resolutionCode: 'Cancelled',
                resolutionDescription:
                    "Contract cancelled in provider's system. TMIS gave no refund or fee.",
            },
        },
        rewritten:
            'XR-5550: a cancelled agreement with no refund and no fee says so in its description',
    },
    {
        id: 'TC-1.7',
        title: 'Rejected status is not active',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-rejected-status-is-not-active',
        tmis: {
            search: { firstPass: found(agreement({ status: 'Rejected' })) },
        },
        expect: notActiveQuoted,
    },
    {
        id: 'TC-1.8',
        title: 'Unrecognised status is not active',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-unrecognised-status-is-not-active',
        tmis: {
            search: {
                firstPass: found(agreement({ status: 'Pending Review' })),
            },
        },
        expect: notActiveQuoted,
    },
    {
        id: 'TC-1.9',
        title: 'Not active with a refund under one dollar is status not active',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-not-active-with-refund-under-one-dollar-is-status-not-active',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2027-01-01',
                    })
                ),
            },
            quote: refund(exact('0.50')),
        },
        expect: { ...notActiveQuoted, quote: { refundDue: '0.50' } },
    },
    {
        id: 'TC-1.10',
        title: 'Refund 0.99 is below the minimum',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-refund-0-99-is-below-minimum',
        tmis: { quote: refund(exact('0.99')) },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'REFUND_BELOW_MINIMUM',
            quote: { refundDue: '0.99' },
            calls: { quote: 1, cancel: 0 },
        },
    },
    {
        id: 'TC-1.11',
        title: 'Refund 1.00 reaches the cancel',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-refund-1-00-reaches-the-cancel',
        tmis: { quote: refund(exact('1.00')) },
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            quote: { refundDue: '1.00' },
            calls: { quote: 1, cancel: 1 },
        },
    },
    {
        id: 'TC-1.12',
        title: 'Refund 1.99 reaches the cancel',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5199-AC01-quote-refund-1-99-reaches-the-cancel',
        tmis: { quote: refund(exact('1.99')) },
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            quote: { refundDue: '1.99' },
            calls: { quote: 1, cancel: 1 },
        },
    },
    {
        id: 'TC-1.13',
        title: 'Status in capitals is not active',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { search: { firstPass: found(agreement({ status: 'ACTIVE' })) } },
        expect: {
            ...notActiveQuoted,
            message: 'ACTIVE',
            contract: { status: 'ACTIVE' },
        },
    },
    {
        id: 'TC-1.14',
        title: 'Already cancelled falls back to the customer refund amount',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Cancelled',
                        cancellationDetails: cancellation({
                            customerQuotedRefundAmount: undefined,
                            customerRefundAmount: 700,
                        }),
                    })
                ),
            },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'ALREADY_CANCELLED',
            calls: { quote: 0, cancel: 0 },
            quote: { refundDue: '700.00' },
        },
    },
    {
        id: 'TC-1.15',
        title: 'Voided status is not active',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { search: { firstPass: found(agreement({ status: 'Voided' })) } },
        expect: {
            ...notActiveQuoted,
            contract: { status: 'Voided', mappedStatus: 'Voided' },
        },
    },
    // AC03 amounts
    {
        id: 'TC-3.1',
        title: 'StoneEagle refund is the customer refund amount',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5199-AC03-quote-stoneeagle-refund-is-customer-refund-amount',
        tmis: {
            quote: quote({
                source: 'StoneEagle',
                customerRefundAmount: 200,
                totalCustomerRefund: 250,
            }),
        },
        expect: { quote: { refundDue: '200.00' } },
    },
    {
        id: 'TC-3.2',
        title: 'StoneEagle without a customer refund falls back',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5199-AC03-quote-stoneeagle-without-customer-refund-falls-back',
        tmis: {
            quote: quote({
                source: 'StoneEagle',
                customerRefundAmount: undefined,
                totalCustomerRefund: 250,
            }),
        },
        expect: { quote: { refundDue: '250.00' } },
    },
    {
        id: 'TC-3.3',
        title: 'Other source refund is the total customer refund',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5199-AC03-quote-other-source-refund-is-total-customer-refund',
        tmis: {
            quote: quote({
                source: 'Core',
                customerRefundAmount: 200,
                totalCustomerRefund: 250,
            }),
        },
        expect: { quote: { refundDue: '250.00' } },
    },
    {
        id: 'TC-3.4',
        title: 'Returns fee, percent, and obligations',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5199-AC03-quote-returns-fee-percent-and-obligations',
        tmis: {},
        expect: {
            quote: {
                refundDue: '250.00',
                cancelFee: '25.00',
                cancelPercent: '25.0',
                providerObligation: '50.00',
                dealerObligation: '100.00',
            },
        },
    },
    {
        id: 'TC-3.5',
        title: 'Missing refund percentage is null and still cancels',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: quote({ refundPercentage: undefined }) },
        expect: cancelledWithoutPercent,
    },
    {
        id: 'TC-3.6',
        title: 'Null refund percentage is null and still cancels',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            quote: reply({
                success: true,
                agreementCancelQuoteResponses: [
                    {
                        agreementNumber: ECHO_AGREEMENT_NUMBER,
                        agreementStatus: 'Active',
                        cancelDate: ECHO_CANCEL_DATE,
                        source: 'Core',
                        totalCustomerRefund: 250,
                        customerRefundAmount: 250,
                        cancelFee: 25,
                        refundPercentage: null,
                        adminPortionAmount: 50,
                        dealerProfitRefundAmount: 100,
                        zeroRefundReason: null,
                    },
                ],
                errors: [],
            }),
        },
        expect: cancelledWithoutPercent,
    },
    {
        id: 'TC-3.7',
        title: 'Refund percentage above 100 stops before the cancel',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: quote({ refundPercentage: 150 }) },
        expect: invalidPercent,
    },
    {
        id: 'TC-3.8',
        title: 'Negative refund percentage stops before the cancel',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: quote({ refundPercentage: -5 }) },
        expect: invalidPercent,
    },
    // AC04 quote failures, by tenant (T002 rows send the Mazda provider)
    {
        id: 'TC-4.1',
        title: 'T001 HTTP 500 is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t001-http-500-is-retry-tomorrow',
        tmis: { quote: httpError(500) },
        expect: quoteFailure(retryTomorrow),
    },
    {
        id: 'TC-4.2',
        title: 'T001 error VPP0018 Host Response is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t001-error-18-host-response-is-retry-tomorrow',
        rewritten: HOST_RESPONSE_CODE,
        tmis: { quote: quoteFailed('VPP0018', 'Host Response') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: 'VPP0018: Host Response',
        }),
    },
    {
        id: 'TC-4.3',
        title: 'T002 error 400 not inforce is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t002-error-400-not-inforce-is-retry-tomorrow',
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        rewritten: CODED_MESSAGE,
        tmis: { quote: quoteFailed('400', 'contract is not inforce') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-4.4',
        title: 'T001 error 400 is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t001-error-400-is-a-quote-error',
        rewritten: CODED_MESSAGE,
        tmis: { quote: quoteFailed('400', 'Synthetic quote error') },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: '400: Synthetic quote error',
        }),
    },
    {
        id: 'TC-4.5',
        title: 'T002 error VPP0018 is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t002-error-18-is-a-quote-error',
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        rewritten: HOST_RESPONSE_CODE,
        tmis: { quote: quoteFailed('VPP0018', 'Host Response') },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0018: Host Response',
        }),
    },
    {
        id: 'TC-4.6',
        title: 'success false is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-success-false-is-a-quote-error',
        rewritten: CODED_MESSAGE,
        tmis: {
            quote: quoteFailed(
                'VPP0030',
                'Odometer reading is less than the sale odometer'
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0030: Odometer reading is less than the sale odometer',
        }),
    },
    {
        id: 'TC-4.7',
        title: 'T002 HTTP 500 is a temporary error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t002-http-500-is-temporary-error',
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: { quote: httpError(500) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: 'Cannot quote at this time, please try again later.',
        }),
    },
    {
        id: 'TC-4.8',
        title: 'HTTP 503 is a temporary error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-http-503-is-temporary-error',
        tmis: { quote: httpError(503, 'Synthetic service unavailable') },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            messageIncludes: ['Synthetic service unavailable'],
        }),
    },
    {
        id: 'TC-4.9',
        title: 'HTTP 408 is provider timeout',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-http-408-is-provider-timeout',
        tmis: { quote: httpError(408) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            message: 'Cannot quote at this time, please try again later.',
        }),
    },
    {
        id: 'TC-4.10',
        title: 'HTTP 429 is rate limited',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-http-429-is-rate-limited',
        rewritten: CODED_MESSAGE,
        tmis: { quote: httpError(429, 'Synthetic rate limit') },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            message: '429: Synthetic rate limit',
        }),
    },
    {
        id: 'TC-4.11',
        title: 'HTTP 401 is an authentication failure without a resend',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-http-401-is-auth-failure-without-resend',
        tmis: { quote: httpError(401, 'Token Authentication Failure') },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_AUTH_FAILURE',
            message: 'Token Authentication Failure',
        }),
    },
    {
        id: 'TC-4.12',
        title: 'HTTP 404 with a TMIS error is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-other-4xx-is-client-error',
        rewritten:
            "XR-5540: a 4xx quote answer returns TMIS's error; legacy expected PROVIDER_CLIENT_ERROR",
        tmis: { quote: httpError(404, 'Synthetic not found') },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: '404: Synthetic not found',
        }),
    },
    {
        id: 'TC-4.13',
        title: 'Token failure is retry later',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-token-failure-is-retry-later',
        hook: 'token-fault-quote',
        tmis: {},
        expect: {
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TOKEN_FAILURE',
            cancelCallStatus: 'not_sent',
            calls: { quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-4.14',
        title: 'T002 HTTP 400 not inforce is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t002-http-400-not-inforce-is-retry-tomorrow',
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        rewritten: CODED_MESSAGE,
        tmis: { quote: httpError(400, 'contract is not inforce') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-4.15',
        title: 'Errors and no values is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-errors-and-no-values-is-a-quote-error',
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        rewritten: CODED_MESSAGE,
        tmis: {
            quote: errorWithoutValues(
                'VPP0018',
                'Resource access exception has occured.'
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0018: Resource access exception has occured.',
        }),
    },
    {
        id: 'TC-4.16',
        title: 'T001 error VPP0018 with other text is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-t001-error-18-other-text-is-a-quote-error',
        rewritten: HOST_RESPONSE_CODE,
        tmis: {
            quote: quoteFailed(
                'VPP0018',
                'Resource access exception has occured.'
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0018: Resource access exception has occured.',
        }),
    },
    {
        id: 'TC-4.17',
        title: 'Dropped connection is a temporary error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5199-AC04-quote-dropped-connection-is-temporary-error',
        tmis: { quote: dropped() },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: '502: The upstream server returned an invalid response',
        }),
    },
    {
        id: 'TC-4.18',
        title: 'HTTP 400 with a TMIS reason is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: raw(
                JSON.stringify({
                    errors: [
                        { message: 'Cancel date is before purchase date' },
                    ],
                }),
                400
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'Cancel date is before purchase date',
        }),
    },
    {
        id: 'TC-4.19',
        title: 'T001 error 400 not inforce is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: { quote: quoteFailed('400', 'contract is not inforce') },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-4.20',
        title: 'T001 HTTP 400 error VPP0018 Host Response is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: reply(
                { errors: errorList('VPP0018', 'Host Response') },
                400
            ),
        },
        expect: quoteFailure({
            ...retryTomorrow,
            message: 'VPP0018: Host Response',
        }),
    },
    {
        id: 'TC-4.21',
        title: 'T002 HTTP 503 is a temporary error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: { quote: httpError(503, 'Synthetic service unavailable') },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: '503: Synthetic service unavailable',
        }),
    },
    {
        id: 'TC-4.22',
        title: 'No answer within the quote timeout is provider timeout',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        requires: ['P9'],
        // Contracts Routing gives up at 12 s.
        tmis: { quote: slow(14_000, quote()) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
        }),
    },
    {
        id: 'TC-4.23',
        title: 'HTTP 400 with a coded TMIS error is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: reply(
                { errors: errorList('VPP0030', 'Synthetic odometer') },
                400
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0030: Synthetic odometer',
        }),
    },
    {
        id: 'TC-4.24',
        title: 'HTTP 400 with success false and a coded error is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: reply(
                {
                    success: false,
                    errors: errorList('VPP0030', 'Synthetic odometer'),
                },
                400
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0030: Synthetic odometer',
        }),
    },
    {
        id: 'TC-4.25',
        title: 'T002 HTTP 400 with a coded TMIS error is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: {
            quote: reply(
                { errors: errorList('VPP0030', 'Synthetic odometer') },
                400
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0030: Synthetic odometer',
        }),
    },
    {
        id: 'TC-4.26',
        title: 'T001 error VPP0018 without quote values is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: { quote: errorWithoutValues('VPP0018', 'Host Response') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: 'VPP0018: Host Response',
        }),
    },
    {
        id: 'TC-4.27',
        title: 'T002 error 400 without quote values is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: { quote: errorWithoutValues('400', 'contract is not inforce') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-4.28',
        title: 'T001 errors and no values is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: errorWithoutValues(
                'VPP0018',
                'Resource access exception has occured.'
            ),
        },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0018: Resource access exception has occured.',
        }),
    },
    {
        id: 'TC-4.30',
        title: 'T001 error VPP0018 with a number before Host Response is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: { quote: quoteFailed('VPP0018', '12345678 Host Response') },
        expect: quoteFailure({
            ...retryTomorrow,
            message: 'VPP0018: 12345678 Host Response',
        }),
    },
    // AC05 a quote with values stays a quote when it also has an errors entry
    {
        id: 'TC-5.1',
        title: 'Quote with values and an error reaches the cancel',
        purpose: 'regression',
        ac: 'AC05',
        legacy: 'XR-5199-AC05-quote-with-values-and-an-error-reaches-the-cancel',
        tmis: { quote: quote({}, errorList('18', 'Synthetic quote warning')) },
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            quote: { refundDue: '250.00' },
            calls: { quote: 1, cancel: 1 },
        },
    },
    // AC06 no retry
    {
        id: 'TC-6.1',
        title: 'Retry later is returned without retrying',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5199-AC06-quote-retry-later-is-returned-without-retrying',
        tmis: { quote: httpError(500) },
        expect: quoteFailure({ outcome: 'retry_later', maxMs: 3000 }),
    },
    // AC08 UAP makes the error itself
    {
        id: 'TC-8.1',
        title: 'UAP-made error is UAP_ERROR',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5199-AC08-quote-uap-made-error-is-uap-error',
        tmis: { quote: raw('<html>not json</html>') },
        expect: {
            ...uapError('Error while evaluating JQ expression'),
            contract: { resolutionDescription: 'Active' },
            quote: null,
        },
    },
    {
        id: 'TC-8.2',
        title: "Quote that fails UAP's response check is UAP_ERROR",
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        tmis: { quote: jsonNull() },
        expect: uapError('Value should have at most 0 properties'),
    },
    {
        id: 'TC-8.3',
        title: 'UAP gateway error on the quote is UAP_ERROR',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        // Contracts Routing accepts any whole number; UAP cannot process this one.
        request: { cancelOdometer: '9'.repeat(40) },
        tmis: {},
        expect: {
            ...uapError('The upstream server returned an invalid response'),
            calls: { quote: 0, cancel: 0 },
        },
    },
    // AC09 what reaches TMIS
    {
        id: 'TC-9.1',
        title: 'Quote request reaches TMIS as the standard quote',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5199-AC09-quote-request-reaches-tmis-as-the-standard-quote',
        tmis: {},
        expect: {
            calls: { quote: 1 },
            exactBodies: true,
            quoteBody: {
                agreementCancelQuoteRequests: [
                    {
                        agreementNumber: 'PWT00001',
                        odometer: 40000,
                        receivedDate: TODAY,
                        cancelDate: '2026-10-01',
                        productType: 'VSA',
                        calculationCode: '',
                        reasonCode: '',
                        reasonCodeDesc: '',
                    },
                ],
                vin: CASE_VIN,
                dealerNumber: 'PWT-DEALER',
                userId: '',
                caseNum: '',
                sourceSystemCreatedBy: 'FIS',
                userType: 'Lienholder',
            },
        },
        rewritten:
            'agreement PWT00001 and dealer PWT-DEALER replace V00000001 and D0001',
    },
    {
        id: 'TC-9.2',
        title: 'Null odometer is sent as null',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5199-AC09-quote-null-odometer-is-sent-as-null',
        request: { cancelOdometer: null },
        tmis: {},
        expect: {
            calls: { quote: 1 },
            quoteBody: { agreementCancelQuoteRequests: [{ odometer: null }] },
        },
    },
    // AC10 zero refund reason
    {
        id: 'TC-10.1',
        title: 'Zero refund reason is kept unchanged',
        purpose: 'regression',
        ac: 'AC10',
        legacy: 'XR-5199-AC10-quote-zero-refund-reason-is-kept-unchanged',
        tmis: { quote: zeroRefund() },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'REFUND_BELOW_MINIMUM',
            calls: { quote: 1, cancel: 0 },
            quote: { refundDue: '0.00' },
            contract: {
                resolutionDescription: 'Synthetic zero refund reason',
                resolutionCode: 'active',
            },
        },
    },
    {
        id: 'TC-10.2',
        title: 'Zero refund without a reason uses the raw status',
        purpose: 'regression',
        ac: 'AC10',
        legacy: [],
        tmis: { quote: refund(0) },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'REFUND_BELOW_MINIMUM',
            calls: { quote: 1, cancel: 0 },
            quote: { refundDue: '0.00' },
            contract: {
                resolutionDescription: 'Active',
                resolutionCode: 'Active',
            },
        },
    },
    {
        id: 'TC-10.3',
        title: 'Expired with a zero refund without a reason names the expiry date',
        purpose: 'regression',
        ac: 'AC10',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Expired',
                        expirationDate: '2027-01-01',
                    })
                ),
            },
            quote: refund(0),
        },
        expect: {
            ...notActiveQuoted,
            quote: { refundDue: '0.00' },
            contract: {
                resolutionDescription:
                    "Contract expired in provider's system on 2027-01-01.",
                resolutionCode: 'Expired',
            },
        },
    },
]
