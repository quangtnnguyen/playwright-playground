import { test, expect } from '@fixtures'
import { defaultMappings } from '@simulator/tmis/defaults'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import { syntheticVin } from '@shared/ids'
import {
    agreement,
    cancelAccepted,
    cancellation,
    cancelRejected,
    exact,
    found,
    httpError,
    mixedProducts,
    noAgreements,
    notFound,
    quote,
    quoteFailed,
    refund,
    searchFailed,
    slow,
    zeroRefund,
    type TmisReply,
} from '@simulator/tmis/replies'
import { emptySearch, happyPath, scenarioFor } from '@simulator/tmis/scenarios'

function body(reply: TmisReply | undefined): Record<string, any> {
    if (!reply || reply.kind !== 'json' || !reply.body)
        throw new Error('expected a JSON reply')
    return reply.body as Record<string, any>
}

// The keys ER's TMIS classes read (legacy mock-contract checks).
const AGREEMENT_KEYS = [
    'tenantId',
    'agreement',
    'customer',
    'plan',
    'dealer',
    'vehicle',
]
const AGREEMENT_FIELDS = [
    'number',
    'productType',
    'effectiveDate',
    'purchaseDate',
    'expirationDate',
    'status',
    'retailPrice',
    'tenantId',
]
const QUOTE_KEYS = [
    'agreementNumber',
    'agreementStatus',
    'cancelDate',
    'source',
    'totalCustomerRefund',
    'customerRefundAmount',
    'cancelFee',
    'refundPercentage',
    'adminPortionAmount',
    'dealerProfitRefundAmount',
    'zeroRefundReason',
]
const CANCELLATION_KEYS = [
    'cancellationEffectiveDate',
    'customerQuotedRefundAmount',
    'customerRefundAmount',
    'processFeeAmount',
    'cancellationMileage',
    'dealerRefundAmount',
]

test('default mappings contain no token or credential values', () => {
    const mappings = JSON.stringify(defaultMappings())
    expect(mappings).not.toContain('client_secret')
    expect(mappings).not.toContain('mock-secret')
    expect(mappings).not.toContain('mock-tmis-token')
})

test('happyPath merges with what a case states', () => {
    const vin = 'PWT12345678901234'
    const happy = scenarioFor(vin)
    expect(happy).toEqual({ vin, ...happyPath() })
    expect(happy.search.secondPass).toBeUndefined()

    const same = scenarioFor(vin, {
        search: { firstPass: noAgreements(), secondPass: 'same' },
    })
    expect(same.search.secondPass).toBe(same.search.firstPass)
    expect(same.quote).toEqual(happyPath().quote)

    const perPass = scenarioFor(vin, {
        search: { firstPass: notFound(), secondPass: found(agreement()) },
        quote: 'none',
        cancel: httpError(503, 'Synthetic service unavailable'),
    })
    expect(body(perPass.search.firstPass).errors[0].code).toBe('VPP0016')
    expect(body(perPass.search.secondPass).success).toBe(true)
    expect(perPass.quote).toBeUndefined()
    expect(perPass.cancel).toMatchObject({ status: 503 })

    expect(scenarioFor(vin, { cancel: 'none' }).cancel).toBeUndefined()
    expect(emptySearch(vin).search.secondPass).toBeDefined()
    expect(emptySearch(vin).quote).toBeUndefined()
})

test('named replies carry every key ER reads', () => {
    const search = body(found(agreement()))
    expect(search).toEqual(
        expect.objectContaining({ success: true, errors: [] })
    )
    const item = search.agreementsSearchResponses[0]
    expect(Object.keys(item)).toEqual(expect.arrayContaining(AGREEMENT_KEYS))
    expect(Object.keys(item.agreement)).toEqual(
        expect.arrayContaining(AGREEMENT_FIELDS)
    )
    expect(item.agreement.retailPrice).toEqual(expect.any(Number))
    for (const key of ['effectiveDate', 'purchaseDate', 'expirationDate'])
        expect(item.agreement[key]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(item.customer.name).toEqual(expect.any(String))
    expect(item.plan.term).toEqual(expect.any(String))
    expect(item.dealer.number).toEqual(expect.any(String))

    const cancelled = body(
        found(
            agreement({
                status: 'Cancelled',
                cancellationDetails: cancellation(),
            })
        )
    ).agreementsSearchResponses[0].cancellationDetails
    expect(Object.keys(cancelled)).toEqual(
        expect.arrayContaining(CANCELLATION_KEYS)
    )

    const removed = body(found(agreement({ retailPrice: undefined })))
    expect(
        JSON.parse(JSON.stringify(removed)).agreementsSearchResponses[0]
            .agreement
    ).not.toHaveProperty('retailPrice')

    expect(body(notFound())).toEqual({
        errors: [{ code: 'VPP0016', message: 'Agreement not found.' }],
    })
    expect(body(noAgreements())).toEqual({
        success: true,
        agreementsSearchResponses: [],
        errors: [],
    })
    expect(body(searchFailed())).toEqual({ success: false, errors: [] })

    for (const reply of [quote(), refund(exact('0.50')), zeroRefund()]) {
        const quoted = body(reply).agreementCancelQuoteResponses[0]
        expect(Object.keys(quoted)).toEqual(expect.arrayContaining(QUOTE_KEYS))
        expect(body(reply)).toMatchObject({ success: true, errors: [] })
    }
    expect(body(quoteFailed('400', 'contract is not inforce'))).toEqual({
        success: false,
        errors: [{ code: '400', message: 'contract is not inforce' }],
    })

    expect(body(cancelAccepted())).toEqual({
        success: true,
        errors: [],
        coreProductsResponse: {
            status: 'Success',
            refNumber: 'PWT-CANCEL',
            errors: [],
        },
    })
    expect(body(cancelRejected()).coreProductsResponse).toMatchObject({
        status: 'Failed',
        errors: [expect.objectContaining({ code: expect.any(String) })],
    })
    expect(Object.keys(body(mixedProducts()).sgiResponse)).toEqual(
        expect.arrayContaining([
            'status',
            'refNumber',
            'cancellationStatus',
            'errors',
        ])
    )
    expect(body(httpError(500))).toEqual({ errors: [] })
    expect(() => slow(20_001, quote())).toThrow()
    expect(() => exact('25,0')).toThrow()
})

test('synthetic VINs and cancellation requests match the default agreement', () => {
    const vins = new Set(Array.from({ length: 1000 }, () => syntheticVin()))
    expect(vins.size).toBe(1000)
    for (const vin of vins) expect(vin).toMatch(/^PWT[A-Z0-9]{14}$/)
    const request = cancellationRequest([...vins][0])
    const match = body(happyPath().search.firstPass)
        .agreementsSearchResponses[0]
    expect(match.agreement.effectiveDate).toBe(request.contractDate)
    expect(match.agreement.retailPrice).toBe(Number(request.retailCost))
    expect(match.customer.name).toBe(
        `${request.customer.firstName} ${request.customer.lastName}`
    )
})
