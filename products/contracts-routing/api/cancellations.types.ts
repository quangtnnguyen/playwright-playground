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
    calculatedPayee: 'Customer' | 'Lender' | 'Dealer' | null
    refNumber: string | null
}

/** One failure of a `General.Validation` body, in the shape of UAP's own entries (OpenAPI v1.17). */
export interface CancellationErrorEntry {
    errorCode: string
    errorDescription: string
}

export interface CancellationError {
    type: string
    title: string
    status: number
    detail: string | null
    errors: CancellationErrorEntry[] | null
}

/** Contracts Routing's problem titles (OpenAPI v1.14: no `Provider.Unsupported`). */
export type CancellationErrorTitle =
    | 'General.Validation'
    | 'Caller.Unauthorized'
    | 'Caller.Forbidden'
    | 'Provider.NotFound'
    | 'General.NotFound'
    | 'General.Unexpected'

interface LocalLogBase {
    level: string
    message: string
    timestamp: string
    correlation_id: string
}

/** One structured row of `GET /__local/logs` (local stack only). */
export type LocalLogEntry =
    | (LocalLogBase & {
          message: 'cancellation_request'
          vin: string | null
          agreement_number: string | null
          product_type: string | null
          outcome: CancellationResponse['outcome']
          reason_code: string
          cancel_call_status: CancellationResponse['cancelCallStatus']
          calculated_payee: 'Customer' | 'Lender' | 'Dealer' | null
          refund_due: string | null
          cancel_fee: string | null
          http_status: number
      })
    | (LocalLogBase & {
          message: 'uap_call'
          operation: 'search' | 'quote' | 'cancel'
          http_status: number | null
          duration_ms: number
          result: string
      })
    | (LocalLogBase & { message: string; [field: string]: unknown })
