import type { APIRequestContext, APIResponse } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import type { CancellationRequest } from './cancellations.types'

export async function postCancellation(
    context: APIRequestContext,
    payload: CancellationRequest,
    correlationId: string
): Promise<APIResponse> {
    assertDataChangesAllowed()
    return context.post(
        routeUrl('contracts-routing.api', 'v1/product-contracts/cancellations'),
        {
            data: payload,
            headers: {
                'X-Api-Provider': 'TMIS',
                'X-Correlation-ID': correlationId,
            },
        }
    )
}
