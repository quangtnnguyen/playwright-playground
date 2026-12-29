import { cancelAccepted, httpError, slow } from '@simulator/tmis/replies'
import {
    CORRELATION,
    defineCaseTests,
    test,
} from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5200-cancel.cases'

defineCaseTests(sections, rows, suiteTags)

test.describe(
    '8. Reading the cancel answer — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5200',
        ],
    },
    () => {
        // The cancel answers after UAP's 7 s cancel timeout, so the business request takes about 9 s.
        test(
            'TC-8.13 — No answer within the cancel timeout is unknown',
            { tag: ['@regression', '@ac-08', '@timing'] },
            async ({ runCancellationCase }) => {
                test.setTimeout(60_000)
                await runCancellationCase({
                    id: 'TC-8.13',
                    title: 'No answer within the cancel timeout is unknown',
                    purpose: 'regression',
                    ac: 'AC08',
                    legacy: 'XR-5200-AC08-cancel-no-answer-is-unknown',
                    tmis: { cancel: slow(9_000, cancelAccepted('430005013')) },
                    expect: {
                        outcome: 'error',
                        reasonCode: 'CANCEL_RESULT_UNKNOWN',
                        cancelCallStatus: 'unknown',
                        retryable: false,
                        calls: { cancel: 1 },
                    },
                })
            }
        )
    }
)

test.describe(
    '10. Unknown results are logged — bespoke',
    {
        tag: [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
            '@cross-product',
            '@flow:cr-cancellation',
            '@xr-5200',
        ],
    },
    () => {
        test(
            'TC-10.1 — Unknown result logs the error entry',
            { tag: ['@regression', '@ac-10'] },
            async ({ runCancellationCase }) => {
                await runCancellationCase({
                    id: 'TC-10.1',
                    title: 'Unknown result logs the error entry',
                    purpose: 'regression',
                    ac: 'AC10',
                    legacy: 'XR-5200-AC10-cancel-unknown-logs-the-error-entry [local-log]',
                    request: { lenderId: '99999999999999999' },
                    tmis: {
                        cancel: httpError(500, 'Synthetic cancel server error'),
                    },
                    expect: {
                        outcome: 'error',
                        reasonCode: 'CANCEL_RESULT_UNKNOWN',
                        cancelCallStatus: 'unknown',
                        retryable: false,
                        payee: 'Dealer',
                        calls: { cancel: 1 },
                        logs: {
                            request: {
                                level: 'ERROR',
                                reason_code: 'CANCEL_RESULT_UNKNOWN',
                                correlation_id: CORRELATION,
                                product_type: 'VSC',
                                calculated_payee: 'Dealer',
                                vin: null,
                            },
                            uapCalls: ['search', 'quote', 'cancel'],
                        },
                    },
                    rewritten:
                        'legacy default lender 99999999999999999 is unconfigured; the row sets it explicitly because our default is TMCC-FIS',
                })
            }
        )
    }
)
