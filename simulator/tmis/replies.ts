/**
 * Named TMIS reply vocabulary. Each builder returns a complete reply in the shape ER's TMIS
 * classes read (ported from the legacy Postman mock, docker-stack `postman/mocks/tmis/default.js`),
 * with this repository's synthetic values. Cases state only the replies that differ from
 * `happyPath()` in `scenarios.ts`.
 */

export type TmisReply =
    | { kind: 'json'; status: number; body: object | null; delayMs?: number }
    | {
          kind: 'raw'
          status: number
          text: string
          contentType: string
          delayMs?: number
      }
    | { kind: 'drop' }

/** A JSON number written exactly as given (`exact('25.0')` stays `25.0`, not `25`). */
export type ExactNumber = `__pwt_exact:${string}__`
export type Amount = number | ExactNumber

export const EXACT_PATTERN = /"__pwt_exact:(-?\d+(?:\.\d+)?)__"/g
/** Filled with the case's VIN when the reply is registered. */
export const VIN_FROM_SCENARIO = '__pwt_vin__'
/** Echoed from the received quote request (`agreementCancelQuoteRequests[0]`). */
export const ECHO_AGREEMENT_NUMBER = '__pwt_echo:agreementNumber__'
export const ECHO_CANCEL_DATE = '__pwt_echo:cancelDate__'

export const MAX_REPLY_DELAY_MS = 20_000

export function exact(text: string): ExactNumber {
    if (!/^-?\d+(?:\.\d+)?$/.test(text))
        throw new Error(`exact() needs a JSON number: ${text}`)
    return `__pwt_exact:${text}__`
}

export interface TmisError {
    code: string
    message: string
}

export function errorList(code: string, message: string): TmisError[] {
    return [{ code, message }]
}

// ---------------------------------------------------------------- search

export interface AgreementOptions {
    number?: string
    productType?: string
    status?: string
    retailPrice?: Amount
    effectiveDate?: string
    purchaseDate?: string
    expirationDate?: string
    term?: string
    dealerNumber?: string
    customerName?: string
    tenantId?: string
    cancellationDetails?: object
}

/**
 * One agreement of a search reply. Default: PWT00001, VSA, Active, retail 1000.00, effective
 * 2024-01-15, expires 2029-01-15, term 60, dealer PWT-DEALER, customer "PWT Sample", tenant T001.
 * An option given as `undefined` removes that key from the reply.
 */
export function agreement(over: AgreementOptions = {}): object {
    const a: AgreementOptions = Object.assign(
        {
            number: 'PWT00001',
            productType: 'VSA',
            status: 'Active',
            retailPrice: 1000,
            effectiveDate: '2024-01-15',
            purchaseDate: '2024-01-17',
            expirationDate: '2029-01-15',
            term: '60',
            dealerNumber: 'PWT-DEALER',
            customerName: 'PWT Sample',
            tenantId: 'T001',
            cancellationDetails: undefined,
        },
        over
    )
    return {
        tenantId: a.tenantId,
        source: 'INSURANCE HOST',
        agreement: {
            number: a.number,
            productType: a.productType,
            effectiveDate: a.effectiveDate,
            expirationDate: a.expirationDate,
            purchaseDate: a.purchaseDate,
            status: a.status,
            retailPrice: a.retailPrice,
            tenantId: a.tenantId,
        },
        customer: {
            name: a.customerName,
            physicalAddress: {
                addressLine1: '1 Example Way',
                addressLine2: '',
                city: 'Example',
                zipCode: '75001',
                phoneNumber: '~~~',
                state: 'TX',
                country: 'USA',
            },
        },
        plan: {
            planId: 'PLATINUM',
            planName: '',
            planCode: 'WCA',
            term: a.term,
            state: 'TX',
            financeType: 'R',
            vehicleCondition: 'U',
            mileageLimit: 85000,
            deductibleAmount: 0,
            singleOccuranceLimitAmount: 0,
            maxBenefitLimitAmount: 0,
        },
        dealer: {
            name: 'PWT Dealer',
            number: a.dealerNumber,
            serviceCenter: 'CENTRAL',
            address: {
                addressLine1: '2 Example Way',
                city: 'Example',
                region: 'DALLAS',
                zipCode: '75002',
                phoneNumber: '5550000000',
                area: 'DALLAS-1',
                state: 'TX',
            },
            url: 'https://dealer.example.test',
        },
        vehicle: {
            vin: VIN_FROM_SCENARIO,
            make: 'SAMPLE',
            model: 'SEDAN',
            trim: 'BASE',
            year: '2024',
            modelCode: 'SED',
            lastModified: '2024-01-17',
        },
        cancellationDetails: a.cancellationDetails,
    }
}

/** `cancellationDetails` of a cancelled agreement: refund 120.00 (quoted 125.50), fee 25.00. */
export function cancellation(over: Record<string, unknown> = {}): object {
    return Object.assign(
        {
            cancellationEffectiveDate: '2026-09-01',
            customerQuotedRefundAmount: 125.5,
            customerRefundAmount: 120,
            processFeeAmount: 25,
            cancellationMileage: 39000,
            dealerRefundAmount: 10,
        },
        over
    )
}

/** Any JSON reply written inline (status 200 unless given). */
export function reply(body: object | null, status = 200): TmisReply {
    return { kind: 'json', status, body }
}

/** A search that found the given agreements. */
export function found(...agreements: object[]): TmisReply {
    return reply({
        success: true,
        agreementsSearchResponses: agreements,
        errors: [],
    })
}

/** A successful search with an empty list. */
export function noAgreements(): TmisReply {
    return reply({ success: true, agreementsSearchResponses: [], errors: [] })
}

/** TMIS's VPP0016 not-found answer: 200, errors only, no `success` key. */
export function notFound(): TmisReply {
    return reply({ errors: errorList('VPP0016', 'Agreement not found.') })
}

/** A 200 search with `success: false`; no code gives an empty errors list. */
export function searchFailed(
    code?: string,
    message = '',
    extra: Record<string, unknown> = {}
): TmisReply {
    return reply({
        success: false,
        errors: code ? errorList(code, message) : [],
        ...extra,
    })
}

// ---------------------------------------------------------------- quote

export interface QuoteOptions {
    agreementNumber?: string
    agreementStatus?: string
    cancelDate?: string
    source?: string
    totalCustomerRefund?: Amount
    customerRefundAmount?: Amount
    cancelFee?: Amount
    refundPercentage?: Amount
    adminPortionAmount?: Amount
    dealerProfitRefundAmount?: Amount
    zeroRefundReason?: string | null
}

/**
 * A Core quote for the quoted agreement and cancel date: refund 250.00, fee 25.00, 25.0 percent,
 * admin 50.00, dealer 100.00. An option given as `undefined` removes that key.
 */
export function quote(
    over: QuoteOptions = {},
    errors: TmisError[] = []
): TmisReply {
    return reply({
        success: true,
        agreementCancelQuoteResponses: [
            Object.assign(
                {
                    agreementNumber: ECHO_AGREEMENT_NUMBER,
                    agreementStatus: 'Active',
                    cancelDate: ECHO_CANCEL_DATE,
                    source: 'Core',
                    totalCustomerRefund: 250,
                    customerRefundAmount: 250,
                    cancelFee: 25,
                    refundPercentage: exact('25.0'),
                    adminPortionAmount: 50,
                    dealerProfitRefundAmount: 100,
                    zeroRefundReason: null,
                },
                over
            ),
        ],
        errors,
    })
}

/** The standard quote with this refund (both refund fields). */
export function refund(amount: Amount): TmisReply {
    return quote({ totalCustomerRefund: amount, customerRefundAmount: amount })
}

/** A zero refund with the synthetic zero-refund reason. */
export function zeroRefund(): TmisReply {
    return quote({
        totalCustomerRefund: 0,
        customerRefundAmount: 0,
        zeroRefundReason: 'Synthetic zero refund reason',
    })
}

/** A 200 quote with `success: false` and one error. */
export function quoteFailed(code: string, message: string): TmisReply {
    return reply({ success: false, errors: errorList(code, message) })
}

// ---------------------------------------------------------------- cancel

function product(
    status: string,
    refNumber: string,
    errors: TmisError[] = [],
    extra: Record<string, unknown> = {}
): object {
    return { status, refNumber, errors, ...extra }
}

/** TMIS accepted the cancel case for the core product. */
export function cancelAccepted(refNumber = 'PWT-CANCEL'): TmisReply {
    return reply({
        success: true,
        errors: [],
        coreProductsResponse: product('Success', refNumber),
    })
}

/** `success: false` with the core product Failed and its errors. */
export function cancelRejected(
    errors: TmisError[] = errorList('VPP0040', 'Synthetic rejection')
): TmisReply {
    return reply({
        success: false,
        errors: [],
        coreProductsResponse: product('Failed', '', errors),
    })
}

/** Core product Success and SGI product Failed in one answer. */
export function mixedProducts(refNumber = 'PWT-CANCEL'): TmisReply {
    return reply({
        success: true,
        errors: [],
        coreProductsResponse: product('Success', refNumber),
        sgiResponse: product(
            'Failed',
            '',
            errorList('VPP0041', 'Synthetic SGI rejection'),
            { cancellationStatus: '' }
        ),
    })
}

// ---------------------------------------------------------------- transport

/** An HTTP error status with a TMIS error body (empty errors list without a message). */
export function httpError(status: number, message?: string): TmisReply {
    return reply(
        {
            errors:
                message === undefined ? [] : errorList(String(status), message),
        },
        status
    )
}

/** A non-JSON or empty body. */
export function raw(
    text: string,
    status = 200,
    contentType = 'application/json'
): TmisReply {
    return { kind: 'raw', status, text, contentType }
}

/** A 200 whose body is the JSON literal `null`. */
export function jsonNull(): TmisReply {
    return { kind: 'json', status: 200, body: null }
}

/** The connection is closed without an answer. */
export function dropped(): TmisReply {
    return { kind: 'drop' }
}

/** The reply, sent after `ms` milliseconds. */
export function slow(ms: number, base: TmisReply): TmisReply {
    if (base.kind === 'drop') throw new Error('A dropped reply has no delay')
    if (!Number.isInteger(ms) || ms < 0 || ms > MAX_REPLY_DELAY_MS)
        throw new Error(`Reply delay must be 0-${MAX_REPLY_DELAY_MS} ms`)
    return { ...base, delayMs: ms }
}
