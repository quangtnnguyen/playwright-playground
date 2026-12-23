import {
    cancelAccepted,
    cancelRejected,
    errorList,
    httpError,
    jsonNull,
    mixedProducts,
    raw,
    reply,
} from '@simulator/tmis/replies'
import {
    CASE_VIN,
    TODAY,
    UNCONFIGURED_LENDER,
    DROP,
    type CancellationCase,
} from './case-table'

export const suiteTags = ['@xr-5200'] as const

export const sections = {
    1: 'Payee',
    2: 'Payee details',
    4: 'Incomplete payee data',
    5: 'Payee on rejected and unknown answers',
    6: 'What reaches TMIS',
    7: 'No retry',
    8: 'Reading the cancel answer',
    9: 'A rejected cancel keeps the quote',
    10: 'Unknown results are logged',
    11: "UAP's own answers",
    12: 'TMIS text is returned unchanged',
} as const

const DEFAULT_LENDER =
    'legacy default lender 99999999999999999 is unconfigured; the row sets it explicitly because our default is TMCC-FIS'
const DEALER_DATA =
    'dealer payee details are the repository request data (PWT Dealer, 2 Example Way, Example TX 75002)'

const DEALER_UNCHECKED =
    'XR-5490 stopped validating the dealer payee, so it is cancelled without the missing part; legacy expected MISSING_PAYEE_DATA'

/** A dealer payee is cancelled; the given `payeeDetails` keys must be absent. */
function dealerCancelled(absent: Record<string, undefined>) {
    return {
        outcome: 'cancelled',
        reasonCode: 'CANCEL_CASE_CREATED',
        cancelCallStatus: 'sent_succeeded',
        payee: 'Dealer',
        calls: { cancel: 1 },
        cancelBody: { payeeDetails: absent },
    } as const
}

const unknown = {
    outcome: 'error',
    reasonCode: 'CANCEL_RESULT_UNKNOWN',
    cancelCallStatus: 'unknown',
    retryable: false,
    calls: { cancel: 1 },
} as const
const rejected = {
    outcome: 'cancel_failed',
    reasonCode: 'CANCEL_CASE_REJECTED',
    cancelCallStatus: 'sent_failed',
    calls: { cancel: 1 },
} as const
const cancelled = {
    outcome: 'cancelled',
    reasonCode: 'CANCEL_CASE_CREATED',
    cancelCallStatus: 'sent_succeeded',
    calls: { cancel: 1 },
} as const
const missingPayee = {
    outcome: 'error',
    reasonCode: 'MISSING_PAYEE_DATA',
    cancelCallStatus: 'not_sent',
    calls: { quote: 1, cancel: 0 },
} as const

export const rows: readonly CancellationCase[] = [
    // AC01 payee
    {
        id: 'TC-1.1',
        title: 'Non-TMCC lender pays the dealer',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5200-AC01-cancel-non-tmcc-lender-pays-the-dealer',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: {},
        expect: { payee: 'Dealer', outcome: 'cancelled' },
        rewritten: DEFAULT_LENDER,
    },
    {
        id: 'TC-1.2',
        title: 'TMCC-FIS payoff pays the customer',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: 'XR-5200-AC01-cancel-tmcc-fis-payoff-pays-the-customer',
        request: { cancelReason: 'Payoff' },
        tmis: {},
        expect: { payee: 'Customer', outcome: 'cancelled' },
    },
    {
        id: 'TC-1.3',
        title: 'TMCC-FIS other reason pays the lender',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5200-AC01-cancel-tmcc-fis-other-reason-pays-the-lender',
        request: { cancelReason: 'Repossession' },
        tmis: {},
        expect: { payee: 'Lender', outcome: 'cancelled' },
    },
    // AC02 payee details (AC03 is asserted inside these rows)
    {
        id: 'TC-2.1',
        title: 'Dealer payee details come from the request',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5200-AC02-cancel-dealer-payee-details-from-the-request',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: {},
        expect: {
            payee: 'Dealer',
            cancelBody: {
                payeeDetails: {
                    refundPayableTo: 'Selling Dealer',
                    isAddressUpdateRequired: false,
                    payeeName: 'PWT Dealer',
                    addressLine1: '2 Example Way',
                    addressLine2: '',
                    city: 'Example',
                    state: 'TX',
                    zip: '75002',
                },
            },
        },
        rewritten: `${DEFAULT_LENDER}; ${DEALER_DATA}`,
    },
    {
        id: 'TC-2.2',
        title: 'Customer payee name is first and last name',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5200-AC02-cancel-customer-payee-name-is-first-and-last',
        request: { cancelReason: 'Payoff' },
        tmis: {},
        expect: {
            payee: 'Customer',
            cancelBody: {
                payeeDetails: {
                    refundPayableTo: 'Customer',
                    isAddressUpdateRequired: true,
                    payeeName: 'PWT Sample',
                    addressLine1: '1 Example Way',
                    addressLine2: '',
                    city: 'Example',
                    state: 'TX',
                    zip: '75001',
                },
            },
        },
        rewritten:
            'customer payee details are the repository request data (PWT Sample, 1 Example Way, Example TX 75001)',
    },
    {
        id: 'TC-2.3',
        title: 'Lender payee details come from configuration',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5200-AC02-cancel-lender-payee-details-from-configuration',
        request: { cancelReason: 'Repossession' },
        tmis: {},
        expect: {
            payee: 'Lender',
            cancelBody: {
                payeeDetails: {
                    refundPayableTo: 'Lender',
                    isAddressUpdateRequired: true,
                    payeeName: 'Mazda Financial Services',
                    addressLine1: 'PO Box 330',
                    addressLine2: '',
                    city: 'Williamsville',
                    state: 'NY',
                    zip: '14231',
                },
            },
        },
    },
    {
        id: 'TC-2.4',
        title: 'Address line 2 is passed when present',
        purpose: 'regression',
        ac: 'AC02',
        legacy: 'XR-5200-AC02-cancel-address-line-2-is-passed-when-present',
        request: {
            lenderId: UNCONFIGURED_LENDER,
            dealer: { addressLine2: 'Suite 5' },
        },
        tmis: {},
        expect: { cancelBody: { payeeDetails: { addressLine2: 'Suite 5' } } },
        rewritten: DEFAULT_LENDER,
    },
    // AC04 payee data: only an incomplete customer or lender stops the cancel
    {
        id: 'TC-4.1',
        title: 'Dealer without a name is cancelled',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5200-AC04-cancel-dealer-without-name-is-missing-payee-data',
        request: { lenderId: UNCONFIGURED_LENDER, dealer: { name: DROP } },
        tmis: {},
        expect: dealerCancelled({ payeeName: undefined }),
        rewritten: `${DEFAULT_LENDER}; ${DEALER_UNCHECKED}`,
    },
    {
        id: 'TC-4.2',
        title: 'Dealer without address, city, or state is cancelled',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5200-AC04-cancel-dealer-without-address-city-state-or-zip-is-missing-payee-data',
        request: {
            lenderId: UNCONFIGURED_LENDER,
            dealer: { addressLine1: DROP },
        },
        tmis: {},
        expect: dealerCancelled({ addressLine1: undefined }),
        variants: [
            {
                label: 'without dealer.city',
                request: {
                    lenderId: UNCONFIGURED_LENDER,
                    dealer: { city: DROP },
                },
                expect: dealerCancelled({ city: undefined }),
            },
            {
                label: 'without dealer.state',
                request: {
                    lenderId: UNCONFIGURED_LENDER,
                    dealer: { state: DROP },
                },
                expect: dealerCancelled({ state: undefined }),
            },
            {
                // XR-5439: a dealer payee may have no ZIP; the cancel is sent without the key.
                label: 'without dealer.zipCode the cancel is sent without zip',
                request: {
                    lenderId: UNCONFIGURED_LENDER,
                    dealer: { zipCode: DROP },
                },
                expect: dealerCancelled({ zip: undefined }),
            },
        ],
        rewritten: `${DEFAULT_LENDER}; ${DEALER_UNCHECKED}`,
    },
    {
        id: 'TC-4.3',
        title: 'TMCC-FIS payoff customer without an address is missing payee data',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5200-AC04-cancel-tmcc-payoff-customer-without-address-is-missing-payee-data',
        request: { cancelReason: 'Payoff', customer: { addressLine1: DROP } },
        tmis: {},
        expect: missingPayee,
    },
    // AC05 payee on rejected and unknown answers
    {
        id: 'TC-5.1',
        title: 'Payee is set when the cancel is rejected',
        purpose: 'regression',
        ac: 'AC05',
        legacy: 'XR-5200-AC05-cancel-payee-is-set-when-the-cancel-is-rejected',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: { cancel: httpError(400, 'Synthetic rejection') },
        expect: { ...rejected, payee: 'Dealer' },
        rewritten: DEFAULT_LENDER,
    },
    {
        id: 'TC-5.2',
        title: 'Payee is set when the result is unknown',
        purpose: 'regression',
        ac: 'AC05',
        legacy: 'XR-5200-AC05-cancel-payee-is-set-when-the-result-is-unknown',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: { cancel: httpError(503, 'Synthetic service unavailable') },
        expect: { ...unknown, payee: 'Dealer' },
        rewritten: DEFAULT_LENDER,
    },
    // AC06 what reaches TMIS
    {
        id: 'TC-6.1',
        title: 'Cancel body carries the standard fields and the three additions',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5200-AC06-cancel-body-carries-the-standard-fields-and-the-three-additions',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: {},
        expect: {
            calls: { cancel: 1 },
            cancelBody: {
                vin: CASE_VIN,
                cancelDate: '2026-10-01',
                odometer: 40000,
                receivedDate: TODAY,
                caseNumber: '',
                userId: '',
                cancelReason: 'Account Paid In Full',
                agreementDetails: [
                    { agreementNumber: 'PWT00001', productType: 'VSA' },
                ],
                contactDetails: {
                    contactType: 'Lender',
                    contactName: 'FIS',
                    contactEmail: 'ersclsupport@smartclaimslender.com',
                },
                payeeDetails: { loanStatus: 'Lien Release Provided' },
            },
        },
        rewritten: `${DEFAULT_LENDER}; agreement PWT00001 replaces V00000001`,
    },
    {
        id: 'TC-6.2',
        title: 'Cancel reason is translated by UAP',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5200-AC06-cancel-reason-is-translated-by-uap',
        request: {
            lenderId: UNCONFIGURED_LENDER,
            cancelReason: 'Repossession',
        },
        tmis: {},
        expect: { cancelBody: { cancelReason: 'Repossession' } },
        variants: [
            ['Payoff', 'Account Paid In Full'],
            ['Total Loss', 'Total Loss'],
            ['Customer Request', 'Customer Request'],
            ['Other', 'Other'],
            ['Charge Off', 'Charge Off'],
            ['Abandon', 'Other'],
            ['Lien Loss', 'Other'],
        ].map(([reason, sent]) => ({
            label: `cancelReason ${reason} reaches TMIS as ${sent}`,
            request: { cancelReason: reason },
            expect: { cancelBody: { cancelReason: sent } },
        })),
        rewritten: DEFAULT_LENDER,
    },
    {
        id: 'TC-6.3',
        title: 'Cancel reason label overrides the reason',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5200-AC06-cancel-label-overrides-the-reason',
        request: {
            lenderId: UNCONFIGURED_LENDER,
            cancelReason: 'Payoff',
            cancelReasonLabel: 'Prepaid',
        },
        tmis: {},
        expect: { cancelBody: { cancelReason: 'Account Paid In Full' } },
        variants: [
            ['Probate', 'Probate/Customer Deceased/Trust'],
            ['Lender Own Label', 'Lender Own Label'],
        ].map(([label, sent]) => ({
            label: `label ${label} reaches TMIS as ${sent}`,
            request: { cancelReason: 'Repossession', cancelReasonLabel: label },
            expect: { cancelBody: { cancelReason: sent } },
        })),
        rewritten: DEFAULT_LENDER,
    },
    {
        id: 'TC-6.4',
        title: 'TMCC-FIS payoff with a Prepaid label still pays the customer',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5200-AC06-cancel-tmcc-payoff-with-prepaid-label-still-pays-the-customer',
        request: { cancelReason: 'Payoff', cancelReasonLabel: 'Prepaid' },
        tmis: {},
        expect: {
            payee: 'Customer',
            cancelBody: { payeeDetails: { refundPayableTo: 'Customer' } },
        },
    },
    {
        id: 'TC-6.5',
        title: 'Contact name is the TMCC-FIS channel',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5200-AC06-cancel-contact-name-is-the-tmcc-fis-channel',
        request: { cancelReason: 'Payoff' },
        tmis: {},
        expect: { cancelBody: { contactDetails: { contactName: 'TMCC-FIS' } } },
    },
    {
        id: 'TC-6.6',
        title: 'Label Lease Early Termination is translated',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        request: {
            cancelReason: 'Repossession',
            cancelReasonLabel: 'Lease Early Termination',
        },
        tmis: {},
        expect: {
            calls: { cancel: 1 },
            cancelBody: {
                cancelReason: 'Lease Early Termination/Voluntary Surrender',
            },
        },
    },
    {
        id: 'TC-6.7',
        title: 'Label Skip is translated',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        request: { cancelReason: 'Repossession', cancelReasonLabel: 'Skip' },
        tmis: {},
        expect: {
            calls: { cancel: 1 },
            cancelBody: { cancelReason: 'Skip Charge Off' },
        },
    },
    {
        id: 'TC-6.8',
        title: 'Label Fraud is translated',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        request: { cancelReason: 'Repossession', cancelReasonLabel: 'Fraud' },
        tmis: {},
        expect: {
            calls: { cancel: 1 },
            cancelBody: { cancelReason: 'Other' },
        },
    },
    // AC07 never retried
    {
        id: 'TC-7.1',
        title: 'Cancel is never retried',
        purpose: 'regression',
        ac: 'AC07',
        legacy: 'XR-5200-AC07-cancel-is-never-retried',
        tmis: { cancel: httpError(503, 'Synthetic service unavailable') },
        expect: unknown,
    },
    // AC08 reading the answer (n13, the late answer, is bespoke)
    {
        id: 'TC-8.1',
        title: 'Accepted cancel is cancelled',
        purpose: 'smoke',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-accepted-is-cancelled',
        tmis: { cancel: cancelAccepted('430005001') },
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            cancelCallStatus: 'sent_succeeded',
            refNumber: '430005001',
            calls: { cancel: 1 },
        },
    },
    {
        id: 'TC-8.2',
        title: 'TMIS 4xx is rejected',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-tmis-4xx-is-rejected',
        tmis: { cancel: httpError(400, 'Synthetic rejection') },
        expect: rejected,
    },
    {
        id: 'TC-8.3',
        title: 'success false is rejected',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-success-false-is-rejected',
        tmis: { cancel: reply({ success: false, errors: [] }) },
        expect: rejected,
    },
    {
        id: 'TC-8.4',
        title: 'Errors in a 200 answer are rejected',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-errors-in-a-200-is-rejected',
        tmis: {
            cancel: reply({
                errors: errorList(
                    'VPP0118',
                    'payeeDetails.payeeName is required'
                ),
            }),
        },
        expect: {
            ...rejected,
            messageIncludes: ['payeeDetails.payeeName is required'],
        },
    },
    {
        id: 'TC-8.5',
        title: 'Product Failed is rejected',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-product-failed-is-rejected',
        tmis: { cancel: cancelRejected() },
        expect: rejected,
    },
    {
        id: 'TC-8.6',
        title: 'Mixed product results are unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-mixed-products-is-unknown',
        tmis: { cancel: mixedProducts('430005006') },
        expect: unknown,
    },
    {
        id: 'TC-8.7',
        title: 'Empty body is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-empty-body-is-unknown',
        tmis: { cancel: raw('') },
        expect: unknown,
    },
    {
        id: 'TC-8.8',
        title: 'Unreadable body is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-unreadable-body-is-unknown',
        tmis: { cancel: raw('<html>not json</html>') },
        expect: unknown,
    },
    {
        id: 'TC-8.9',
        title: 'HTTP 408 is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-http-408-is-unknown',
        tmis: { cancel: httpError(408) },
        expect: unknown,
    },
    {
        id: 'TC-8.10',
        title: 'HTTP 429 is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-http-429-is-unknown',
        tmis: { cancel: httpError(429, 'Synthetic rate limit') },
        expect: unknown,
    },
    {
        id: 'TC-8.11',
        title: 'HTTP 500 is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-http-500-is-unknown',
        tmis: { cancel: httpError(500) },
        expect: unknown,
    },
    {
        id: 'TC-8.12',
        title: 'HTTP 503 is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-http-503-is-unknown',
        tmis: { cancel: httpError(503, 'Synthetic service unavailable') },
        expect: unknown,
    },
    {
        id: 'TC-8.14',
        title: 'Token failure is retry later',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-token-failure-is-retry-later',
        hook: 'token-fault-cancel',
        tmis: {},
        expect: {
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TOKEN_FAILURE',
            cancelCallStatus: 'not_sent',
            calls: { cancel: 0 },
        },
    },
    {
        id: 'TC-8.15',
        title: 'HTTP 500 with a TMIS error is unknown with its text',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        tmis: { cancel: reply({ errors: errorList('E1', 'Invalid') }, 500) },
        expect: {
            ...unknown,
            message: 'E1: Invalid',
            quote: { refundDue: '250.00' },
        },
    },
    {
        id: 'TC-8.16',
        title: 'SGI success alone is cancelled',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        tmis: {
            cancel: reply({
                success: true,
                errors: [],
                sgiResponse: {
                    status: 'Success',
                    refNumber: 'S1',
                    errors: [],
                    cancellationStatus: 'Pending',
                },
            }),
        },
        expect: {
            ...cancelled,
            refNumber: 'S1',
            messageIncludes: ['(Sgi) Cancellation Status=Pending'],
        },
    },
    {
        id: 'TC-8.17',
        title: 'Core Failed with SGI Success is unknown',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        tmis: {
            cancel: reply({
                success: true,
                errors: [],
                coreProductsResponse: {
                    status: 'Failed',
                    refNumber: '',
                    errors: errorList('VPP0040', 'Synthetic rejection'),
                },
                sgiResponse: {
                    status: 'Success',
                    refNumber: 'S1',
                    errors: [],
                    cancellationStatus: 'Pending',
                },
            }),
        },
        expect: unknown,
    },
    {
        id: 'TC-8.18',
        title: 'success true alone is cancelled without a reference',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        tmis: { cancel: reply({ success: true }) },
        expect: { ...cancelled, refNumber: '' },
    },
    // AC09 a rejected cancel keeps the quote
    {
        id: 'TC-9.1',
        title: 'Rejected cancel keeps the quote',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5200-AC09-cancel-rejected-keeps-the-quote',
        tmis: { cancel: httpError(400, 'Synthetic rejection') },
        expect: {
            ...rejected,
            quote: { refundDue: '250.00', cancelFee: '25.00' },
        },
    },
    // AC11 UAP's own answers
    {
        id: 'TC-11.1',
        title: 'UAP-made 4xx is UAP_ERROR and not sent',
        purpose: 'regression',
        ac: 'AC11',
        legacy: 'XR-5200-AC11-cancel-uap-made-4xx-is-uap-error-not-sent [injected]',
        hook: 'uap-reject-cancel',
        tmis: {},
        expect: {
            outcome: 'error',
            reasonCode: 'UAP_ERROR',
            cancelCallStatus: 'not_sent',
            calls: { cancel: 0 },
        },
    },
    {
        id: 'TC-11.2',
        title: 'UAP 422 is unknown',
        purpose: 'regression',
        ac: 'AC11',
        legacy: 'XR-5200-AC11-cancel-uap-422-is-unknown',
        tmis: { cancel: jsonNull() },
        expect: unknown,
    },
    {
        id: 'TC-11.3',
        title: 'TMIS 401 is an authentication failure and not sent',
        purpose: 'regression',
        ac: 'AC11',
        legacy: 'XR-5200-AC11-cancel-tmis-401-is-auth-failure-not-sent',
        tmis: { cancel: httpError(401, 'Token Authentication Failure') },
        expect: {
            outcome: 'error',
            reasonCode: 'PROVIDER_AUTH_FAILURE',
            cancelCallStatus: 'not_sent',
            calls: { cancel: 1 },
        },
    },
    // AC12 TMIS's text unchanged
    {
        id: 'TC-12.1',
        title: 'TMIS text is returned unchanged',
        purpose: 'regression',
        ac: 'AC12',
        legacy: 'XR-5200-AC12-cancel-tmis-text-is-returned-unchanged',
        tmis: {
            cancel: reply({
                success: false,
                errors: errorList('VPP0050', 'Synthetic cancel rejection text'),
            }),
        },
        expect: {
            outcome: 'cancel_failed',
            reasonCode: 'CANCEL_CASE_REJECTED',
            message: 'VPP0050: Synthetic cancel rejection text',
        },
    },
]
