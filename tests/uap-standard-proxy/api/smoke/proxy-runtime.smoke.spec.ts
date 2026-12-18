import { test, expect } from '@fixtures'
import { routeUrl } from '@config'
import { searchTmis } from '@products/uap-standard-proxy/api'
import { assertJsonBody, assertStatus } from '@shared/assertions'
import { requireRealAuth } from '@shared/auth/auth-mode'
import { requireIdentity } from '@shared/auth/identities'
import { syntheticVin } from '@shared/ids'
import { emptySearch } from '@simulator/tmis/scenarios'

test.describe(
    '1. Availability and authentication — UAP proxy runtime smoke',
    { tag: ['@uap-standard-proxy', '@api', '@smoke'] },
    () => {
        test('TC-1.1 — Proxy runtime is healthy', async ({
            surfaceContext,
        }) => {
            const context = await surfaceContext(
                'uap-standard-proxy.proxy-runtime'
            )
            const response = await context.get(
                routeUrl('uap-standard-proxy.proxy-runtime', 'health')
            )
            assertStatus(response, 200)
            const body = await assertJsonBody<{ status: string }>(response)
            expect(body.status).toBe('Healthy')
        })

        test('TC-1.2 — Integrator can search through TMIS', async ({
            surfaceContext,
            requireSimulator,
            liveRouteProbe,
            tmisScenario,
            tmisSimulator,
            correlationId,
        }) => {
            requireIdentity('uap-integrator-contracts-routing')
            await requireSimulator()
            await liveRouteProbe()
            const scenario = await tmisScenario(emptySearch)
            const context = await surfaceContext(
                'uap-standard-proxy.proxy-runtime',
                {
                    identity: 'uap-integrator-contracts-routing',
                }
            )
            const response = await searchTmis(
                context,
                { vin: scenario.vin, coreSystems: '' },
                correlationId
            )
            assertStatus(response, 200)
            const body = await assertJsonBody<{ contracts: unknown[] }>(
                response
            )
            expect(Array.isArray(body.contracts)).toBe(true)
            await expect
                .poll(
                    async () =>
                        (await tmisSimulator.calls(scenario.vin)).filter(
                            (call) => call.operation === 'search'
                        ).length
                )
                .toBe(1)
        })

        test(
            'TC-1.3 — TMIS search requires authentication',
            { tag: '@auth' },
            async ({ surfaceContext }) => {
                requireRealAuth('uap-standard-proxy.proxy-runtime')
                const context = await surfaceContext(
                    'uap-standard-proxy.proxy-runtime'
                )
                const response = await searchTmis(context, {
                    vin: syntheticVin(),
                    coreSystems: '',
                })
                assertStatus(response, 401)
            }
        )
    }
)
