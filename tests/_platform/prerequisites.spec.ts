import { test, expect } from '@fixtures'
import {
    checkCasePrerequisite,
    checkPrerequisite,
    checkSafeTmisRestore,
    MAZDA_PROVIDER_ID,
    type CasePrerequisiteDeps,
} from '@shared/preflight/prerequisites'
import type { APIRequestContext } from '@playwright/test'
import type { ProviderSimulator } from '@simulator/provider-simulator'

test('prerequisite checks distinguish missing and unverifiable state', async () => {
    const previous = process.env.UAP_INTEGRATOR_CLIENT_ID
    delete process.env.UAP_INTEGRATOR_CLIENT_ID
    try {
        expect(await checkPrerequisite('P1', {})).toMatchObject({
            status: 'unknown',
        })

        expect(await checkPrerequisite('P2', {})).toMatchObject({
            status: 'missing',
            reason: 'UAP_INTEGRATOR_CLIENT_ID not set',
        })
        expect(await checkPrerequisite('P3', {})).toMatchObject({
            status: 'unknown',
        })
        const simulator = {
            health: async () => false,
        } as unknown as ProviderSimulator
        expect(await checkPrerequisite('P5', { simulator })).toMatchObject({
            status: 'missing',
        })
        expect(await checkPrerequisite('P6', {})).toMatchObject({
            status: 'unknown',
        })
    } finally {
        if (previous === undefined) delete process.env.UAP_INTEGRATOR_CLIENT_ID
        else process.env.UAP_INTEGRATOR_CLIENT_ID = previous
    }
})

test('TMIS restore refuses unknown prior origins without changing endpoints', async () => {
    const oldOrigin = 'https://old.example'
    const simulatorOrigin = 'https://simulator.example'
    const routes = ['v1/search', 'v1/cancel/quotes', 'v1/cancel']
    let writes = 0
    const context = (origins: string[]) =>
        ({
            get: async () => ({
                ok: () => true,
                json: async () =>
                    routes.map((prefixPath, index) => ({
                        prefixPath,
                        providerApiEndpoints: [
                            {
                                id: String(index),
                                endpoint: `${origins[index]}/endpoint`,
                                authRequest: { url: `${origins[index]}/token` },
                            },
                        ],
                    })),
            }),
            put: async () => {
                writes++
            },
        }) as unknown as APIRequestContext
    expect(
        await checkSafeTmisRestore(
            context(routes.map(() => oldOrigin)),
            oldOrigin
        )
    ).toMatchObject({ status: 'present' })
    for (const origins of [
        routes.map(() => simulatorOrigin),
        [oldOrigin, simulatorOrigin, oldOrigin],
    ]) {
        expect(
            await checkSafeTmisRestore(context(origins), oldOrigin)
        ).toMatchObject({
            status: 'missing',
            reason: expect.stringContaining(
                'previous TMIS endpoint origins are not recorded'
            ),
        })
    }
    expect(writes).toBe(0)
})

function stubContext(routes: Record<string, unknown>): APIRequestContext {
    return {
        get: async (url: string) => {
            const key = Object.keys(routes).find((path) => url.includes(path))
            return {
                ok: () => key !== undefined,
                status: () => (key === undefined ? 404 : 200),
                json: async () => (key === undefined ? {} : routes[key]),
            }
        },
    } as unknown as APIRequestContext
}

const FAULT = 'https://host.docker.internal:8443'
const ROUTES = ['v1/search', 'v1/cancel/quotes', 'v1/cancel']

function faultDeps(
    changes: {
        providers?: unknown[]
        tokenOrigin?: string
        missingRoute?: string
        integrators?: unknown[]
        faultStatus?: number
        probe?: { outcome?: string; reasonCode?: string; searches: number }
    } = {}
): CasePrerequisiteDeps {
    const config = stubContext({
        'provider-endpoints': ROUTES.filter(
            (route) => route !== changes.missingRoute
        ).map((prefixPath) => ({
            prefixPath,
            providerApiEndpoints: [
                {
                    endpoint: `${FAULT}/${prefixPath}`,
                    authRequest: {
                        url: `${changes.tokenOrigin ?? FAULT}/tmis-token-fault`,
                    },
                },
            ],
        })),
        integrators: changes.integrators ?? [
            {
                auth0Id: 'pwt-client',
                isActive: true,
                allowedProviderProxyCodes: ['TMIS', 'TMISFAULT'],
            },
        ],
        providers: changes.providers ?? [{ proxyCode: 'TMISFAULT' }],
    })
    return {
        config,
        faultBaseUrl: FAULT,
        faultTokenStatus: async () => changes.faultStatus ?? 401,
        hookProbe: async () =>
            changes.probe ?? {
                outcome: 'retry_later',
                reasonCode: 'PROVIDER_TOKEN_FAILURE',
                searches: 0,
            },
    }
}

test('case prerequisites P7 to P9 report present, missing, and unavailable states', async () => {
    const previous = process.env.UAP_INTEGRATOR_CLIENT_ID
    process.env.UAP_INTEGRATOR_CLIENT_ID = 'pwt-client'
    try {
        const config = (items: { PK: string; SK: string }[]) => ({
            contractsRouting: stubContext({ '__local/config': { items } }),
        })
        const provider = { PK: 'PROVIDER', SK: MAZDA_PROVIDER_ID }
        const link = {
            PK: 'LINK',
            SK: `PROVIDER#${MAZDA_PROVIDER_ID}#LENDER#28894464156139754`,
        }
        const p7 = async (items: { PK: string; SK: string }[]) =>
            checkCasePrerequisite('P7', config(items))
        expect(await p7([provider, link])).toMatchObject({ status: 'present' })
        expect(await p7([link])).toMatchObject({
            status: 'missing',
            reason: expect.stringContaining('Mazda provider'),
        })
        expect(await checkCasePrerequisite('P7', {})).toMatchObject({
            status: 'unknown',
        })

        expect(await checkCasePrerequisite('P8', faultDeps())).toMatchObject({
            status: 'present',
        })
        const p8 = async (changes: Parameters<typeof faultDeps>[0]) =>
            (await checkCasePrerequisite('P8', faultDeps(changes))).reason
        expect(await p8({ providers: [] })).toBe('TMISFAULT provider missing')
        expect(await p8({ missingRoute: 'v1/cancel' })).toBe(
            'TMISFAULT v1/cancel endpoint missing'
        )
        expect(
            await p8({ tokenOrigin: 'https://host.docker.internal:9443' })
        ).toContain('token URL is not the fault listener')
        expect(
            await p8({
                integrators: [
                    {
                        auth0Id: 'pwt-client',
                        isActive: true,
                        allowedProviderProxyCodes: ['TMIS'],
                    },
                ],
            })
        ).toBe('the Contracts Routing integrator does not allow TMISFAULT')
        expect(await p8({ faultStatus: 0 })).toContain(
            'fault listener answered nothing, not 401'
        )
        expect(
            await p8({
                probe: {
                    outcome: 'cancelled',
                    reasonCode: 'CANCEL_CASE_CREATED',
                    searches: 1,
                },
            })
        ).toContain('local fault hook inactive')
        const withoutTokenFailure = await checkCasePrerequisite(
            'P8',
            faultDeps({
                probe: {
                    outcome: 'retry_later',
                    reasonCode: 'PROVIDER_TEMPORARY_ERROR',
                    searches: 0,
                },
            })
        )
        expect(withoutTokenFailure.status).toBe('present')
        expect(withoutTokenFailure.tokenFailure).toContain(
            'hook probe reached TMISFAULT but gave retry_later / PROVIDER_TEMPORARY_ERROR'
        )
        expect(
            (await checkCasePrerequisite('P8', faultDeps())).tokenFailure
        ).toBeUndefined()
        expect(
            await checkCasePrerequisite('P8', {
                ...faultDeps(),
                config: undefined,
            })
        ).toMatchObject({ status: 'unknown' })
        expect(
            await checkCasePrerequisite('P8', {
                ...faultDeps(),
                faultTokenStatus: async () => {
                    throw new Error(
                        'Token request for uap-config-admin failed (502)'
                    )
                },
            })
        ).toMatchObject({
            status: 'unknown',
            reason: 'unavailable (authentication for uap-config-admin failed (502))',
        })

        const p9 = (search: string, quote: string) =>
            checkCasePrerequisite('P9', {
                timeoutProbes: async () => ({
                    search: { reasonCode: search },
                    quote: { reasonCode: quote },
                }),
            })
        expect(
            await p9('EXPIRED_BEFORE_CANCEL_DATE', 'REFUND_BELOW_MINIMUM')
        ).toMatchObject({ status: 'present' })
        expect(
            await p9('PROVIDER_TIMEOUT', 'REFUND_BELOW_MINIMUM')
        ).toMatchObject({
            status: 'missing',
            reason: 'effective search timeout not above 15 s',
        })
        expect(
            await p9('EXPIRED_BEFORE_CANCEL_DATE', 'PROVIDER_TIMEOUT')
        ).toMatchObject({ reason: 'effective quote timeout not above 11 s' })
    } finally {
        if (previous === undefined) delete process.env.UAP_INTEGRATOR_CLIENT_ID
        else process.env.UAP_INTEGRATOR_CLIENT_ID = previous
    }
})
