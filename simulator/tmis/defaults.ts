export const TOKEN_MAPPING_ID = 'c0010000-0000-4000-8000-000000000001'
export const FALLBACK_MAPPING_ID = 'c0010000-0000-4000-8000-000000000002'
export const JSON_TOKEN_MAPPING_ID = 'c0010000-0000-4000-8000-000000000003'

export function defaultMappings() {
    return [
        {
            id: TOKEN_MAPPING_ID,
            priority: 5,
            request: {
                method: 'POST',
                urlPath: '/tmis-token',
                bodyPatterns: [
                    {
                        matchesJsonPath: {
                            expression: '$.format',
                            equalTo: 'form',
                        },
                    },
                ],
            },
            response: { status: 204 },
        },
        {
            id: JSON_TOKEN_MAPPING_ID,
            priority: 5,
            request: {
                method: 'POST',
                urlPath: '/tmis-token',
                bodyPatterns: [
                    {
                        matchesJsonPath: {
                            expression: '$.format',
                            equalTo: 'json',
                        },
                    },
                ],
            },
            response: { status: 204 },
        },
        {
            id: FALLBACK_MAPPING_ID,
            priority: 100,
            request: { method: 'ANY', urlPathPattern: '.*' },
            response: {
                status: 501,
                jsonBody: { error: 'not scripted' },
                headers: { 'Content-Type': 'application/json' },
            },
        },
    ]
}
