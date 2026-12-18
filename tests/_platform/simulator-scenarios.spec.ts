import { test, expect } from '@fixtures'
import { defaultMappings } from '@simulator/tmis/defaults'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import { syntheticVin } from '@shared/ids'
import {
    activeWithRefund,
    emptySearch,
    notActive,
    providerError,
    refundBelowMinimum,
} from '@simulator/tmis/scenarios'

test('default mappings contain no token or credential values', () => {
    const mappings = JSON.stringify(defaultMappings())
    expect(mappings).not.toContain('client_secret')
    expect(mappings).not.toContain('mock-secret')
    expect(mappings).not.toContain('mock-tmis-token')
})

test('scenarios stop at the intended provider hop', () => {
    const vin = 'PWT12345678901234'
    const happy = activeWithRefund(vin)
    expect(happy.quote).toBeDefined()
    expect(happy.cancel).toBeDefined()
    const expired = notActive(vin)
    expect(expired.quote).toBeDefined()
    expect(expired.cancel).toBeUndefined()
    const below = refundBelowMinimum(vin)
    expect(below.cancel).toBeUndefined()
    expect(
        (
            below.quote!.body as {
                agreementCancelQuoteResponses: Array<{
                    totalCustomerRefund: number
                }>
            }
        ).agreementCancelQuoteResponses[0].totalCustomerRefund
    ).toBe(0.99)
    expect(providerError(vin).search.firstPass.status).toBe(503)
    expect(emptySearch(vin).search.secondPass).toBeDefined()
})

test('synthetic VINs and cancellation requests match simulator agreements', () => {
    const vins = new Set(Array.from({ length: 1000 }, () => syntheticVin()))
    expect(vins.size).toBe(1000)
    for (const vin of vins) expect(vin).toMatch(/^PWT[A-Z0-9]{14}$/)
    const vin = [...vins][0]
    const request = cancellationRequest(vin)
    const body = activeWithRefund(vin).search.firstPass.body as {
        agreementsSearchResponses: Array<{
            agreement: { effectiveDate: string; retailPrice: number }
            customer: { name: string }
            vehicle: { vin: string }
        }>
    }
    const match = body.agreementsSearchResponses[0]
    expect(match.vehicle.vin).toBe(request.vin)
    expect(match.agreement.effectiveDate).toBe(request.contractDate)
    expect(match.agreement.retailPrice).toBe(Number(request.retailCost))
    expect(match.customer.name).toBe(
        `${request.customer.firstName} ${request.customer.lastName}`
    )
})
