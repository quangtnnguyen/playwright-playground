import { agreement, found } from '@simulator/tmis/replies'
import {
    DROP,
    UNCONFIGURED_LENDER,
    type CancellationCase,
    type CaseVariant,
    type Drop,
    type RequestChanges,
} from './case-table'

export const suiteTags = ['@xr-5439'] as const

export const sections = {
    1: 'Optional customer fields',
    2: 'Customer payee data',
    3: 'Customer payee name',
    4: 'Dealer payee ZIP',
    5: 'Name tie-break without names',
} as const

/*
 * A variant sends `cancellationRequest(vin)` again with only its own changes, not the row's. Every
 * row and variant therefore spreads its section's payee setup, and asserts the payee.
 */
/** The unconfigured lender pays the dealer. */
const DEALER_PAYEE = { lenderId: UNCONFIGURED_LENDER } as const
/** The default TMCC-FIS lender pays the customer for Payoff... */
const CUSTOMER_PAYEE = { cancelReason: 'Payoff' } as const
/** ...and the lender for Repossession. */
const LENDER_PAYEE = { cancelReason: 'Repossession' } as const

const NO_NAME_OR_ZIP = {
    firstName: DROP,
    lastName: DROP,
    zipCode: DROP,
} as const
/** Every customer key removed. `customer: {}` would merge and send the full default customer. */
const EMPTY_CUSTOMER = {
    firstName: DROP,
    lastName: DROP,
    addressLine1: DROP,
    city: DROP,
    state: DROP,
    zipCode: DROP,
} as const

/** Values the service treats as not provided: it trims party text, and a blank part is missing. */
const NOT_PROVIDED = { null: null, "''": '', blank: '   ' } as const
type NotProvided = keyof typeof NOT_PROVIDED
type Party = Exclude<RequestChanges['customer'], Drop | undefined>

/** One variant per value, each setting `fields` to it. */
function notProvided(
    fields: readonly (keyof Party)[],
    values: readonly NotProvided[],
    request: (party: Party) => RequestChanges,
    expect: CaseVariant['expect']
): CaseVariant[] {
    return values.map((value) => ({
        label: `${fields.join(' and ')} ${value}`,
        request: request(
            Object.fromEntries(
                fields.map((field) => [field, NOT_PROVIDED[value]])
            )
        ),
        expect,
    }))
}

const cancelled = {
    outcome: 'cancelled',
    reasonCode: 'CANCEL_CASE_CREATED',
    cancelCallStatus: 'sent_succeeded',
    calls: { search: 1, quote: 1, cancel: 1 },
} as const
/** The orchestrator returns no payee when the selected payee is incomplete. */
const missingPayee = {
    outcome: 'error',
    reasonCode: 'MISSING_PAYEE_DATA',
    cancelCallStatus: 'not_sent',
    payee: null,
    calls: { search: 1, quote: 1, cancel: 0 },
} as const
const multipleMatchedVariant = {
    outcome: 'search_failed',
    reasonCode: 'MULTIPLE_MATCHED',
    cancelCallStatus: 'not_sent',
    payee: null,
    calls: { search: 1, quote: 0, cancel: 0 },
} as const
const multipleMatched = {
    ...multipleMatchedVariant,
    message: 'Multiple Contracts for VIN matched criteria',
    contract: null,
    quote: null,
} as const

const DEALER_DETAILS = {
    refundPayableTo: 'Selling Dealer',
    payeeName: 'PWT Dealer',
    addressLine1: '2 Example Way',
    city: 'Example',
    state: 'TX',
} as const

export const rows: readonly CancellationCase[] = [
    // AC01 optional customer fields
    {
        id: 'TC-1.1',
        title: 'Dealer payee without customer name or ZIP is cancelled',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        request: { ...DEALER_PAYEE, customer: NO_NAME_OR_ZIP },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Dealer',
            cancelBody: { payeeDetails: { ...DEALER_DETAILS, zip: '75002' } },
        },
        variants: notProvided(
            ['firstName', 'lastName', 'zipCode'],
            ['null', "''", 'blank'],
            (customer) => ({ ...DEALER_PAYEE, customer }),
            {
                ...cancelled,
                payee: 'Dealer',
                cancelBody: { payeeDetails: { payeeName: 'PWT Dealer' } },
            }
        ),
    },
    {
        id: 'TC-1.2',
        title: 'Lender payee without customer name or ZIP is cancelled',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { ...LENDER_PAYEE, customer: NO_NAME_OR_ZIP },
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
        variants: notProvided(
            ['firstName', 'lastName', 'zipCode'],
            ['null', "''"],
            (customer) => ({ ...LENDER_PAYEE, customer }),
            { ...cancelled, payee: 'Lender' }
        ),
    },
    {
        id: 'TC-1.3',
        title: 'Empty customer object is accepted',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { ...DEALER_PAYEE, customer: EMPTY_CUSTOMER },
        tmis: {},
        expect: { ...cancelled, payee: 'Dealer' },
    },
    {
        id: 'TC-1.4',
        title: 'Missing, null or empty customer fields are not validation errors',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: {
            providerId: '',
            customer: { firstName: DROP, lastName: null, zipCode: '' },
        },
        tmis: 'not-reached',
        expect: {
            status: 400,
            title: 'General.Validation',
            errors: ['providerId'],
            // `errors` matches with arrayContaining, which cannot prove a field is absent.
            fields: {
                errors: {
                    'customer.firstName': undefined,
                    'customer.lastName': undefined,
                    'customer.zipCode': undefined,
                },
            },
        },
    },
    // AC02 customer payee data
    {
        id: 'TC-2.1',
        title: 'Customer without a name is missing payee data',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        request: {
            ...CUSTOMER_PAYEE,
            customer: { firstName: DROP, lastName: DROP },
        },
        tmis: {},
        // No cancel and no payee: no payee name was built from the text of a missing name.
        expect: missingPayee,
        variants: notProvided(
            ['firstName', 'lastName'],
            ['null', "''", 'blank'],
            (customer) => ({ ...CUSTOMER_PAYEE, customer }),
            missingPayee
        ),
    },
    {
        id: 'TC-2.2',
        title: 'Customer without a ZIP is missing payee data',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        request: { ...CUSTOMER_PAYEE, customer: { zipCode: DROP } },
        tmis: {},
        expect: missingPayee,
        variants: notProvided(
            ['zipCode'],
            ['null', "''", 'blank'],
            (customer) => ({ ...CUSTOMER_PAYEE, customer }),
            missingPayee
        ),
    },
    // AC03 customer payee name
    {
        id: 'TC-3.1',
        title: 'First name alone is the payee name',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { ...CUSTOMER_PAYEE, customer: { lastName: DROP } },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            cancelBody: {
                payeeDetails: {
                    refundPayableTo: 'Customer',
                    payeeName: 'PWT',
                    zip: '75001',
                },
            },
        },
        // The cancel body matches strictly, so a leading or trailing space fails.
        variants: [
            ...notProvided(
                ['lastName'],
                ['null', "''"],
                (customer) => ({ ...CUSTOMER_PAYEE, customer }),
                {
                    ...cancelled,
                    payee: 'Customer',
                    cancelBody: { payeeDetails: { payeeName: 'PWT' } },
                }
            ),
            {
                label: 'firstName padded with spaces and lastName removed',
                request: {
                    ...CUSTOMER_PAYEE,
                    customer: { firstName: '  PWT  ', lastName: DROP },
                },
                expect: {
                    ...cancelled,
                    payee: 'Customer',
                    cancelBody: { payeeDetails: { payeeName: 'PWT' } },
                },
            },
        ],
    },
    {
        id: 'TC-3.2',
        title: 'Last name alone is the payee name',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { ...CUSTOMER_PAYEE, customer: { firstName: DROP } },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            cancelBody: { payeeDetails: { payeeName: 'Sample' } },
        },
        variants: notProvided(
            ['firstName'],
            ['null', "''"],
            (customer) => ({ ...CUSTOMER_PAYEE, customer }),
            {
                ...cancelled,
                payee: 'Customer',
                cancelBody: { payeeDetails: { payeeName: 'Sample' } },
            }
        ),
    },
    // AC04 dealer payee ZIP
    {
        id: 'TC-4.1',
        title: 'Dealer without a ZIP is cancelled and no ZIP is sent',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        request: {
            ...DEALER_PAYEE,
            customer: NO_NAME_OR_ZIP,
            dealer: { zipCode: DROP },
        },
        tmis: {},
        // Contract v1.13: the key is left out, not sent as null or empty.
        expect: {
            ...cancelled,
            payee: 'Dealer',
            cancelBody: { payeeDetails: { ...DEALER_DETAILS, zip: undefined } },
        },
        variants: notProvided(
            ['zipCode'],
            ['null', "''"],
            (dealer) => ({ ...DEALER_PAYEE, customer: NO_NAME_OR_ZIP, dealer }),
            {
                ...cancelled,
                payee: 'Dealer',
                cancelBody: { payeeDetails: { zip: undefined } },
            }
        ),
    },
    // AC05 name tie-break: runs only when more than one agreement matches
    {
        id: 'TC-5.1',
        title: 'No names leaves the tie, and a missing name is never compared as text',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        request: {
            ...DEALER_PAYEE,
            customer: { firstName: DROP, lastName: DROP },
        },
        // A missing name turned into "None" or "null" text would pick one of the first two.
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'None None',
                    }),
                    agreement({
                        number: 'PWT00003',
                        customerName: 'null null',
                    }),
                    agreement()
                ),
            },
        },
        expect: multipleMatched,
        variants: notProvided(
            ['firstName', 'lastName'],
            ['null', "''"],
            (customer) => ({ ...DEALER_PAYEE, customer }),
            multipleMatchedVariant
        ),
    },
    {
        id: 'TC-5.2',
        title: 'Last name alone breaks the tie',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        request: { ...DEALER_PAYEE, customer: { firstName: DROP } },
        // Only the "Sample" agreement can win; a tie that stood would end in MULTIPLE_MATCHED.
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'Sample' })
                ),
            },
        },
        expect: { ...cancelled, payee: 'Dealer', quotedAgreement: 'PWT00001' },
        variants: notProvided(
            ['firstName'],
            ['null', "''"],
            (customer) => ({ ...DEALER_PAYEE, customer }),
            { ...cancelled, payee: 'Dealer' }
        ),
    },
    {
        id: 'TC-5.3',
        title: 'First name alone breaks the tie',
        purpose: 'regression',
        ac: 'AC05',
        legacy: [],
        request: { ...DEALER_PAYEE, customer: { lastName: DROP } },
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'PWT' })
                ),
            },
        },
        expect: { ...cancelled, payee: 'Dealer', quotedAgreement: 'PWT00001' },
        variants: notProvided(
            ['lastName'],
            ['null', "''"],
            (customer) => ({ ...DEALER_PAYEE, customer }),
            { ...cancelled, payee: 'Dealer' }
        ),
    },
]
