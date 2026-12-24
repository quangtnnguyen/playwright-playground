import type { ExpectedOutcome } from './case-table'

export interface KnownGap {
    description: string
    /**
     * What the stack returns today, laid over the row's `expect`. Everything it does not name
     * must still hold, so only this wrong result counts as the gap.
     */
    actual: ExpectedOutcome
}

/**
 * Behaviour the current stack is known not to meet. A row with `knownGap` keeps the correct
 * expectation; it is reported as a known gap only while the response is exactly `actual`, and
 * fails when the gap is fixed or when the case breaks in another way.
 * The gaps carried over from the legacy suite (uap-header-fix, uap-error-reserved,
 * resolution-text) no longer reproduce on the current stack and were removed.
 */
export const knownGaps = {
    'quote-http-400-reason': {
        description:
            'a quote HTTP 400 with a TMIS error that has no row of its own returns PROVIDER_CLIENT_ERROR and "Token Authentication Failure (HTTP 400)" instead of PROVIDER_QUOTE_ERROR and TMIS\'s reason',
        actual: {
            outcome: 'error',
            reasonCode: 'PROVIDER_CLIENT_ERROR',
            message: 'Token Authentication Failure (HTTP 400)',
        },
    },
    'invalid-refund-percentage': {
        description:
            'a quote with a refund percentage below 0 or above 100 is cancelled instead of ending in an error before the cancel',
        actual: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            cancelCallStatus: 'sent_succeeded',
            calls: { search: 1, quote: 1, cancel: 1 },
        },
    },
    'search-without-success': {
        description:
            'a search reply with agreements but no success key is accepted, so the contract is quoted and cancelled instead of ending in PROVIDER_SEARCH_ERROR',
        actual: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            cancelCallStatus: 'sent_succeeded',
            message: null,
            contract: { agreementNumber: 'PWT00001' },
            quote: { refundDue: '250.00' },
            calls: { search: 1, quote: 1, cancel: 1 },
        },
    },
} as const satisfies Record<string, KnownGap>

export type KnownGapId = keyof typeof knownGaps
