import type { ProviderSimulator } from '@simulator/provider-simulator'

export function simulatorDefaultsFailure(error: unknown): string {
    if (error instanceof Error) {
        if (error.message === 'Secure simulator gateway is required') {
            return 'blocked by provider-simulator: secure gateway required; recreate the simulator when no other runs use it'
        }
        if (
            error.message ===
            'Simulator credentials do not match the running gateway'
        ) {
            return 'blocked by provider-simulator: credentials do not match the running gateway'
        }
    }
    return 'blocked by provider-simulator: default mappings unavailable'
}

export async function prepareSimulator(
    simulator: Pick<ProviderSimulator, 'health' | 'ensureDefaults'>,
    options: {
        autostart: boolean
        hasKeystorePassword: boolean
        start: () => Promise<void>
    }
): Promise<void> {
    if (!(await simulator.health())) {
        if (!options.autostart) {
            throw new Error(
                'blocked by provider-simulator: not running (npm run sim:up)'
            )
        }
        if (!options.hasKeystorePassword) {
            throw new Error(
                'blocked by provider-simulator: SIM_KEYSTORE_PASSWORD not set (needed to start the simulator)'
            )
        }
        try {
            await options.start()
        } catch {
            throw new Error(
                'blocked by provider-simulator: Docker Compose start failed'
            )
        }
        if (!(await simulator.health())) {
            throw new Error(
                'blocked by provider-simulator: simulator did not become healthy'
            )
        }
    }
    try {
        await simulator.ensureDefaults()
    } catch (error) {
        throw new Error(simulatorDefaultsFailure(error))
    }
}
