import { test, expect } from '@fixtures'
import {
    getLocalConfig,
    postCancellation,
    type CancellationResponse,
} from '@products/contracts-routing/api'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import { assertStatus } from '@shared/assertions'
import { requireRealAuth } from '@shared/auth/auth-mode'
import { syntheticVin } from '@shared/ids'
import { agreement, found } from '@simulator/tmis/replies'
import { scenarioFor } from '@simulator/tmis/scenarios'

test.describe(
    '1. Availability and authentication — Contracts Routing API smoke',
    { tag: ['@contracts-routing', '@api', '@smoke'] },
    () => {
        test('TC-1.1 — Local configuration is available', async ({
            surfaceContext,
        }) => {
            const context = await surfaceContext('contracts-routing.api')
            const result = await getLocalConfig(context)
            expect(Array.isArray(result.items)).toBe(true)
        })

        test('TC-1.2 — Non-active agreement is not cancelled', async ({
            surfaceContext,
            flowPreflight,
            requireSimulator,
            liveRouteProbe,
            tmisScenario,
            correlationId,
            skipStubMode,
        }) => {
            await flowPreflight('cr-cancellation')
            await requireSimulator()
            await liveRouteProbe()
            const scenario = await tmisScenario((vin) =>
                scenarioFor(vin, {
                    search: {
                        firstPass: found(agreement({ status: 'Expired' })),
                    },
                })
            )
            const context = await surfaceContext('contracts-routing.api', {
                correlationId,
            })
            const response = await postCancellation(
                context,
                cancellationRequest(scenario.vin),
                correlationId
            )
            assertStatus(response, 200)
            const body = (await response.json()) as CancellationResponse
            skipStubMode(body)
            expect(body).toMatchObject({
                outcome: 'not_cancelled',
                reasonCode: 'STATUS_NOT_ACTIVE',
                cancelCallStatus: 'not_sent',
                retryable: false,
                correlationId,
            })
        })

        test(
            'TC-1.3 — Cancellation requires authentication',
            { tag: '@auth' },
            async ({ surfaceContext, correlationId }) => {
                requireRealAuth('contracts-routing.api')
                const context = await surfaceContext('contracts-routing.api')
                const response = await postCancellation(
                    context,
                    cancellationRequest(syntheticVin()),
                    correlationId
                )
                assertStatus(response, 401)
            }
        )
    }
)
