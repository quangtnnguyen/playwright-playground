import { expect } from '@fixtures'
import {
    defineCaseTests,
    test,
} from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5198-search.cases'

defineCaseTests(sections, rows, suiteTags)

test.describe(
    '10. Errors — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5198',
        ],
    },
    () => {
        test(
            'TC-10.5 — Token HTTP 503 is retry later',
            { tag: ['@regression', '@ac-10', '@hook'] },
            async ({
                flowPreflight,
                liveRouteProbe,
                requireCasePrerequisite,
                tmisSimulator,
                runCancellationCase,
            }) => {
                // P8 expects the listener's usual 401, so it is checked before the switch.
                await flowPreflight('cr-cancellation')
                await liveRouteProbe()
                await requireCasePrerequisite('P8', { tokenFault: true })
                let served: number
                await tmisSimulator.setTokenFault(503)
                try {
                    await runCancellationCase({
                        id: 'TC-10.5',
                        title: 'Token HTTP 503 is retry later',
                        purpose: 'regression',
                        ac: 'AC10',
                        legacy: [],
                        hook: 'token-fault-search',
                        tmis: {},
                        expect: {
                            outcome: 'retry_later',
                            reasonCode: 'PROVIDER_TOKEN_FAILURE',
                            cancelCallStatus: 'not_sent',
                            contract: null,
                            quote: null,
                            calls: { search: 0, quote: 0, cancel: 0 },
                        },
                    })
                } finally {
                    served = await tmisSimulator.setTokenFault(401)
                }
                expect(
                    served,
                    'token requests answered with 503'
                ).toBeGreaterThan(0)
            }
        )
    }
)
