import {
    agreement,
    exact,
    found,
    httpError,
    refund,
} from '@simulator/tmis/replies'
import {
    CASE_VIN,
    type CancellationCase,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = [] as const

export const sections = { 1: 'Cancellation outcomes' } as const

export const rows: readonly CancellationCase[] = [
    {
        id: 'TC-1.1',
        title: 'Active agreement is cancelled',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        tmis: {},
        expect: {
            outcome: 'cancelled',
            reasonCode: 'CANCEL_CASE_CREATED',
            cancelCallStatus: 'sent_succeeded',
            retryable: false,
            refNumber: 'PWT-CANCEL',
            contract: {
                agreementNumber: 'PWT00001',
                status: 'Active',
                mappedStatus: 'Active',
            },
            quote: { refundDue: '250.00' },
            order: ['search', 'quote', 'cancel'],
            quoteBody: {
                vin: CASE_VIN,
                agreementCancelQuoteRequests: [
                    {
                        agreementNumber: 'PWT00001',
                        productType: 'VSA',
                        odometer: 40000,
                        cancelDate: '2026-10-01',
                    },
                ],
            },
            cancelBody: {
                vin: CASE_VIN,
                odometer: 40000,
                cancelDate: '2026-10-01',
                agreementDetails: [
                    { agreementNumber: 'PWT00001', productType: 'VSA' },
                ],
            },
        },
    },
    {
        id: 'TC-1.2',
        title: 'Non-active agreement is not cancelled',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: { firstPass: found(agreement({ status: 'Expired' })) },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'STATUS_NOT_ACTIVE',
            cancelCallStatus: 'not_sent',
            retryable: false,
            contract: { agreementNumber: 'PWT00001', mappedStatus: 'Expired' },
            quote: { refundDue: '250.00' },
            order: ['search', 'quote'],
        },
    },
    {
        id: 'TC-1.3',
        title: 'Refund below the minimum is not cancelled',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { quote: refund(exact('0.99')) },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'REFUND_BELOW_MINIMUM',
            cancelCallStatus: 'not_sent',
            retryable: false,
            contract: { agreementNumber: 'PWT00001', mappedStatus: 'Active' },
            quote: { refundDue: '0.99' },
            order: ['search', 'quote'],
        },
    },
    {
        id: 'TC-1.4',
        title: 'Temporary provider error is retryable',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: httpError(503, 'Synthetic service unavailable'),
            },
        },
        expect: {
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            cancelCallStatus: 'not_sent',
            retryable: true,
            contract: null,
            quote: null,
            order: ['search'],
        },
    },
]
