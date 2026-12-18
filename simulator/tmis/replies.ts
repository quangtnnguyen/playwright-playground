export interface TmisReply {
    status: number
    body: object
}

export function searchReply(vin: string, status = 'Active'): TmisReply {
    return {
        status: 200,
        body: {
            success: true,
            agreementsSearchResponses: [
                {
                    tenantId: 'T001',
                    source: 'INSURANCE HOST',
                    agreement: {
                        number: 'PWT00001',
                        productType: 'VSA',
                        status,
                        retailPrice: 1000,
                        effectiveDate: '2024-01-15',
                        purchaseDate: '2024-01-15',
                        expirationDate: '2029-01-15',
                        tenantId: 'T001',
                    },
                    customer: { name: 'PWT Sample' },
                    plan: { term: '60' },
                    dealer: { number: 'PWT-DEALER' },
                    vehicle: { vin },
                },
            ],
            errors: [],
        },
    }
}

export function emptySearchReply(): TmisReply {
    return {
        status: 200,
        body: { success: true, agreementsSearchResponses: [], errors: [] },
    }
}

export function quoteReply(refund = 100): TmisReply {
    return {
        status: 200,
        body: {
            success: true,
            agreementCancelQuoteResponses: [
                {
                    agreementNumber: 'PWT00001',
                    agreementStatus: 'Active',
                    cancelDate: '2026-10-01',
                    source: 'Core',
                    totalCustomerRefund: refund,
                    customerRefundAmount: refund,
                    cancelFee: 0,
                    refundPercentage: 10,
                    dealerProfitRefundAmount: 0,
                    adminPortionAmount: 0,
                    zeroRefundReason: null,
                },
            ],
            errors: [],
        },
    }
}

export function cancelReply(): TmisReply {
    return {
        status: 200,
        body: {
            success: true,
            errors: [],
            coreProductsResponse: {
                status: 'Success',
                refNumber: 'PWT-CANCEL',
                errors: [],
            },
        },
    }
}

export function errorReply(status = 503): TmisReply {
    return {
        status,
        body: {
            success: false,
            agreementsSearchResponses: [],
            errors: [
                { code: String(status), message: 'Synthetic provider error' },
            ],
        },
    }
}
