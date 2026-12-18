import { test, expect } from '@fixtures'
import { prepareSimulator } from '@shared/preflight/simulator-setup'

test('healthy simulator is reused without a keystore password', async () => {
    let defaults = 0
    let starts = 0
    await prepareSimulator(
        {
            health: async () => true,
            ensureDefaults: async () => {
                defaults++
            },
        },
        {
            autostart: true,
            hasKeystorePassword: false,
            start: async () => {
                starts++
            },
        }
    )
    expect(defaults).toBe(1)
    expect(starts).toBe(0)
})

test('unhealthy simulator requires a password only when startup is needed', async () => {
    let starts = 0
    const simulator = {
        health: async () => false,
        ensureDefaults: async () => {},
    }
    await expect(
        prepareSimulator(simulator, {
            autostart: true,
            hasKeystorePassword: false,
            start: async () => {
                starts++
            },
        })
    ).rejects.toThrow(
        'blocked by provider-simulator: SIM_KEYSTORE_PASSWORD not set (needed to start the simulator)'
    )
    expect(starts).toBe(0)
})

test('startup is bounded to one attempt and checked before installing defaults', async () => {
    let checks = 0
    let starts = 0
    let defaults = 0
    await prepareSimulator(
        {
            health: async () => ++checks > 1,
            ensureDefaults: async () => {
                defaults++
            },
        },
        {
            autostart: true,
            hasKeystorePassword: true,
            start: async () => {
                starts++
            },
        }
    )
    expect({ checks, starts, defaults }).toEqual({
        checks: 2,
        starts: 1,
        defaults: 1,
    })
})

test('legacy simulator requires a safe manual gateway upgrade', async () => {
    await expect(
        prepareSimulator(
            {
                health: async () => true,
                ensureDefaults: async () => {
                    throw new Error('Secure simulator gateway is required')
                },
            },
            {
                autostart: true,
                hasKeystorePassword: true,
                start: async () => {
                    throw new Error('Existing simulator must not be restarted')
                },
            }
        )
    ).rejects.toThrow('blocked by provider-simulator: secure gateway required')
})

test('simulator credential mismatch is reported without exposing values', async () => {
    await expect(
        prepareSimulator(
            {
                health: async () => true,
                ensureDefaults: async () => {
                    throw new Error(
                        'Simulator credentials do not match the running gateway'
                    )
                },
            },
            {
                autostart: false,
                hasKeystorePassword: false,
                start: async () => {},
            }
        )
    ).rejects.toThrow(
        'blocked by provider-simulator: credentials do not match the running gateway'
    )
})
