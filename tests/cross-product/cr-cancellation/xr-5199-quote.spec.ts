import { expect } from '@fixtures'
import {
    defineCaseTests,
    test,
} from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5199-quote.cases'

defineCaseTests(sections, rows, suiteTags)

test.describe(
    '4. Quote failures by tenant — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5199',
        ],
    },
    () => {
        test(
            'TC-4.29 — Token HTTP 503 is retry later',
            { tag: ['@regression', '@ac-04', '@hook'] },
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
                        id: 'TC-4.29',
                        title: 'Token HTTP 503 is retry later',
                        purpose: 'regression',
                        ac: 'AC04',
                        legacy: [],
                        hook: 'token-fault-quote',
                        tmis: {},
                        expect: {
                            outcome: 'retry_later',
                            reasonCode: 'PROVIDER_TOKEN_FAILURE',
                            cancelCallStatus: 'not_sent',
                            contract: { agreementNumber: 'PWT00001' },
                            quote: null,
                            calls: { search: 1, quote: 0, cancel: 0 },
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
