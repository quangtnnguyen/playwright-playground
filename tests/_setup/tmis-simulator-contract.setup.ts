import { request as playwrightRequest, test, expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { settings } from '@config'
import { syntheticVin } from '@shared/ids'
import {
    ProviderSimulator,
    type RegisteredScenario,
} from '@simulator/provider-simulator'
import {
    agreement,
    cancellation,
    cancelRejected,
    dropped,
    found,
    mixedProducts,
    noAgreements,
    notFound,
    quoteFailed,
} from '@simulator/tmis/replies'
import { scenarioFor, type ScenarioSpec } from '@simulator/tmis/scenarios'

// The migrated "mock contract" checks: the simulator alone answers like the TMIS contract ER reads.
// Each check registers and releases its own VIN; nothing else needs to run.

const simulator = new ProviderSimulator()
let tmis: APIRequestContext
let token = ''

const AGREEMENT_KEYS = [
    'agreement',
    'customer',
    'dealer',
    'plan',
    'source',
    'tenantId',
    'vehicle',
]
const QUOTE_KEYS = [
    'adminPortionAmount',
    'agreementNumber',
    'agreementStatus',
    'cancelDate',
    'cancelFee',
    'customerRefundAmount',
    'dealerProfitRefundAmount',
    'refundPercentage',
    'source',
    'totalCustomerRefund',
    'zeroRefundReason',
]

function searchBody(vin: string) {
    return {
        vin,
        productType: '',
        coreSystems: '',
        customerName: '',
        agreementNumber: '',
        agreementStatus: '',
    }
}

function quoteBody(vin: string) {
    return {
        agreementCancelQuoteRequests: [
            {
                agreementNumber: 'PWT00001',
                odometer: 40000,
                receivedDate: '2026-12-18',
                cancelDate: '2026-10-01',
                productType: 'VSA',
                calculationCode: '',
                reasonCode: '',
                reasonCodeDesc: '',
            },
        ],
        vin,
        dealerNumber: 'PWT-DEALER',
        userId: '',
        caseNum: '',
        sourceSystemCreatedBy: 'FIS',
        userType: 'Lienholder',
    }
}

function post(route: string, data: object) {
    return tmis.post(route, {
        data,
        headers: {
            Authorization: `Bearer ${token}`,
            'X-Upstream-Trace-Id': 'pwt-simulator-contract',
            'X-Tenant-Id': 'T001',
        },
        failOnStatusCode: false,
    })
}

/** Registers `spec` for a fresh VIN, runs `check`, and always releases the VIN. */
async function withScenario(
    spec: ScenarioSpec,
    check: (vin: string) => Promise<void>
): Promise<void> {
    const vin = syntheticVin()
    let registered: RegisteredScenario | undefined
    try {
        registered = await simulator.register(scenarioFor(vin, spec))
        await check(vin)
    } finally {
        if (registered) await simulator.release(registered)
    }
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
    const config = settings.simulator
    if (!config)
        throw new Error('blocked by provider-simulator: no simulator binding')
    // provider-simulator.setup.ts starts the simulator when allowed; wait for it here.
    await expect
        .poll(() => simulator.health(), {
            timeout: 120_000,
            intervals: [1000],
            message: 'blocked by provider-simulator: simulator is not healthy',
        })
        .toBeTruthy()
    // Loopback only, with the simulator's self-signed development certificate.
    tmis = await playwrightRequest.newContext({
        baseURL: `https://127.0.0.1:${config.httpsPort}`,
        ignoreHTTPSErrors: true,
    })
    const response = await tmis.post('/tmis-token', {
        data: {
            grant_type: 'client_credentials',
            client_id: config.clientId,
            client_secret: config.clientSecret,
        },
        failOnStatusCode: false,
    })
    if (response.status() === 200) token = (await response.json()).access_token
})

test.afterAll(async () => {
    await tmis?.dispose()
})

test('simulator token reply has the TMIS token keys', async () => {
    const config = settings.simulator!
    const response = await tmis.post('/tmis-token', {
        data: {
            grant_type: 'client_credentials',
            client_id: config.clientId,
            client_secret: config.clientSecret,
        },
        failOnStatusCode: false,
    })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(Object.keys(body).sort()).toEqual([
        'access_token',
        'expires_in',
        'scope',
        'token_type',
    ])
    expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 })
})

test('simulator gives a wrong client no token', async () => {
    const response = await tmis.post('/tmis-token', {
        data: {
            grant_type: 'client_credentials',
            client_id: 'pwt-wrong-client',
            client_secret: 'pwt-wrong-value',
        },
        failOnStatusCode: false,
    })
    expect(response.status()).not.toBe(200)
    expect(await response.text()).not.toContain('access_token')
})

test('simulator search happy reply has the agreement keys', async () => {
    await withScenario({}, async (vin) => {
        const response = await post('/tmis-search', searchBody(vin))
        expect(response.status()).toBe(200)
        const body = await response.json()
        expect(Object.keys(body).sort()).toEqual([
            'agreementsSearchResponses',
            'errors',
            'success',
        ])
        expect(body.success).toBe(true)
        const [item] = body.agreementsSearchResponses
        expect(Object.keys(item).sort()).toEqual(AGREEMENT_KEYS)
        expect(item.agreement).toMatchObject({
            number: 'PWT00001',
            status: 'Active',
            retailPrice: 1000,
        })
        expect(typeof item.agreement.retailPrice).toBe('number')
        expect(item.vehicle.vin).toBe(vin)
    })
})

test('simulator VPP0016 is a 200 with errors and no success key', async () => {
    await withScenario({ search: { firstPass: notFound() } }, async (vin) => {
        const response = await post('/tmis-search', searchBody(vin))
        expect(response.status()).toBe(200)
        expect(await response.json()).toEqual({
            errors: [{ code: 'VPP0016', message: 'Agreement not found.' }],
        })
    })
})

test('simulator empty search is success with an empty list', async () => {
    await withScenario(
        { search: { firstPass: noAgreements() } },
        async (vin) => {
            const response = await post('/tmis-search', searchBody(vin))
            expect(await response.json()).toEqual({
                success: true,
                agreementsSearchResponses: [],
                errors: [],
            })
        }
    )
})

test('simulator cancelled agreement carries numeric cancellation details', async () => {
    await withScenario(
        {
            search: {
                firstPass: found(
                    agreement({
                        status: 'Cancelled',
                        cancellationDetails: cancellation(),
                    })
                ),
            },
        },
        async (vin) => {
            const body = await (
                await post('/tmis-search', searchBody(vin))
            ).json()
            const details =
                body.agreementsSearchResponses[0].cancellationDetails
            expect(Object.keys(details).sort()).toEqual([
                'cancellationEffectiveDate',
                'cancellationMileage',
                'customerQuotedRefundAmount',
                'customerRefundAmount',
                'dealerRefundAmount',
                'processFeeAmount',
            ])
            expect(typeof details.customerQuotedRefundAmount).toBe('number')
        }
    )
})

test('simulator standard quote has the quote keys and keeps 25.0', async () => {
    await withScenario({}, async (vin) => {
        const response = await post('/tmis-quote', quoteBody(vin))
        expect(response.status()).toBe(200)
        const text = await response.text()
        expect(text).toContain('"refundPercentage":25.0')
        const body = JSON.parse(text)
        const [item] = body.agreementCancelQuoteResponses
        expect(Object.keys(item).sort()).toEqual(QUOTE_KEYS)
        expect(item).toMatchObject({
            agreementNumber: 'PWT00001',
            cancelDate: '2026-10-01',
            totalCustomerRefund: 250,
        })
    })
})

test('simulator quote error is success false with code and message', async () => {
    await withScenario(
        { quote: quoteFailed('400', 'contract is not inforce') },
        async (vin) => {
            expect(
                await (await post('/tmis-quote', quoteBody(vin))).json()
            ).toEqual({
                success: false,
                errors: [{ code: '400', message: 'contract is not inforce' }],
            })
        }
    )
})

test('simulator accepted cancel has the cancel case keys', async () => {
    await withScenario({}, async (vin) => {
        const body = await (await post('/tmis-cancel', { vin })).json()
        expect(Object.keys(body).sort()).toEqual([
            'coreProductsResponse',
            'errors',
            'success',
        ])
        expect(body.coreProductsResponse).toEqual({
            status: 'Success',
            refNumber: 'PWT-CANCEL',
            errors: [],
        })
    })
})

test('simulator failed core product carries Failed and its errors', async () => {
    await withScenario({ cancel: cancelRejected() }, async (vin) => {
        const body = await (await post('/tmis-cancel', { vin })).json()
        expect(body.success).toBe(false)
        expect(body.coreProductsResponse).toMatchObject({
            status: 'Failed',
            errors: [{ code: 'VPP0040', message: 'Synthetic rejection' }],
        })
    })
})

test('simulator mixed result carries the SGI response keys', async () => {
    await withScenario({ cancel: mixedProducts() }, async (vin) => {
        const body = await (await post('/tmis-cancel', { vin })).json()
        expect(Object.keys(body.sgiResponse).sort()).toEqual([
            'cancellationStatus',
            'errors',
            'refNumber',
            'status',
        ])
        expect(body.coreProductsResponse.status).toBe('Success')
        expect(body.sgiResponse.status).toBe('Failed')
    })
})

test('simulator answers an unscripted VIN with 501 not scripted', async () => {
    const response = await post('/tmis-search', searchBody(syntheticVin()))
    expect(response.status()).toBe(501)
    expect(await response.json()).toEqual({ error: 'not scripted' })
})

test('simulator journal holds what was sent, with authorization only as present', async () => {
    await withScenario({}, async (vin) => {
        await post('/tmis-search', searchBody(vin))
        await post('/tmis-quote', quoteBody(vin))
        const calls = await simulator.calls(vin)
        expect(calls.map((call) => call.operation)).toEqual(['search', 'quote'])
        expect(calls[0].body).toEqual(searchBody(vin))
        expect(calls[0].authorizationPresent).toBe(true)
        expect(calls[0].headers).toMatchObject({
            'x-upstream-trace-id': 'pwt-simulator-contract',
            'x-tenant-id': 'T001',
        })
        expect(JSON.stringify(calls)).not.toContain(token)
    })
})

test('simulator drop closes the connection without an answer', async () => {
    await withScenario({ search: { firstPass: dropped() } }, async (vin) => {
        await expect(post('/tmis-search', searchBody(vin))).rejects.toThrow()
    })
})

test('simulator fault listener refuses tokens with 401', async () => {
    const fault = await playwrightRequest.newContext({
        baseURL: settings.simulator!.faultProbeUrl,
        ignoreHTTPSErrors: true,
    })
    try {
        const response = await fault.post('/tmis-token-fault', {
            data: {},
            failOnStatusCode: false,
        })
        expect(response.status()).toBe(401)
        expect(await response.json()).toEqual({
            errors: [{ code: '401', message: 'Token Authentication Failure' }],
        })
    } finally {
        await fault.dispose()
    }
})
