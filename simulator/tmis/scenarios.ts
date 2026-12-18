import {
    cancelReply,
    emptySearchReply,
    errorReply,
    quoteReply,
    searchReply,
    type TmisReply,
} from './replies'

export interface TmisScenario {
    vin: string
    search: { firstPass: TmisReply; secondPass?: TmisReply }
    quote?: TmisReply
    cancel?: TmisReply
}

export function activeWithRefund(
    vin: string,
    options: { refund?: number } = {}
): TmisScenario {
    return {
        vin,
        search: { firstPass: searchReply(vin) },
        quote: quoteReply(options.refund ?? 100),
        cancel: cancelReply(),
    }
}

export function notActive(
    vin: string,
    options: { status?: string } = {}
): TmisScenario {
    return {
        vin,
        search: { firstPass: searchReply(vin, options.status ?? 'Expired') },
        quote: quoteReply(),
    }
}

export function refundBelowMinimum(vin: string): TmisScenario {
    return {
        vin,
        search: { firstPass: searchReply(vin) },
        quote: quoteReply(0.99),
    }
}

export function providerError(
    vin: string,
    options: { status?: number } = {}
): TmisScenario {
    return { vin, search: { firstPass: errorReply(options.status ?? 503) } }
}

export function emptySearch(vin: string): TmisScenario {
    return {
        vin,
        search: {
            firstPass: emptySearchReply(),
            secondPass: emptySearchReply(),
        },
    }
}
