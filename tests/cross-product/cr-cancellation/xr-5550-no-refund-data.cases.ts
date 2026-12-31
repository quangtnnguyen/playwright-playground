import {
    agreement,
    errorList,
    found,
    reply,
    type TmisError,
    type TmisReply,
} from '@simulator/tmis/replies'
import type {
    CancellationCase,
    ExpectedOutcome,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5550'] as const

export const sections = {
    1: 'Cancelled agreement',
    2: 'Active agreement, quote with a null refund',
    3: 'A refund below the minimum is unchanged',
    4: 'Other cases are unchanged',
} as const

const CANCELLED_NO_DATA =
    "Contract cancelled in provider's system. TMIS gave no refund or fee."
const ACTIVE_NO_REFUND =
    "Contract active in provider's system. TMIS gave no refund amount."
const TMIS_MESSAGE = 'Synthetic quote message'

/** Every amount of a quote reply, as an explicit null. */
const NO_AMOUNTS = {
    totalCustomerRefund: null,
    customerRefundAmount: null,
    cancelFee: null,
    adminPortionAmount: null,
    dealerProfitRefundAmount: null,
} as const

/** A 200 quote whose only entry has exactly these fields. */
function quoteEntry(
    entry: object,
    extra: { message?: string; errors?: TmisError[] } = {}
): TmisReply {
    return reply({
        success: true,
        agreementCancelQuoteResponses: [entry],
        errors: [],
        ...extra,
    })
}

/** A search that finds one cancelled agreement with these cancellation details. */
function cancelledSearch(cancellationDetails: object) {
    return {
        firstPass: found(
            agreement({ status: 'Cancelled', cancellationDetails })
        ),
    }
}

/** The quote is skipped: searched once, never quoted or cancelled. */
function alreadyCancelled(
    resolutionDescription: string,
    expect: ExpectedOutcome
): ExpectedOutcome {
    return {
        outcome: 'not_cancelled',
        reasonCode: 'ALREADY_CANCELLED',
        cancelCallStatus: 'not_sent',
        retryable: false,
        message: null,
        contract: { resolutionCode: 'Cancelled', resolutionDescription },
        calls: { search: 1, quote: 0, cancel: 0 },
        ...expect,
    }
}

/** Searched and quoted once, never cancelled. */
function quoted(expect: ExpectedOutcome): ExpectedOutcome {
    return {
        cancelCallStatus: 'not_sent',
        retryable: false,
        calls: { search: 1, quote: 1, cancel: 0 },
        ...expect,
    }
}

/** The error of an Active agreement whose quote has no refund amount. */
function noRefundAmount(
    quote: Record<string, string | null>,
    message: string = ACTIVE_NO_REFUND
): ExpectedOutcome {
    return quoted({
        outcome: 'error',
        reasonCode: 'PROVIDER_QUOTE_ERROR',
        message,
        contract: {
            agreementNumber: 'PWT00001',
            mappedStatus: 'Active',
            resolutionCode: 'Active',
            resolutionDescription: ACTIVE_NO_REFUND,
        },
        quote,
        order: ['search', 'quote'],
    })
}

const emptyQuote = {
    refundDue: null,
    cancelFee: null,
    cancelPercent: null,
    providerObligation: null,
    dealerObligation: null,
}

export const rows: readonly CancellationCase[] = [
    // AC01 a cancelled agreement without refund data
    {
        id: 'TC-1.1',
        title: 'Cancelled with only a cancel date says TMIS gave no refund or fee',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: cancelledSearch({
                cancellationEffectiveDate: '2026-09-01',
                customerQuotedRefundAmount: null,
                customerRefundAmount: null,
                processFeeAmount: null,
            }),
        },
        expect: alreadyCancelled(CANCELLED_NO_DATA, {
            quote: null,
            contract: {
                providerCancelDate: '2026-09-01',
                resolutionCode: 'Cancelled',
                resolutionDescription: CANCELLED_NO_DATA,
            },
        }),
    },
    {
        id: 'TC-1.2',
        title: 'Cancelled with a zero refund and no fee keeps the raw status',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { search: cancelledSearch({ customerRefundAmount: 0 }) },
        expect: alreadyCancelled('Cancelled', {
            quote: { refundDue: '0.00', cancelFee: null },
        }),
    },
    {
        id: 'TC-1.3',
        title: 'Cancelled with a fee and no refund keeps the raw status',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { search: cancelledSearch({ processFeeAmount: 25 }) },
        expect: alreadyCancelled('Cancelled', {
            quote: { refundDue: null, cancelFee: '25.00' },
        }),
    },
    // AC02 an Active agreement whose quote has a null refund
    {
        id: 'TC-2.1',
        title: 'Every amount null is a quote error',
        purpose: 'smoke',
        ac: 'AC02',
        legacy: [],
        tmis: {
            quote: quoteEntry({
                ...NO_AMOUNTS,
                refundPercentage: null,
                zeroRefundReason: null,
            }),
        },
        expect: noRefundAmount(emptyQuote),
    },
    {
        id: 'TC-2.2',
        title: 'A quote entry without any field is a quote error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: quoteEntry({}) },
        expect: noRefundAmount(emptyQuote),
    },
    {
        id: 'TC-2.3',
        title: 'A fee without a refund is a quote error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: { quote: quoteEntry({ cancelFee: 25 }) },
        expect: noRefundAmount({
            refundDue: null,
            cancelFee: '25.00',
            providerObligation: null,
            dealerObligation: null,
        }),
    },
    {
        id: 'TC-2.4',
        title: 'Obligations without a refund are a quote error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: {
            quote: quoteEntry({
                adminPortionAmount: 50,
                dealerProfitRefundAmount: 100,
            }),
        },
        expect: noRefundAmount({
            refundDue: null,
            cancelFee: null,
            providerObligation: '50.00',
            dealerObligation: '100.00',
        }),
    },
    {
        id: 'TC-2.5',
        title: "TMIS's quote message is returned as the message",
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: {
            quote: quoteEntry(NO_AMOUNTS, { message: TMIS_MESSAGE }),
        },
        expect: noRefundAmount(emptyQuote, TMIS_MESSAGE),
    },
    {
        id: 'TC-2.6',
        title: 'A null refund with a fee and an error entry is a quote error',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        tmis: {
            quote: quoteEntry(
                { cancelFee: 25 },
                { errors: errorList('18', 'Synthetic quote warning') }
            ),
        },
        expect: noRefundAmount({ refundDue: null, cancelFee: '25.00' }),
    },
    // AC03 a refund below the minimum
    {
        id: 'TC-3.1',
        title: 'A negative refund is below the minimum',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            quote: quoteEntry(
                { totalCustomerRefund: -25, customerRefundAmount: -25 },
                { message: TMIS_MESSAGE }
            ),
        },
        expect: quoted({
            outcome: 'not_cancelled',
            reasonCode: 'REFUND_BELOW_MINIMUM',
            message: TMIS_MESSAGE,
            contract: { resolutionDescription: 'Active' },
            quote: { refundDue: '-25.00' },
        }),
    },
    // AC04 cases the ticket leaves unchanged
    {
        id: 'TC-4.1',
        title: 'Expired with a null refund is still not active',
        purpose: 'regression',
        ac: 'AC04',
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
            quote: quoteEntry(NO_AMOUNTS),
        },
        expect: quoted({
            outcome: 'not_cancelled',
            reasonCode: 'STATUS_NOT_ACTIVE',
            message: 'Expired',
            contract: {
                resolutionDescription:
                    "Contract expired in provider's system on 2027-01-01.",
                resolutionCode: 'Expired',
            },
            quote: { refundDue: null },
        }),
    },
    {
        id: 'TC-4.2',
        title: "An error entry without amounts keeps TMIS's text",
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            quote: quoteEntry(
                {},
                { errors: errorList('VPP0099', 'Sample error text') }
            ),
        },
        expect: quoted({
            outcome: 'error',
            reasonCode: 'PROVIDER_QUOTE_ERROR',
            message: 'VPP0099: Sample error text',
            contract: { resolutionDescription: 'Active' },
            quote: null,
        }),
    },
]
