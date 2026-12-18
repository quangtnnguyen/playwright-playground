import { test, expect } from '@fixtures'
import { routeUrl } from '@config'
import { getProviders } from '@products/uap-standard-proxy/api'
import { assertJsonBody, assertStatus } from '@shared/assertions'
import { requireRealAuth } from '@shared/auth/auth-mode'
import { requireIdentity } from '@shared/auth/identities'

test.describe(
    '1. Availability and authentication — UAP configuration API smoke',
    { tag: ['@uap-standard-proxy', '@api', '@smoke'] },
    () => {
        test('TC-1.1 — Configuration API is healthy', async ({
            apiRequest,
        }) => {
            const response = await apiRequest.get(
                routeUrl('uap-standard-proxy.config-api', 'health')
            )
            assertStatus(response, 200)
            const body = await assertJsonBody<{ status: string }>(response)
            expect(body.status).toBe('Healthy')
        })

        test('TC-1.2 — Administrator can list providers', async ({
            surfaceContext,
        }) => {
            requireIdentity('uap-config-admin')
            const context = await surfaceContext(
                'uap-standard-proxy.config-api',
                { identity: 'uap-config-admin' }
            )
            expect(Array.isArray(await getProviders(context))).toBe(true)
        })

        test(
            'TC-1.3 — Provider list requires authentication',
            { tag: '@auth' },
            async ({ apiRequest }) => {
                requireRealAuth('uap-standard-proxy.config-api')
                const response = await apiRequest.get(
                    routeUrl('uap-standard-proxy.config-api', 'providers')
                )
                assertStatus(response, 401)
            }
        )
    }
)
