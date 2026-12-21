import { settings } from '@config'
import {
    SimulatorEngine,
    SimulatorPrerequisiteError,
    type GatewayCapabilities,
    type RegisteredRoutingProbe,
    type RegisteredScenario,
} from './engine'
import {
    scenarioReplies,
    tmisProfile,
    toWireMockResponse,
    type RecordedCall,
} from './tmis/profile'
import type { TmisScenario } from './tmis/scenarios'

const { CAPABILITY } = require('./gateway.cjs') as { CAPABILITY: string }

export {
    SimulatorEngine,
    SimulatorPrerequisiteError,
    scenarioReplies,
    toWireMockResponse,
}
export type {
    GatewayCapabilities,
    RecordedCall,
    RegisteredRoutingProbe,
    RegisteredScenario,
}
export type { ProviderProfile } from './engine'

/** The TMIS simulator: the shared engine with the TMIS profile. */
export class ProviderSimulator extends SimulatorEngine<
    TmisScenario,
    RecordedCall
> {
    constructor(
        adminUrl = settings.simulator?.adminUrl ?? '',
        clientId = settings.simulator?.clientId ?? 'mock-client',
        clientSecret = settings.simulator?.clientSecret ?? 'mock-secret'
    ) {
        super(tmisProfile, {
            adminUrl,
            clientId,
            clientSecret,
            capability: CAPABILITY,
        })
    }
}
