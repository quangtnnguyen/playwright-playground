import { errorList, reply } from '@simulator/tmis/replies'
import {
    DROP,
    UNCONFIGURED_LENDER,
    type CancellationCase,
    type CaseVariant,
    type RequestChanges,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5490'] as const

export const sections = {
    1: 'Dealer payee with a missing part',
    2: 'Checks that did not change',
    3: 'Provider rejection of a payee without a name',
} as const

/*
 * A variant sends `cancellationRequest(vin)` again with only its own changes, not the row's. Every
 * row and variant therefore names its payee setup, and asserts the payee.
 */
/** The unconfigured lender pays the dealer. */
const DEALER_PAYEE = { lenderId: UNCONFIGURED_LENDER } as const
/** Every dealer key removed. `dealer: {}` would merge and send the full default dealer. */
const EMPTY_DEALER = {
    name: DROP,
    addressLine1: DROP,
    addressLine2: DROP,
    city: DROP,
    state: DROP,
    zipCode: DROP,
} as const

const cancelled = {
    outcome: 'cancelled',
    reasonCode: 'CANCEL_CASE_CREATED',
    cancelCallStatus: 'sent_succeeded',
    calls: { search: 1, quote: 1, cancel: 1 },
} as const

/** `payeeDetails` of the default dealer; a row or variant overrides the missing part. */
const DEALER_DETAILS = {
    refundPayableTo: 'Selling Dealer',
    isAddressUpdateRequired: false,
    payeeName: 'PWT Dealer',
    addressLine1: '2 Example Way',
    addressLine2: '',
    city: 'Example',
    state: 'TX',
    zip: '75002',
} as const
/** An expected `undefined` means the key is absent: the cancel body keeps `null` and `''` apart. */
const NO_PARTS = {
    refundPayableTo: 'Selling Dealer',
    isAddressUpdateRequired: false,
    payeeName: undefined,
    addressLine1: undefined,
    addressLine2: '',
    city: undefined,
    state: undefined,
    zip: undefined,
} as const

type DealerPart = 'name' | 'addressLine1' | 'city' | 'state'

/** Values the service treats as not provided, besides an absent key. */
const NOT_PROVIDED = { null: null, "''": '', blank: '   ' } as const

/** The default request without one dealer part. */
function withoutPart(part: DealerPart): RequestChanges {
    return { ...DEALER_PAYEE, dealer: { [part]: DROP } }
}

/** Cancelled, and TMIS receives every dealer detail except `sentAs`. */
function cancelledWithout(sentAs: keyof typeof DEALER_DETAILS) {
    return {
        ...cancelled,
        payee: 'Dealer',
        cancelBody: {
            payeeDetails: { ...DEALER_DETAILS, [sentAs]: undefined },
        },
    } as const
}

/** One variant per not-provided value of the part. */
function notProvided(
    part: DealerPart,
    sentAs: keyof typeof DEALER_DETAILS
): CaseVariant[] {
    return Object.entries(NOT_PROVIDED).map(([label, value]) => ({
        label: `dealer.${part} ${label}`,
        request: { ...DEALER_PAYEE, dealer: { [part]: value } },
        expect: cancelledWithout(sentAs),
    }))
}

export const rows: readonly CancellationCase[] = [
    // A dealer payee with a missing part is cancelled and the part is left out
    {
        id: 'TC-1.1',
        title: 'Dealer without a name is cancelled and no payee name is sent',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        request: withoutPart('name'),
        expect: cancelledWithout('payeeName'),
        variants: notProvided('name', 'payeeName'),
    },
    {
        id: 'TC-1.2',
        title: 'Dealer without address line 1 is cancelled and none is sent',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        request: withoutPart('addressLine1'),
        expect: cancelledWithout('addressLine1'),
        variants: notProvided('addressLine1', 'addressLine1'),
    },
    {
        id: 'TC-1.3',
        title: 'Dealer without a city is cancelled and no city is sent',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        request: withoutPart('city'),
        expect: cancelledWithout('city'),
        variants: notProvided('city', 'city'),
    },
    {
        id: 'TC-1.4',
        title: 'Dealer without a state is cancelled and no state is sent',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        request: withoutPart('state'),
        expect: cancelledWithout('state'),
        variants: notProvided('state', 'state'),
    },
    {
        id: 'TC-1.5',
        title: 'Empty dealer is cancelled with no payee name or address',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { ...DEALER_PAYEE, dealer: EMPTY_DEALER },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Dealer',
            cancelBody: { payeeDetails: NO_PARTS },
        },
    },
    // Lender and customer payee checks, and the required dealer object
    {
        id: 'TC-2.1',
        title: 'Lender payee with an empty dealer is paid to the lender',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        request: { cancelReason: 'Repossession', dealer: EMPTY_DEALER },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Lender',
            cancelBody: {
                payeeDetails: {
                    refundPayableTo: 'Lender',
                    payeeName: 'Mazda Financial Services',
                    addressLine1: 'PO Box 330',
                    city: 'Williamsville',
                    state: 'NY',
                    zip: '14231',
                },
            },
        },
    },
    {
        id: 'TC-2.2',
        title: 'Customer payee without an address is still missing payee data',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        request: {
            cancelReason: 'Payoff',
            customer: { addressLine1: DROP },
            dealer: EMPTY_DEALER,
        },
        tmis: {},
        expect: {
            outcome: 'error',
            reasonCode: 'MISSING_PAYEE_DATA',
            cancelCallStatus: 'not_sent',
            payee: null,
            calls: { search: 1, quote: 1, cancel: 0 },
        },
    },
    {
        id: 'TC-2.3',
        title: 'A null dealer is still rejected',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        request: { ...DEALER_PAYEE, dealer: null },
        tmis: 'not-reached',
        expect: {
            status: 400,
            title: 'General.Validation',
            errors: ['dealer'],
        },
    },
    // The service no longer stops the request, so a provider refusal is what the caller sees
    {
        id: 'TC-3.1',
        title: 'Provider rejection of a missing payee name is returned',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { ...DEALER_PAYEE, dealer: { name: DROP } },
        tmis: {
            cancel: reply({
                errors: errorList(
                    'VPP0118',
                    'payeeDetails.payeeName is required'
                ),
            }),
        },
        expect: {
            outcome: 'cancel_failed',
            reasonCode: 'CANCEL_CASE_REJECTED',
            cancelCallStatus: 'sent_failed',
            payee: 'Dealer',
            calls: { cancel: 1 },
            messageIncludes: ['payeeDetails.payeeName is required'],
            cancelBody: { payeeDetails: { payeeName: undefined } },
        },
    },
]
