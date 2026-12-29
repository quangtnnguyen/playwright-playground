import {
    agreement,
    cancelRejected,
    errorList,
    found,
    quoteFailed,
    reply,
    type TmisReply,
} from '@simulator/tmis/replies'
import {
    DROP,
    type CancellationCase,
    type ExpectedOutcome,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5512'] as const

export const sections = {
    1: 'Code before the text, by reason',
    2: 'Text alone without a code',
    3: 'The first error with a text, with its own code',
    4: 'The code as TMIS sent it',
    5: 'Texts that get no code',
    6: 'Message cut to 254 characters',
} as const

const MESSAGE_LIMIT = 254

/** A TMIS error reply with these entries written exactly as given (a key may be missing). */
function failure(status: number, ...errors: object[]): TmisReply {
    return reply(
        status === 200 ? { success: false, errors } : { errors },
        status
    )
}

const searchStopped = {
    cancelCallStatus: 'not_sent',
    calls: { search: 1, quote: 0, cancel: 0 },
} as const
const quoteStopped = {
    cancelCallStatus: 'not_sent',
    calls: { search: 1, quote: 1, cancel: 0 },
} as const

const searchError: ExpectedOutcome = {
    ...searchStopped,
    outcome: 'error',
    reasonCode: 'PROVIDER_SEARCH_ERROR',
}
const searchTemporary: ExpectedOutcome = {
    ...searchStopped,
    outcome: 'retry_later',
    reasonCode: 'PROVIDER_TEMPORARY_ERROR',
}
const quoteError: ExpectedOutcome = {
    ...quoteStopped,
    outcome: 'error',
    reasonCode: 'PROVIDER_QUOTE_ERROR',
}
const quoteLater: ExpectedOutcome = {
    ...quoteStopped,
    outcome: 'retry_later',
    reasonCode: 'PROVIDER_QUOTE_RETRY_24_HOURS',
}
const rejected: ExpectedOutcome = {
    outcome: 'cancel_failed',
    reasonCode: 'CANCEL_CASE_REJECTED',
    cancelCallStatus: 'sent_failed',
    calls: { search: 1, quote: 1, cancel: 1 },
}
const unknown: ExpectedOutcome = {
    outcome: 'error',
    reasonCode: 'CANCEL_RESULT_UNKNOWN',
    cancelCallStatus: 'unknown',
    calls: { search: 1, quote: 1, cancel: 1 },
}

/** A text that makes `VPP0099: <text>` exactly `length` characters. The last one is `Z`. */
function textFor(length: number): string {
    return `${'x'.repeat(length - 'VPP0099: '.length - 1)}Z`
}

export const rows: readonly CancellationCase[] = [
    // Reasons that the XR-5198 to XR-5200 suites do not check with an exact coded message
    {
        id: 'TC-1.1',
        title: 'Rejected cancel over HTTP 400 has the code and text',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        tmis: {
            cancel: failure(400, {
                code: 'VPP0099',
                message: 'Synthetic rejection',
            }),
        },
        expect: { ...rejected, message: 'VPP0099: Synthetic rejection' },
    },
    {
        id: 'TC-1.2',
        title: 'Rejected product has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            cancel: cancelRejected(errorList('VPP0040', 'Synthetic rejection')),
        },
        expect: { ...rejected, message: 'VPP0040: Synthetic rejection' },
    },
    {
        id: 'TC-1.3',
        title: 'Unknown cancel result has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            cancel: failure(503, {
                code: 'VPP0099',
                message: 'Synthetic service unavailable',
            }),
        },
        expect: {
            ...unknown,
            message: 'VPP0099: Synthetic service unavailable',
        },
    },
    {
        id: 'TC-1.4',
        title: 'Search timeout has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: failure(408, {
                    code: 'VPP0099',
                    message: 'Synthetic request timeout',
                }),
            },
        },
        expect: {
            ...searchStopped,
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            message: 'VPP0099: Synthetic request timeout',
        },
    },
    {
        id: 'TC-1.5',
        title: 'Search rate limit has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: failure(429, {
                    code: 'VPP0099',
                    message: 'Synthetic rate limit',
                }),
            },
        },
        expect: {
            ...searchStopped,
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            message: 'VPP0099: Synthetic rate limit',
        },
    },
    {
        id: 'TC-1.6',
        title: 'Quote temporary error has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            quote: failure(503, {
                code: 'VPP0099',
                message: 'Synthetic service unavailable',
            }),
        },
        expect: {
            ...quoteStopped,
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: 'VPP0099: Synthetic service unavailable',
        },
    },
    {
        id: 'TC-1.7',
        title: 'T001 HTTP 500 with an error has the code and text',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            quote: failure(500, {
                code: 'VPP0099',
                message: 'Synthetic host failure',
            }),
        },
        expect: { ...quoteLater, message: 'VPP0099: Synthetic host failure' },
    },
    // No code: the text is returned as it was before
    {
        id: 'TC-2.1',
        title: 'Search error without a code is the text alone',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: {
            search: { firstPass: failure(200, { message: 'Text only' }) },
        },
        expect: { ...searchError, message: 'Text only' },
    },
    {
        id: 'TC-2.2',
        title: 'Quote error without a code is the text alone',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: failure(200, { message: 'Text only' }) },
        expect: { ...quoteError, message: 'Text only' },
    },
    {
        id: 'TC-2.3',
        title: 'Quote error with an empty code is the text alone',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: failure(200, { code: '', message: 'Text only' }) },
        expect: { ...quoteError, message: 'Text only' },
    },
    {
        id: 'TC-2.4',
        title: 'Rejected cancel with a null code is the text alone',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { cancel: failure(400, { code: null, message: 'Text only' }) },
        expect: { ...rejected, message: 'Text only' },
    },
    // The code and the text come from the same entry
    {
        id: 'TC-3.1',
        title: 'Quote skips an entry without a text and its code',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            quote: failure(
                200,
                { code: 'VPP0001' },
                { code: 'VPP0002', message: 'Second entry' }
            ),
        },
        expect: { ...quoteError, message: 'VPP0002: Second entry' },
    },
    {
        id: 'TC-3.2',
        title: 'Search skips an entry without a text and its code',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            search: {
                firstPass: failure(
                    200,
                    { code: 'VPP0001' },
                    { code: 'VPP0002', message: 'Second entry' }
                ),
            },
        },
        expect: { ...searchError, message: 'VPP0002: Second entry' },
    },
    {
        id: 'TC-3.3',
        title: 'Rejected cancel does not borrow the code of another entry',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            cancel: failure(
                400,
                { code: 'VPP0001', message: '' },
                { message: 'Second entry' },
                { code: 'VPP0003', message: 'Third entry' }
            ),
        },
        expect: { ...rejected, message: 'Second entry' },
    },
    {
        id: 'TC-3.4',
        title: 'Only the first of two errors with a text is returned',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            quote: failure(
                200,
                { code: 'VPP0001', message: 'First entry' },
                { code: 'VPP0002', message: 'Second entry' }
            ),
        },
        expect: { ...quoteError, message: 'VPP0001: First entry' },
    },
    // Not reduced to digits, no ER offset, and no duplicate removed
    {
        id: 'TC-4.1',
        title: 'A JSON number code is returned as its digits',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            cancel: failure(400, { code: 400, message: 'Synthetic rejection' }),
        },
        expect: { ...rejected, message: '400: Synthetic rejection' },
    },
    {
        id: 'TC-4.2',
        title: 'A text that starts with its own code still gets the code',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            cancel: failure(400, {
                code: 'VPP0099',
                message: 'VPP0099: Synthetic rejection',
            }),
        },
        expect: {
            ...rejected,
            message: 'VPP0099: VPP0099: Synthetic rejection',
        },
    },
    // A reply's own message, the agreement status and the fixed texts
    {
        id: 'TC-5.1',
        title: 'Top-level message of a search reply gets no code',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        tmis: {
            search: {
                firstPass: reply(
                    { code: 'VPP0099', message: 'Reply message', errors: [] },
                    503
                ),
            },
        },
        expect: { ...searchTemporary, message: 'Reply message' },
    },
    {
        id: 'TC-5.2',
        title: 'Rejected cancel uses the top-level message when no error has a text',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        tmis: {
            cancel: reply(
                { message: 'Reply message', errors: [{ code: 'VPP0099' }] },
                400
            ),
        },
        expect: { ...rejected, message: 'Reply message' },
    },
    {
        id: 'TC-5.3',
        title: 'Quote error with only a code is the unknown-error text',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        tmis: { quote: failure(200, { code: 'VPP0099' }) },
        expect: { ...quoteError, message: 'Unknown Error from TMIS' },
    },
    {
        id: 'TC-5.4',
        title: 'T001 HTTP 500 with only a code is the try-again-tomorrow text',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        tmis: { quote: failure(500, { code: 'VPP0099' }) },
        expect: {
            ...quoteLater,
            message: 'Cannot quote at this time, please try again tomorrow.',
        },
    },
    {
        id: 'TC-5.5',
        title: 'Status not active keeps the agreement status as its message',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(agreement({ status: 'Pending Review' })),
            },
        },
        expect: {
            ...quoteStopped,
            outcome: 'not_cancelled',
            reasonCode: 'STATUS_NOT_ACTIVE',
            message: 'Pending Review',
        },
    },
    {
        id: 'TC-5.6',
        title: 'Missing payee data keeps its fixed text',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        request: { cancelReason: 'Payoff', customer: { addressLine1: DROP } },
        tmis: {},
        expect: {
            ...quoteStopped,
            outcome: 'error',
            reasonCode: 'MISSING_PAYEE_DATA',
            message:
                'The selected payee is missing a required name or address part',
        },
    },
    {
        id: 'TC-5.7',
        title: "UAP's own search error gets no code",
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        hook: 'uap-error-search',
        tmis: {},
        expect: {
            ...searchTemporary,
            message: 'The upstream server returned an invalid response',
            calls: { search: 0, quote: 0, cancel: 0 },
        },
    },
    // The limit counts the code and applies to every message
    {
        id: 'TC-6.1',
        title: 'A message of 254 characters is returned whole',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: { quote: quoteFailed('VPP0099', textFor(MESSAGE_LIMIT)) },
        expect: {
            ...quoteError,
            message: `VPP0099: ${textFor(MESSAGE_LIMIT)}`,
        },
    },
    {
        id: 'TC-6.2',
        title: 'A message of 255 characters loses its last one',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: { quote: quoteFailed('VPP0099', textFor(MESSAGE_LIMIT + 1)) },
        expect: {
            ...quoteError,
            message: `VPP0099: ${textFor(MESSAGE_LIMIT + 1)}`.slice(
                0,
                MESSAGE_LIMIT
            ),
        },
    },
    {
        id: 'TC-6.3',
        title: 'A long rejected cancel text is cut with its code in front',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: {
            cancel: failure(400, { code: 'VPP0099', message: textFor(1000) }),
        },
        expect: {
            ...rejected,
            message: `VPP0099: ${textFor(1000)}`.slice(0, MESSAGE_LIMIT),
        },
    },
    {
        id: 'TC-6.4',
        title: 'A long top-level message is cut too',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: {
            search: {
                firstPass: reply({ message: 'y'.repeat(300), errors: [] }, 503),
            },
        },
        expect: { ...searchTemporary, message: 'y'.repeat(MESSAGE_LIMIT) },
    },
]
