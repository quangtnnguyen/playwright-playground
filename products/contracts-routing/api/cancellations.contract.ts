import { expect } from '@playwright/test'
import type {
    CancellationError,
    CancellationErrorTitle,
    CancellationResponse,
} from '@products/contracts-routing/api/cancellations.types'

/** outcome → reasonCode → cancelCallStatus (XR-5197 table, OpenAPI v1.9). */
export const OUTCOME_REASONS: Record<
    CancellationResponse['outcome'],
    Record<string, CancellationResponse['cancelCallStatus']>
> = {
    cancelled: { CANCEL_CASE_CREATED: 'sent_succeeded' },
    not_cancelled: {
        EXPIRED_BEFORE_CANCEL_DATE: 'not_sent',
        ALREADY_CANCELLED: 'not_sent',
        STATUS_NOT_ACTIVE: 'not_sent',
        REFUND_BELOW_MINIMUM: 'not_sent',
    },
    search_failed: {
        NO_CONTRACT_FOUND: 'not_sent',
        NONE_MATCHED_CRITERIA: 'not_sent',
        MULTIPLE_MATCHED: 'not_sent',
    },
    retry_later: {
        PROVIDER_QUOTE_RETRY_24_HOURS: 'not_sent',
        PROVIDER_TEMPORARY_ERROR: 'not_sent',
        PROVIDER_TIMEOUT: 'not_sent',
        PROVIDER_RATE_LIMITED: 'not_sent',
        PROVIDER_TOKEN_FAILURE: 'not_sent',
    },
    cancel_failed: { CANCEL_CASE_REJECTED: 'sent_failed' },
    error: {
        PROVIDER_SEARCH_ERROR: 'not_sent',
        PROVIDER_QUOTE_ERROR: 'not_sent',
        PROVIDER_CLIENT_ERROR: 'not_sent',
        PROVIDER_AUTH_FAILURE: 'not_sent',
        MISSING_PAYEE_DATA: 'not_sent',
        TIMEOUT: 'not_sent',
        UNEXPECTED_ERROR: 'not_sent',
        UAP_ERROR: 'not_sent',
        CANCEL_RESULT_UNKNOWN: 'unknown',
    },
}

export const ERROR_TITLES: CancellationErrorTitle[] = [
    'General.Validation',
    'Caller.Unauthorized',
    'Caller.Forbidden',
    'Provider.NotFound',
    'General.NotFound',
    'General.Unexpected',
]

const MONEY = /^-?\d+\.\d{2}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PERCENT = /^-?\d{1,20}(\.\d{1,10})?$/

function stringOrNull(value: unknown, path: string): void {
    expect(
        value === null || typeof value === 'string',
        `${path} is a string or null`
    ).toBe(true)
}

function patternOrNull(value: unknown, pattern: RegExp, path: string): void {
    stringOrNull(value, path)
    if (value !== null) expect(value as string, path).toMatch(pattern)
}

function requiredKeys(value: object, keys: string[], path: string): void {
    expect(Object.keys(value), `${path} keys`).toEqual(
        expect.arrayContaining(keys)
    )
}

/** Every 200 body matches the published CancellationResponse (v1.9). */
export function assertCancellationResponseContract(body: unknown): void {
    expect(body && typeof body === 'object', 'response is an object').toBe(true)
    const b = body as Record<string, unknown>
    requiredKeys(
        b,
        [
            'correlationId',
            'vin',
            'productType',
            'outcome',
            'reasonCode',
            'message',
            'contract',
            'quote',
            'calculatedPayee',
            'refNumber',
            'cancelCallStatus',
            'retryable',
        ],
        'response'
    )
    expect(typeof b.correlationId, 'correlationId').toBe('string')
    expect((b.correlationId as string).length, 'correlationId').toBeGreaterThan(
        0
    )
    for (const key of ['vin', 'productType', 'outcome', 'reasonCode'])
        expect(typeof b[key], key).toBe('string')
    stringOrNull(b.message, 'message')
    if (typeof b.message === 'string')
        expect(b.message.length, 'message length').toBeLessThanOrEqual(254)
    stringOrNull(b.refNumber, 'refNumber')
    if (b.contract !== null) {
        expect(typeof b.contract, 'contract').toBe('object')
        const c = b.contract as Record<string, unknown>
        requiredKeys(
            c,
            [
                'agreementNumber',
                'status',
                'mappedStatus',
                'resolutionCode',
                'resolutionDescription',
                'providerCancelDate',
                'providerExpireDate',
                'retailCost',
                'termMonths',
            ],
            'contract'
        )
        for (const key of [
            'agreementNumber',
            'status',
            'resolutionCode',
            'resolutionDescription',
            'termMonths',
        ])
            stringOrNull(c[key], `contract.${key}`)
        expect(
            ['Active', 'Cancelled', 'Expired', 'Other', 'Voided', null],
            'contract.mappedStatus'
        ).toContain(c.mappedStatus)
        patternOrNull(c.providerCancelDate, DATE, 'contract.providerCancelDate')
        patternOrNull(c.providerExpireDate, DATE, 'contract.providerExpireDate')
        patternOrNull(c.retailCost, MONEY, 'contract.retailCost')
    }
    if (b.quote !== null) {
        expect(typeof b.quote, 'quote').toBe('object')
        const q = b.quote as Record<string, unknown>
        requiredKeys(
            q,
            [
                'refundDue',
                'cancelFee',
                'cancelPercent',
                'providerObligation',
                'dealerObligation',
            ],
            'quote'
        )
        for (const key of [
            'refundDue',
            'cancelFee',
            'providerObligation',
            'dealerObligation',
        ])
            patternOrNull(q[key], MONEY, `quote.${key}`)
        patternOrNull(q.cancelPercent, PERCENT, 'quote.cancelPercent')
    }
    expect(['Customer', 'Lender', 'Dealer', null], 'calculatedPayee').toContain(
        b.calculatedPayee
    )
    expect(
        ['not_sent', 'sent_succeeded', 'sent_failed', 'unknown'],
        'cancelCallStatus'
    ).toContain(b.cancelCallStatus)
    expect(typeof b.retryable, 'retryable').toBe('boolean')
}

/** outcome, reasonCode, cancelCallStatus, retryable, and the objects present agree (XR-5197, XR-5201 AC03). */
export function assertOutcomeConsistency(body: CancellationResponse): void {
    const reasons = OUTCOME_REASONS[body.outcome]
    expect(reasons, `outcome ${body.outcome} is published`).toBeDefined()
    expect(Object.keys(reasons), `reasonCode for ${body.outcome}`).toContain(
        body.reasonCode
    )
    expect(body.cancelCallStatus, 'cancelCallStatus for the reason').toBe(
        reasons[body.reasonCode]
    )
    expect(body.retryable, 'retryable').toBe(body.outcome === 'retry_later')
    if (body.outcome === 'cancelled' || body.outcome === 'cancel_failed') {
        expect(body.contract, 'contract').not.toBeNull()
        expect(body.quote, 'quote').not.toBeNull()
    }
    if (body.outcome === 'not_cancelled')
        expect(body.contract, 'contract').not.toBeNull()
    if (body.outcome === 'search_failed') {
        expect(body.contract, 'contract').toBeNull()
        expect(body.quote, 'quote').toBeNull()
    }
}

/**
 * The messages of a validation body by field. An entry has no field member: its message starts
 * with the quoted field path (`'dealer.city' ...`), or names no field when the body is not JSON.
 */
export function validationMessages(
    errors: CancellationError['errors']
): Record<string, string[]> {
    const messages: Record<string, string[]> = {}
    for (const { errorDescription } of errors ?? []) {
        const field = /^'([^']+)'/.exec(errorDescription)?.[1] ?? 'body'
        ;(messages[field] ??= []).push(errorDescription)
    }
    return messages
}

/** `errors` is a list of `{ errorCode, errorDescription }` for a validation error, else null. */
function assertErrorEntries(body: CancellationError): void {
    if (body.title !== 'General.Validation') {
        expect(body.errors, 'errors').toBeNull()
        return
    }
    expect(Array.isArray(body.errors), 'errors is a list').toBe(true)
    expect(body.errors, 'errors').not.toHaveLength(0)
    for (const entry of body.errors!) {
        expect(entry, 'errors entry').toEqual({
            errorCode: '400',
            errorDescription: expect.stringMatching(/./),
        })
    }
}

/** A problem+json body with every member, a published title, and the expected fields. */
export function assertCancellationError(
    body: unknown,
    expected: {
        status: number
        title?: CancellationErrorTitle
        errors?: string[] | Record<string, string[]>
        detail?: string
    }
): void {
    expect(body && typeof body === 'object', 'problem is an object').toBe(true)
    const b = body as CancellationError
    expect(Object.keys(b).sort(), 'problem members').toEqual(
        ['detail', 'errors', 'status', 'title', 'type'].sort()
    )
    expect(b.status, 'problem status').toBe(expected.status)
    expect(ERROR_TITLES, 'problem title is published').toContain(b.title)
    if (expected.title) expect(b.title, 'problem title').toBe(expected.title)
    if (expected.detail !== undefined)
        expect(b.detail, 'problem detail').toBe(expected.detail)
    assertErrorEntries(b)
    const messages = validationMessages(b.errors)
    if (Array.isArray(expected.errors)) {
        expect(Object.keys(messages), 'error fields').toEqual(
            expect.arrayContaining(expected.errors)
        )
    } else if (expected.errors) {
        for (const [field, want] of Object.entries(expected.errors))
            expect(messages[field], `errors of ${field}`).toEqual(want)
    }
}
