import type { ProviderRoute } from '@simulator/provider-routes'

/** The one stub shared by every provider: anything not scripted is answered 501. */
export const FALLBACK_MAPPING_ID = 'c0010000-0000-4000-8000-000000000002'

export function fallbackMapping() {
    return {
        id: FALLBACK_MAPPING_ID,
        priority: 100,
        request: { method: 'ANY', urlPathPattern: '.*' },
        response: {
            status: 501,
            jsonBody: { error: 'not scripted' },
            headers: { 'Content-Type': 'application/json' },
        },
    }
}

/**
 * The gateway audits each token request by posting its format to WireMock; these stubs
 * answer that audit. Each provider needs its own pair of IDs.
 */
export function tokenMappings(
    route: ProviderRoute,
    ids: { form: string; json: string }
) {
    const audit = (id: string, format: 'form' | 'json') => ({
        id,
        priority: 5,
        request: {
            method: 'POST',
            urlPath: route.tokenPath,
            bodyPatterns: [
                {
                    matchesJsonPath: {
                        expression: '$.format',
                        equalTo: format,
                    },
                },
            ],
        },
        response: { status: 204 },
    })
    return [audit(ids.form, 'form'), audit(ids.json, 'json')]
}
