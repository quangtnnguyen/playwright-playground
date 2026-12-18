import type { APIRequestContext, APIResponse } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import type { CancellationRequest } from './cancellations.types'

/** Above the flow's 29 s time budget, so a slow but valid answer is not cut off by `actionTimeout`. */
const CANCELLATION_TIMEOUT_MS = 45_000

/**
 * POST a cancellation. `correlationId: null` sends no X-Correlation-ID; `headers` overrides the
 * defaults, and a `null` value omits that header.
 */
export async function postCancellation(
    context: APIRequestContext,
    payload: CancellationRequest | Record<string, unknown>,
    correlationId: string | null,
    headers: Record<string, string | null> = {}
): Promise<APIResponse> {
    assertDataChangesAllowed()
    const merged: Record<string, string | null> = {
        'X-Api-Provider': 'TMIS',
        ...(correlationId === null
            ? {}
            : { 'X-Correlation-ID': correlationId }),
        ...headers,
    }
    return context.post(
        routeUrl('contracts-routing.api', 'v1/product-contracts/cancellations'),
        {
            data: payload,
            timeout: CANCELLATION_TIMEOUT_MS,
            headers: Object.fromEntries(
                Object.entries(merged).filter(
                    (entry): entry is [string, string] => entry[1] !== null
                )
            ),
        }
    )
}
