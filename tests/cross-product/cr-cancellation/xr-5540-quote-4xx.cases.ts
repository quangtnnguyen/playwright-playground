import { errorList, reply, type TmisReply } from '@simulator/tmis/replies'
import {
    MAZDA_PROVIDER,
    type CancellationCase,
    type ExpectedOutcome,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5540'] as const

export const sections = {
    1: "TMIS's error in a 4xx quote answer",
    2: 'A 4xx quote answer without an error',
    3: '401, 408 and 429 keep their own reasons',
    4: 'The not-inforce rule in a 4xx quote answer',
    6: 'The search is unchanged',
    7: 'The cancel is unchanged',
} as const

/** A quote failure: quoted once, never cancelled. */
function quoteFailure(expect: ExpectedOutcome): ExpectedOutcome {
    return {
        cancelCallStatus: 'not_sent',
        quote: null,
        calls: { search: 1, quote: 1, cancel: 0 },
        ...expect,
    }
}

function quoteError(message: string): ExpectedOutcome {
    return quoteFailure({
        outcome: 'error',
        reasonCode: 'PROVIDER_QUOTE_ERROR',
        message,
    })
}

function clientError(status: number): ExpectedOutcome {
    return quoteFailure({
        outcome: 'error',
        reasonCode: 'PROVIDER_CLIENT_ERROR',
        message: `Token Authentication Failure (HTTP ${status})`,
    })
}

/** An HTTP error answer with one coded TMIS error. */
function coded(status: number): TmisReply {
    return reply({ errors: errorList('VPP0099', 'Sample error text') }, status)
}

/** Two TMIS errors: only the first may reach `message`. */
const twoErrors = [
    ...errorList('VPP0001', 'First entry'),
    ...errorList('VPP0002', 'Second entry'),
]

export const rows: readonly CancellationCase[] = [
    // TMIS's reason replaces "Token Authentication Failure (HTTP <status>)"
    {
        id: 'TC-1.1',
        title: 'HTTP 400 with a TMIS error is a quote error',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: coded(400) },
        expect: quoteError('VPP0099: Sample error text'),
    },
    {
        id: 'TC-1.2',
        title: 'HTTP 403 with a TMIS error is a quote error',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: coded(403) },
        expect: quoteError('VPP0099: Sample error text'),
    },
    {
        id: 'TC-1.3',
        title: 'HTTP 422 with a TMIS error is a quote error',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: coded(422) },
        expect: quoteError('VPP0099: Sample error text'),
    },
    {
        id: 'TC-1.4',
        title: "HTTP 400 error without a text uses the reply's message",
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            quote: reply(
                { message: 'Reply message', errors: [{ code: 'VPP0099' }] },
                400
            ),
        },
        expect: quoteError('Reply message'),
    },
    {
        id: 'TC-1.5',
        title: 'HTTP 400 error without any text is the unknown-error text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: reply({ errors: [{ code: 'VPP0099' }] }, 400) },
        expect: quoteError('Unknown Error from TMIS'),
    },
    {
        id: 'TC-1.6',
        title: 'HTTP 400 with two TMIS errors returns only the first',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: reply({ errors: twoErrors }, 400) },
        expect: quoteError('VPP0001: First entry'),
    },
    {
        id: 'TC-1.7',
        title: 'HTTP 400 skips a first error without a text and its code',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            quote: reply(
                {
                    errors: [
                        { code: 'VPP0001' },
                        ...errorList('VPP0002', 'Second entry'),
                    ],
                },
                400
            ),
        },
        expect: quoteError('VPP0002: Second entry'),
    },
    // Only an error entry counts as TMIS's error
    {
        id: 'TC-2.1',
        title: 'HTTP 400 with an empty error list is a client error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: reply({ errors: [] }, 400) },
        expect: clientError(400),
    },
    {
        id: 'TC-2.2',
        title: 'HTTP 404 with an empty body object is a client error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: reply({}, 404) },
        expect: clientError(404),
    },
    {
        id: 'TC-2.3',
        title: 'HTTP 400 with only a top-level message is a client error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: reply({ message: 'Reply message' }, 400) },
        expect: clientError(400),
    },
    // The same TMIS error as TC-1.1, on the statuses with a reason of their own
    {
        id: 'TC-3.1',
        title: 'HTTP 401 with a TMIS error is an authentication failure',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: coded(401) },
        expect: quoteFailure({
            outcome: 'error',
            reasonCode: 'PROVIDER_AUTH_FAILURE',
            message: 'Token Authentication Failure',
        }),
    },
    {
        id: 'TC-3.2',
        title: 'HTTP 408 with a TMIS error is provider timeout',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: coded(408) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            message: 'VPP0099: Sample error text',
        }),
    },
    {
        id: 'TC-3.3',
        title: 'HTTP 429 with a TMIS error is rate limited',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: coded(429) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            message: 'VPP0099: Sample error text',
        }),
    },
    {
        id: 'TC-3.4',
        title: 'HTTP 408 with two TMIS errors returns only the first',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: reply({ errors: twoErrors }, 408) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            message: 'VPP0001: First entry',
        }),
    },
    {
        id: 'TC-3.5',
        title: 'HTTP 429 with two TMIS errors returns only the first',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: { quote: reply({ errors: twoErrors }, 429) },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            message: 'VPP0001: First entry',
        }),
    },
    // Only T002 tries again tomorrow for this text
    {
        id: 'TC-4.1',
        title: 'T002 HTTP 422 not inforce is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: {
            quote: reply(
                { errors: errorList('400', 'contract is not inforce') },
                422
            ),
        },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_QUOTE_RETRY_24_HOURS',
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-4.2',
        title: 'T001 HTTP 400 not inforce is a quote error',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: reply(
                { errors: errorList('400', 'contract is not inforce') },
                400
            ),
        },
        expect: quoteError('400: contract is not inforce'),
    },
    {
        id: 'TC-4.3',
        title: 'T002 HTTP 422 not inforce before another error is retry tomorrow',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: {
            quote: reply(
                {
                    errors: [
                        ...errorList('400', 'contract is not inforce'),
                        ...errorList('VPP0002', 'Second entry'),
                    ],
                },
                422
            ),
        },
        expect: quoteFailure({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_QUOTE_RETRY_24_HOURS',
            message: '400: contract is not inforce',
        }),
    },
    {
        id: 'TC-6.1',
        title: 'Search HTTP 400 with a TMIS error stays a client error',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: { search: { firstPass: coded(400) } },
        expect: {
            outcome: 'error',
            reasonCode: 'PROVIDER_CLIENT_ERROR',
            message: 'Token Authentication Failure (HTTP 400)',
            cancelCallStatus: 'not_sent',
            contract: null,
            quote: null,
            calls: { search: 1, quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-6.2',
        title: 'Search HTTP 400 with two TMIS errors stays a client error',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: { search: { firstPass: reply({ errors: twoErrors }, 400) } },
        expect: {
            outcome: 'error',
            reasonCode: 'PROVIDER_CLIENT_ERROR',
            message: 'Token Authentication Failure (HTTP 400)',
            cancelCallStatus: 'not_sent',
            contract: null,
            quote: null,
            calls: { search: 1, quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-6.3',
        title: 'Search HTTP 200 with two TMIS errors returns only the first',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: {
            search: { firstPass: reply({ success: false, errors: twoErrors }) },
        },
        expect: {
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'VPP0001: First entry',
            cancelCallStatus: 'not_sent',
            contract: null,
            quote: null,
            calls: { search: 1, quote: 0, cancel: 0 },
        },
    },
    {
        id: 'TC-7.1',
        title: 'Cancel HTTP 400 with two TMIS errors returns only the first',
        purpose: 'regression',
        ac: 'AC07',
        legacy: [],
        tmis: { cancel: reply({ errors: twoErrors }, 400) },
        expect: {
            outcome: 'cancel_failed',
            reasonCode: 'CANCEL_CASE_REJECTED',
            message: 'VPP0001: First entry',
            cancelCallStatus: 'sent_failed',
            calls: { search: 1, quote: 1, cancel: 1 },
        },
    },
]
