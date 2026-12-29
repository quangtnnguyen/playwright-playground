import type { CancellationRequest } from '@products/contracts-routing/api/cancellations.types'

export function cancellationRequest(vin: string): CancellationRequest {
    return {
        providerId: '14868882622884533813',
        lenderId: '28894464156139754',
        contractId: `pwt-${vin}`,
        vin,
        productType: 'VSC',
        retailCost: '1000.00',
        contractDate: '2024-01-15',
        customer: {
            firstName: 'PWT',
            lastName: 'Sample',
            addressLine1: '1 Example Way',
            city: 'Example',
            state: 'TX',
            zipCode: '75001',
        },
        dealer: {
            name: 'PWT Dealer',
            addressLine1: '2 Example Way',
            city: 'Example',
            state: 'TX',
            zipCode: '75002',
        },
        lenderCancelDate: '2026-10-01',
        cancelOdometer: '40000',
        cancelReason: 'Payoff',
        cancelReasonLabel: null,
    }
}
