export interface TmisSearchRequest {
    vin: string
    coreSystems?: string
    providerId?: string
    lenderId?: string
    contractId?: string
}

export interface TmisSearchResponse {
    contracts: Array<{
        agreementNumber: string | null
        productType: string | null
        status: string | null
        saleDate: string | null
        retailCost: number | null
    }>
    contractErrors?: Array<{
        errorCode: string
        errorDescription: string
    }> | null
}
