import { settings } from '@config'
import {
    SimulatorEngine,
    type ProviderProfile,
    type SimulatorConnection,
} from '@simulator/engine'
import { tmisProfile } from '@simulator/tmis/profile'

const { CAPABILITY } = require('@simulator/gateway.cjs') as {
    CAPABILITY: string
}

/** Every simulated provider's profile; register a new provider here. */
export const PROFILES = {
    tmis: tmisProfile,
}

export type SimulatedProvider = keyof typeof PROFILES

type EngineOf<Profile> =
    Profile extends ProviderProfile<infer Scenario, infer Call>
        ? SimulatorEngine<Scenario, Call>
        : never

/** The engine of one provider, connected as the settings say (credentials per provider). */
export function createSimulator<Id extends SimulatedProvider>(
    id: Id,
    overrides: Partial<SimulatorConnection> = {}
): EngineOf<(typeof PROFILES)[Id]> {
    const config = settings.simulator
    const credentials = config?.providerCredentials[id]
    return new SimulatorEngine(PROFILES[id] as ProviderProfile<never, never>, {
        adminUrl: config?.adminUrl ?? '',
        clientId: credentials?.clientId ?? 'mock-client',
        clientSecret: credentials?.clientSecret ?? 'mock-secret',
        capability: CAPABILITY,
        ...overrides,
    }) as unknown as EngineOf<(typeof PROFILES)[Id]>
}
