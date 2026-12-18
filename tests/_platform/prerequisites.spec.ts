import { test, expect } from '@fixtures'
import {
    checkPrerequisite,
    checkSafeTmisRestore,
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
