import { test, expect } from '@fixtures'
import { routeUrl } from '@config'
import { getTransformers } from '@products/transformer/api'
import { assertJsonBody, assertStatus } from '@shared/assertions'
import { requireRealAuth } from '@shared/auth/auth-mode'
import { requireIdentity } from '@shared/auth/identities'

test.describe(
    '1. Availability and authentication — Transformer API smoke',
    { tag: ['@transformer', '@api', '@smoke'] },
    () => {
        test('TC-1.1 — Transformer API is healthy', async ({
            transformerApiRequest,
        }) => {
            const response = await transformerApiRequest.get(
                routeUrl('transformer.api', 'health')
            )
            assertStatus(response, 200)
            const body = await assertJsonBody<{ status: string }>(response)
            expect(body.status).toBe('Healthy')
        })

        test('TC-1.2 — Administrator can list transformers', async ({
            surfaceContext,
        }) => {
            requireIdentity('transformer-admin')
            const context = await surfaceContext('transformer.api', {
                identity: 'transformer-admin',
            })
            const result = await getTransformers(context)
            expect(Array.isArray(result.items)).toBe(true)
        })

        test(
            'TC-1.3 — Transformer list requires authentication',
            { tag: '@auth' },
            async ({ transformerApiRequest }) => {
                requireRealAuth('transformer.api')
                const response = await transformerApiRequest.get(
                    routeUrl('transformer.api', 'configs')
                )
                assertStatus(response, 401)
            }
        )
    }
)
