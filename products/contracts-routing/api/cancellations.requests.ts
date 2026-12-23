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
    return context.post(cancellationUrl(), {
        data: payload,
        timeout: CANCELLATION_TIMEOUT_MS,
        headers: cancellationHeaders(correlationId, headers),
    })
}

export function cancellationUrl(): string {
    return routeUrl(
        'contracts-routing.api',
        'v1/product-contracts/cancellations'
    )
}

/** The headers `postCancellation` sends, besides the context's own (authorization). */
export function cancellationHeaders(
    correlationId: string | null,
    headers: Record<string, string | null> = {}
): Record<string, string> {
    const merged: Record<string, string | null> = {
        'X-Api-Provider': 'TMIS',
        ...(correlationId === null
            ? {}
            : { 'X-Correlation-ID': correlationId }),
        ...headers,
    }
    return Object.fromEntries(
        Object.entries(merged).filter(
            (entry): entry is [string, string] => entry[1] !== null
        )
    )
}
