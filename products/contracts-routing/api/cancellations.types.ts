export interface CancellationParty {
    firstName?: string | null
    lastName?: string | null
    name?: string | null
    addressLine1?: string | null
    addressLine2?: string | null
    city?: string | null
    state?: string | null
    zipCode?: string | null
}

export interface CancellationRequest {
    providerId: string
    lenderId: string
    contractId?: string | null
    vin: string
    productType: string
    retailCost: string | null
    contractDate: string | null
    customer: CancellationParty
    dealer: CancellationParty
    lenderCancelDate: string
    cancelOdometer: string | null
    cancelReason: string
    cancelReasonLabel?: string | null
}

export interface CancellationResponse {
    correlationId: string
    vin: string
    productType: string
    outcome:
        | 'cancelled'
        | 'not_cancelled'
        | 'retry_later'
        | 'search_failed'
        | 'cancel_failed'
        | 'error'
    reasonCode: string
    cancelCallStatus: 'not_sent' | 'sent_succeeded' | 'sent_failed' | 'unknown'
    retryable: boolean
    message: string | null
    contract: Record<string, unknown> | null
    quote: Record<string, unknown> | null
    calculatedPayee: Record<string, unknown> | null
    refNumber: string | null
}

export interface CancellationError {
    type: string
    title: string
    status: number
    detail: string | null
    errors: Record<string, string[]> | null
}
