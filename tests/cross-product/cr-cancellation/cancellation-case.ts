import { expect } from '@fixtures'
import { assertStatus } from '@shared/assertions'
import { redactEvidence } from '@shared/reporting/redact'
import {
    getLocalLogs,
    postCancellation,
    type CancellationResponse,
} from '@products/contracts-routing/api'
import { cancellationRequest } from '@products/contracts-routing/data/cancellation-request.builder'
import type { APIRequestContext } from '@playwright/test'
import type { FlowId } from '@relationships/map'
import type {
    ProviderSimulator,
    RecordedCall,
    RegisteredScenario,
} from '@simulator/provider-simulator'
import type { TmisScenario } from '@simulator/tmis/scenarios'

export interface CancellationCaseFixtures {
    flowPreflight: (flow: FlowId) => Promise<void>
    liveRouteProbe: () => Promise<void>
    tmisScenario: (
        builder: (vin: string) => TmisScenario
    ) => Promise<RegisteredScenario>
    tmisSimulator: ProviderSimulator
    correlationId: string
    surfaceContext: (
        surface: 'contracts-routing.api',
        options?: { correlationId?: string }
    ) => Promise<APIRequestContext>
    skipStubMode: (body: { reasonCode?: string }) => void
    attachFlowEvidence: (evidence: {
        response: unknown
        logs: unknown
        calls: RecordedCall[]
        hop: string
        correlationId: string
    }) => Promise<string>
}

export interface CancellationExpected {
    outcome: CancellationResponse['outcome']
    reasonCode: string
    cancelCallStatus: CancellationResponse['cancelCallStatus']
    retryable: boolean
    operations: RecordedCall['operation'][]
}

export function assertTransformationEvidence(
    scenario: TmisScenario,
    response: CancellationResponse,
    calls: RecordedCall[]
): void {
    const request = cancellationRequest(scenario.vin)
    const search = scenario.search.firstPass.body as {
        agreementsSearchResponses?: Array<{
            agreement?: {
                number?: string
                status?: string
                productType?: string
            }
        }>
    }
    const agreement = search.agreementsSearchResponses?.[0]?.agreement
    expect(response.vin).toBe(scenario.vin)
    if (agreement) {
        expect(response.contract).toMatchObject({
            agreementNumber: agreement.number,
            status: agreement.status,
            ...(agreement.status === 'Active' || agreement.status === 'Expired'
                ? { mappedStatus: agreement.status }
                : {}),
        })
    } else if (scenario.search.firstPass.status !== 200) {
        expect(response.contract).toBeNull()
        expect(response.quote).toBeNull()
    }
    const quote = scenario.quote?.body as
        | {
              agreementCancelQuoteResponses?: Array<{
                  source?: string
                  totalCustomerRefund?: number
                  customerRefundAmount?: number
              }>
          }
        | undefined
    const quoted = quote?.agreementCancelQuoteResponses?.[0]
    const refund =
        quoted?.source === 'Core'
            ? quoted.totalCustomerRefund
            : quoted?.source === 'StoneEagle'
              ? quoted.customerRefundAmount
              : undefined
    if (refund !== undefined) {
        expect(response.quote).toMatchObject({ refundDue: refund.toFixed(2) })
    }
    const cancel = scenario.cancel?.body as
        | { coreProductsResponse?: { refNumber?: string } }
        | undefined
    if (cancel?.coreProductsResponse?.refNumber) {
        expect(response.refNumber).toBe(cancel.coreProductsResponse.refNumber)
    }
    for (const call of calls) {
        if (call.operation === 'search') {
            expect(call.body).toMatchObject({ vin: scenario.vin })
            expect(['', 'Y']).toContain(
                (call.body as { coreSystems?: string }).coreSystems
            )
        } else if (call.operation === 'quote') {
            expect(call.body).toMatchObject({
                vin: scenario.vin,
                agreementCancelQuoteRequests: expect.arrayContaining([
                    expect.objectContaining({
                        agreementNumber: agreement?.number,
                        productType: agreement?.productType,
                        odometer: Number(request.cancelOdometer),
                        cancelDate: request.lenderCancelDate,
                    }),
                ]),
            })
        } else {
            expect(call.body).toMatchObject({
                vin: scenario.vin,
                odometer: Number(request.cancelOdometer),
                cancelDate: request.lenderCancelDate,
                agreementDetails: expect.arrayContaining([
                    expect.objectContaining({
                        agreementNumber: agreement?.number,
                        productType: agreement?.productType,
                    }),
                ]),
            })
        }
    }
}

export async function runCancellationCase(
    fixtures: CancellationCaseFixtures,
    builder: (vin: string) => TmisScenario,
    expected: CancellationExpected
): Promise<void> {
    await fixtures.flowPreflight('cr-cancellation')
    await fixtures.liveRouteProbe()
    let scenario: RegisteredScenario | undefined
    let context: APIRequestContext | undefined
    let body: CancellationResponse | undefined
    let configuredScenario: TmisScenario | undefined
    let responseEvidence: unknown = null
    let stage: 'scenario' | 'context' | 'request' | 'transformation' =
        'scenario'

    async function fail(error: unknown): Promise<never> {
        const calls = scenario
            ? await fixtures.tmisSimulator.calls(scenario.vin).catch(() => [])
            : []
        const logs = context
            ? await getLocalLogs(context, fixtures.correlationId).catch(
                  () => []
              )
            : []
        const reason = body?.reasonCode ?? ''
        const hop =
            stage === 'scenario'
                ? 'test-runner -> provider-simulator'
                : stage === 'context'
                  ? 'test-runner -> contracts-routing.api'
                  : stage === 'transformation' ||
                      /TRANSFORM|SCHEMA/i.test(reason)
                    ? 'uap-standard-proxy -> transformer'
                    : !calls.length
                      ? 'contracts-routing -> uap-standard-proxy'
                      : reason.startsWith('PROVIDER_')
                        ? 'uap-standard-proxy -> tmis-provider'
                        : 'contracts-routing -> uap-standard-proxy'
        let header = `failing hop: ${String(redactEvidence(hop))} | correlation id: ${String(redactEvidence(fixtures.correlationId))}`
        try {
            header = await fixtures.attachFlowEvidence({
                response: responseEvidence,
                logs,
                calls,
                hop,
                correlationId: fixtures.correlationId,
            })
        } catch {
            // Preserve the failure header even if attaching evidence fails.
        }
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`${header}\n${String(redactEvidence(message))}`)
    }

    try {
        scenario = await fixtures.tmisScenario((vin) => {
            configuredScenario = builder(vin)
            return configuredScenario
        })
        stage = 'context'
        context = await fixtures.surfaceContext('contracts-routing.api', {
            correlationId: fixtures.correlationId,
        })
        stage = 'request'
        const response = await postCancellation(
            context,
            cancellationRequest(scenario.vin),
            fixtures.correlationId
        )
        const text = await response.text()
        try {
            responseEvidence = JSON.parse(text)
        } catch {
            responseEvidence = text
        }
        assertStatus(response, 200)
        if (!responseEvidence || typeof responseEvidence !== 'object') {
            throw new Error('Contracts Routing returned invalid JSON')
        }
        body = responseEvidence as CancellationResponse
    } catch (error) {
        await fail(error)
    }
    fixtures.skipStubMode(body!)
    try {
        expect(body).toMatchObject({
            outcome: expected.outcome,
            reasonCode: expected.reasonCode,
            cancelCallStatus: expected.cancelCallStatus,
            retryable: expected.retryable,
            correlationId: fixtures.correlationId,
        })
        await expect
            .poll(
                async () =>
                    (await fixtures.tmisSimulator.calls(scenario!.vin)).map(
                        (call) => call.operation
                    ),
                { timeout: 5000, intervals: [100, 250, 500] }
            )
            .toEqual(expected.operations)
        const calls = await fixtures.tmisSimulator.calls(scenario!.vin)
        for (const call of calls) {
            expect(call.body).toMatchObject({ vin: scenario!.vin })
            expect(call.headers['x-upstream-trace-id']).toBe(
                fixtures.correlationId
            )
        }
        if (!configuredScenario) throw new Error('Scenario was not configured')
        stage = 'transformation'
        assertTransformationEvidence(configuredScenario, body!, calls)
    } catch (error) {
        await fail(error)
    }
}
