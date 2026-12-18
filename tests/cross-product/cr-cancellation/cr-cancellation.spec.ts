import { test as base } from '@fixtures'
import {
    activeWithRefund,
    notActive,
    providerError,
    refundBelowMinimum,
    type TmisScenario,
} from '@simulator/tmis/scenarios'
import {
    runCancellationCase,
    type CancellationExpected,
} from './cancellation-case'

const test = base.extend<{
    runCancellationCase: (
        builder: (vin: string) => TmisScenario,
        expected: CancellationExpected
    ) => Promise<void>
}>({
    runCancellationCase: async (
        {
            flowPreflight,
            liveRouteProbe,
            tmisScenario,
            tmisSimulator,
            correlationId,
            surfaceContext,
            skipStubMode,
            attachFlowEvidence,
        },
        use
    ) => {
        await use((builder, expected) =>
            runCancellationCase(
                {
                    flowPreflight,
                    liveRouteProbe,
                    tmisScenario,
                    tmisSimulator,
                    correlationId,
                    surfaceContext,
                    skipStubMode,
                    attachFlowEvidence,
                },
                builder,
                expected
            )
        )
    },
})

test.describe(
    '1. Cancellation outcomes — Contracts Routing cancellation',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
        ],
    },
    () => {
        test(
            'TC-1.1 — Active agreement is cancelled',
            { tag: '@smoke' },
            async ({ runCancellationCase }) => {
                await runCancellationCase(activeWithRefund, {
                    outcome: 'cancelled',
                    reasonCode: 'CANCEL_CASE_CREATED',
                    cancelCallStatus: 'sent_succeeded',
                    retryable: false,
                    operations: ['search', 'quote', 'cancel'],
                })
            }
        )
        test(
            'TC-1.2 — Non-active agreement is not cancelled',
            { tag: '@regression' },
            async ({ runCancellationCase }) => {
                await runCancellationCase(notActive, {
                    outcome: 'not_cancelled',
                    reasonCode: 'STATUS_NOT_ACTIVE',
                    cancelCallStatus: 'not_sent',
                    retryable: false,
                    operations: ['search', 'quote'],
                })
            }
        )
        test(
            'TC-1.3 — Refund below the minimum is not cancelled',
            { tag: '@regression' },
            async ({ runCancellationCase }) => {
                await runCancellationCase(refundBelowMinimum, {
                    outcome: 'not_cancelled',
                    reasonCode: 'REFUND_BELOW_MINIMUM',
                    cancelCallStatus: 'not_sent',
                    retryable: false,
                    operations: ['search', 'quote'],
                })
            }
        )
        test(
            'TC-1.4 — Temporary provider error is retryable',
            { tag: '@regression' },
            async ({ runCancellationCase }) => {
                await runCancellationCase(providerError, {
                    outcome: 'retry_later',
                    reasonCode: 'PROVIDER_TEMPORARY_ERROR',
                    cancelCallStatus: 'not_sent',
                    retryable: true,
                    operations: ['search'],
                })
            }
        )
    }
)
