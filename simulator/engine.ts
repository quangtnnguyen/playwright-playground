import { randomUUID } from 'crypto'
import type { ProviderRoute } from '@simulator/provider-routes'

/** Replies and recorded calls are keyed by the case's synthetic VIN, whichever the provider. */
export interface RegisteredScenario {
    vin: string
    stubIds: string[]
}

export interface RegisteredRoutingProbe {
    marker: string
    stubId: string
}

export interface GatewayCapabilities {
    gateway?: string
    faultListener?: boolean
    maxDelayMs?: number
    providers?: string[]
}

/** A WireMock stub for one reply. */
export interface MappingSpec {
    request: object
    response: object
    priority?: number
}

/** A provider call as the journal holds it, already redacted and stripped of credentials. */
export interface JournalCall {
    /** Path and query, as the provider received them. */
    url: string
    body: unknown
    /** Lower-cased names; credential-bearing headers removed. */
    headers: Record<string, string>
    /** Whether the provider request carried Authorization (never its value). */
    authorizationPresent: boolean
    loggedAt: string
}

/**
 * Everything the engine needs to know about one provider. The engine owns the WireMock
 * admin protocol: ownership, rollback on a failed registration, journal reads and removal,
 * redaction, and the loopback guard.
 */
export interface ProviderProfile<
    Scenario extends { vin: string },
    Call extends { loggedAt: string },
> {
    route: ProviderRoute
    /** Token audit stubs and the shared fallback; imported before any case runs. */
    defaultMappings(): object[]
    defaultMappingIds: string[]
    /** The stubs of one scenario. */
    mappings(scenario: Scenario): MappingSpec[]
    /** Every reply delay the scenario asks for, to check the gateway can honour it. */
    delays(scenario: Scenario): number[]
    /** WireMock request pattern matching only this VIN's business calls. */
    journalPattern(vin: string): object
    /** The provider call a journal entry records; undefined for any other request. */
    toCall(entry: JournalCall): Call | undefined
    /** Request pattern of the live-route probe (a business route tagged with `marker`). */
    routeProbePattern?(marker: string): object
}

/** A registration the simulator cannot honour; the case is reported blocked, not failed. */
export class SimulatorPrerequisiteError extends Error {}

export function assertVin(vin: string): void {
    if (!/^[A-Z0-9]{17}$/.test(vin)) throw new Error('Invalid synthetic VIN')
}

const UUID_V4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function redactBody(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redactBody)
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([name, item]) => [
                name,
                /authorization|cookie|secret|password|token/i.test(name)
                    ? '[redacted]'
                    : redactBody(item),
            ])
        )
    }
    if (typeof value === 'string') {
        return value
            .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
            .replace(
                /\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}/g,
                '[redacted]'
            )
    }
    return value
}

async function json(response: Response, operation: string): Promise<unknown> {
    try {
        return await response.json()
    } catch {
        throw new Error(`Simulator ${operation} returned invalid JSON`)
    }
}

export interface SimulatorConnection {
    adminUrl: string
    clientId: string
    clientSecret: string
    /** The gateway's capability marker (see gateway.cjs). */
    capability: string
}

const DEFAULT_PRIORITY = 10

/** The shared WireMock admin client; one provider's behaviour comes from its profile. */
export class SimulatorEngine<
    Scenario extends { vin: string },
    Call extends { loggedAt: string },
> {
    private readonly owned = new Map<string, Set<string>>()
    private readonly routingProbes = new Map<string, string>()

    constructor(
        protected readonly profile: ProviderProfile<Scenario, Call>,
        private readonly connection: SimulatorConnection
    ) {}

    async health(): Promise<boolean> {
        try {
            const response = await this.fetch('/__admin/health', {
                method: 'GET',
                signal: AbortSignal.timeout(5000),
            })
            return response.ok
        } catch {
            return false
        }
    }

    async ensureDefaults(): Promise<void> {
        this.assertLoopbackAdmin()
        if (!(await this.hasSecureGateway())) {
            throw new Error('Secure simulator gateway is required')
        }
        const credentials = await this.fetch('/__pwt/credentials', {
            method: 'POST',
            body: JSON.stringify({
                provider: this.profile.route.id,
                clientId: this.connection.clientId,
                clientSecret: this.connection.clientSecret,
            }),
        })
        if (credentials.status === 409) {
            throw new Error(
                'Simulator credentials do not match the running gateway'
            )
        }
        if (!credentials.ok) {
            throw new Error(
                `Simulator credential check failed (${credentials.status})`
            )
        }
        await this.checked('/__admin/mappings/import', 'import defaults', {
            method: 'POST',
            body: JSON.stringify({
                mappings: this.profile.defaultMappings(),
                importOptions: {
                    duplicatePolicy: 'OVERWRITE',
                    deleteAllNotInImport: false,
                },
            }),
        })
    }

    async hasDefaults(): Promise<boolean> {
        if (!(await this.hasSecureGateway())) return false
        for (const id of this.profile.defaultMappingIds) {
            const response = await this.fetch(`/__admin/mappings/${id}`, {
                method: 'GET',
            })
            if (response.status === 404) return false
            if (!response.ok) {
                throw new Error(
                    `Simulator read mapping failed (${response.status})`
                )
            }
        }
        return true
    }

    private async hasSecureGateway(): Promise<boolean> {
        return (
            (await this.capabilities())?.gateway === this.connection.capability
        )
    }

    /**
     * Sets how the fault listener answers this provider's token requests. Returns how many the
     * previous switch answered. The gateway goes back to 401 by itself after a minute.
     */
    async setTokenFault(status: 401 | 503): Promise<number> {
        const response = await this.fetch('/__pwt/token-fault', {
            method: 'POST',
            body: JSON.stringify({ provider: this.profile.route.id, status }),
        })
        if (response.status === 404)
            throw new SimulatorPrerequisiteError(
                'blocked by provider-simulator: gateway cannot switch token faults (npm run sim:down, then npm run sim:up)'
            )
        if (!response.ok)
            throw new Error(
                `Simulator set token fault failed (${response.status})`
            )
        const body = (await json(response, 'set token fault')) as {
            served?: unknown
        } | null
        return Number(body?.served ?? 0)
    }

    /** The gateway's reported capabilities, or undefined when unreadable. */
    async capabilities(): Promise<GatewayCapabilities | undefined> {
        try {
            const response = await this.fetch('/__pwt/capabilities', {
                method: 'GET',
            })
            if (!response.ok) return undefined
            const body = (await json(
                response,
                'read gateway capabilities'
            )) as GatewayCapabilities | null
            return body && typeof body === 'object' ? body : undefined
        } catch {
            return undefined
        }
    }

    private async assertDelaysSupported(scenario: Scenario): Promise<void> {
        const delays = this.profile.delays(scenario)
        if (!delays.length) return
        const max = (await this.capabilities())?.maxDelayMs
        if (typeof max !== 'number') {
            throw new SimulatorPrerequisiteError(
                'blocked by prerequisite P5: gateway does not support delays'
            )
        }
        if (delays.some((delay) => delay > max)) {
            throw new SimulatorPrerequisiteError(
                'blocked by prerequisite P5: delay above gateway maxDelayMs'
            )
        }
    }

    /** Owns a VIN without mappings, so its journal entries are read and removed like a scenario. */
    async track(vin: string): Promise<RegisteredScenario> {
        assertVin(vin)
        if (this.owned.has(vin))
            throw new Error('Scenario VIN is already registered')
        this.owned.set(vin, new Set())
        return { vin, stubIds: [] }
    }

    async register(scenario: Scenario): Promise<RegisteredScenario> {
        assertVin(scenario.vin)
        if (this.owned.has(scenario.vin))
            throw new Error('Scenario VIN is already registered')
        await this.assertDelaysSupported(scenario)
        const ids = new Set<string>()
        this.owned.set(scenario.vin, ids)
        try {
            for (const spec of this.profile.mappings(scenario)) {
                await this.createMapping(
                    spec.request,
                    spec.response,
                    ids,
                    spec.priority ?? DEFAULT_PRIORITY
                )
            }
            return { vin: scenario.vin, stubIds: [...ids] }
        } catch (error) {
            const failed: string[] = []
            for (const id of ids) {
                try {
                    await this.deleteMapping(id)
                } catch {
                    failed.push(id)
                }
            }
            this.owned.delete(scenario.vin)
            if (failed.length) {
                throw new Error(
                    `Scenario registration failed; cleanup failed for mappings ${failed.join(', ')}`
                )
            }
            throw error
        }
    }

    async registerRoutingProbe(
        marker: string
    ): Promise<RegisteredRoutingProbe> {
        this.routingProbePattern(marker)
        if (this.routingProbes.has(marker)) {
            throw new Error('Routing probe is already registered')
        }
        this.routingProbes.set(marker, 'pending')
        const ids = new Set<string>()
        try {
            await this.createMapping(
                this.routingProbePattern(marker),
                {
                    status: 200,
                    jsonBody: { routeProbe: marker },
                    headers: { 'Content-Type': 'application/json' },
                },
                ids
            )
        } catch (error) {
            const failed: string[] = []
            for (const id of ids) {
                try {
                    await this.deleteMapping(id)
                } catch {
                    failed.push(id)
                }
                this.routingProbes.delete(marker)
            }
            if (failed.length) {
                throw new Error(
                    `Routing probe registration failed; cleanup failed for mappings ${failed.join(', ')}`
                )
            }
            throw error
        }
        const stubId = [...ids][0]
        this.routingProbes.set(marker, stubId)
        return { marker, stubId }
    }

    async routingProbeCalls(probe: RegisteredRoutingProbe): Promise<number> {
        this.assertRoutingProbe(probe)
        const response = await this.checked(
            '/__admin/requests/find',
            'find routing probe requests',
            {
                method: 'POST',
                body: JSON.stringify(this.routingProbePattern(probe.marker)),
            }
        )
        const body = (await json(response, 'find routing probe requests')) as {
            requests?: unknown
        }
        if (!Array.isArray(body?.requests)) {
            throw new Error('Simulator routing probe returned invalid data')
        }
        return body.requests.length
    }

    async releaseRoutingProbe(probe: RegisteredRoutingProbe): Promise<void> {
        this.assertRoutingProbe(probe)
        const failures: string[] = []
        try {
            await this.deleteMapping(probe.stubId)
        } catch {
            failures.push(`mapping ${probe.stubId}`)
        }
        try {
            await this.checked(
                '/__admin/requests/remove',
                'remove routing probe requests',
                {
                    method: 'POST',
                    body: JSON.stringify(
                        this.routingProbePattern(probe.marker)
                    ),
                }
            )
        } catch {
            failures.push('journal')
        }
        if (failures.length) {
            throw new Error(
                `Routing probe cleanup failed for ${probe.marker}: ${failures.join(', ')}`
            )
        }
        this.routingProbes.delete(probe.marker)
    }

    private routingProbePattern(marker: string): object {
        if (!UUID_V4.test(marker))
            throw new Error('Invalid routing probe marker')
        if (!this.profile.routeProbePattern) {
            throw new Error(
                `Provider ${this.profile.route.id} has no routing probe`
            )
        }
        return this.profile.routeProbePattern(marker)
    }

    private assertRoutingProbe(probe: RegisteredRoutingProbe): void {
        const owned = this.routingProbes.get(probe.marker)
        if (!owned || owned !== probe.stubId || !UUID_V4.test(probe.stubId)) {
            throw new Error('Routing probe is not owned by this adapter')
        }
        this.routingProbePattern(probe.marker)
    }

    async calls(vin: string): Promise<Call[]> {
        assertVin(vin)
        const response = await this.checked(
            '/__admin/requests/find',
            'find requests',
            {
                method: 'POST',
                body: JSON.stringify(this.profile.journalPattern(vin)),
            }
        )
        const body = (await json(response, 'find requests')) as {
            requests: Array<{
                url: string
                body?: string
                headers?: Record<string, string | string[]>
                loggedDate?: number
                loggedDateString?: string
            }>
        }
        if (!body || !Array.isArray(body.requests)) {
            throw new Error('Simulator find requests returned invalid data')
        }
        return body.requests
            .flatMap((request) => {
                let parsed: unknown = {}
                try {
                    parsed = request.body ? JSON.parse(request.body) : {}
                } catch {
                    parsed = {}
                }
                const headers: Record<string, string> = {}
                let authorizationPresent = false
                for (const [name, value] of Object.entries(
                    request.headers ?? {}
                )) {
                    const text = Array.isArray(value) ? value.join(', ') : value
                    if (name.toLowerCase() === 'x-pwt-authorization-present') {
                        authorizationPresent = text === 'true'
                        continue
                    }
                    if (
                        /authorization|cookie|secret|password|token/i.test(name)
                    )
                        continue
                    headers[name.toLowerCase()] = text
                }
                const call = this.profile.toCall({
                    url: request.url,
                    body: redactBody(parsed),
                    headers,
                    authorizationPresent,
                    loggedAt:
                        request.loggedDateString ??
                        new Date(request.loggedDate ?? 0).toISOString(),
                })
                return call ? [call] : []
            })
            .sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt))
    }

    async release(scenario: RegisteredScenario): Promise<void> {
        assertVin(scenario.vin)
        const ids = this.owned.get(scenario.vin)
        if (
            !ids ||
            ids.size !== scenario.stubIds.length ||
            scenario.stubIds.some((id) => !ids.has(id))
        ) {
            throw new Error('Scenario mappings are not owned by this adapter')
        }
        const failures: string[] = []
        for (const id of ids) {
            try {
                await this.deleteMapping(id)
            } catch {
                failures.push(`mapping ${id}`)
            }
        }
        try {
            await this.checked('/__admin/requests/remove', 'remove requests', {
                method: 'POST',
                body: JSON.stringify(this.profile.journalPattern(scenario.vin)),
            })
        } catch {
            failures.push('journal')
        }
        if (failures.length) {
            throw new Error(
                `Simulator scenario cleanup failed for ${scenario.vin}: ${failures.join(', ')}`
            )
        }
        this.owned.delete(scenario.vin)
    }

    private async createMapping(
        request: object,
        response: object,
        ids: Set<string>,
        priority = 1
    ): Promise<void> {
        const id = randomUUID()
        ids.add(id)
        const result = await this.checked(
            '/__admin/mappings',
            'register mapping',
            {
                method: 'POST',
                body: JSON.stringify({ id, priority, request, response }),
            }
        )
        const body = (await json(result, 'register mapping')) as { id?: string }
        if (!body || body.id !== id)
            throw new Error('Simulator returned an unexpected mapping ID')
    }

    private async deleteMapping(id: string): Promise<void> {
        const response = await this.fetch(`/__admin/mappings/${id}`, {
            method: 'DELETE',
        })
        if (!response.ok && response.status !== 404) {
            throw new Error(
                `Simulator delete mapping failed (${response.status})`
            )
        }
    }

    private async checked(
        route: string,
        operation: string,
        init: RequestInit
    ): Promise<Response> {
        const response = await this.fetch(route, init)
        if (!response.ok)
            throw new Error(
                `Simulator ${operation} failed (${response.status})`
            )
        return response
    }

    private async fetch(route: string, init: RequestInit): Promise<Response> {
        this.assertLoopbackAdmin()
        try {
            return await fetch(new URL(route, this.connection.adminUrl), {
                ...init,
                headers: { 'Content-Type': 'application/json' },
                signal: init.signal ?? AbortSignal.timeout(10_000),
            })
        } catch {
            throw new Error('Simulator request failed (network error)')
        }
    }

    private assertLoopbackAdmin(): void {
        try {
            const url = new URL(this.connection.adminUrl)
            const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
            if (
                !['http:', 'https:'].includes(url.protocol) ||
                !['localhost', '127.0.0.1', '::1'].includes(host) ||
                url.username ||
                url.password
            ) {
                throw new Error('invalid admin URL')
            }
        } catch {
            throw new Error('Simulator admin URL must be loopback')
        }
    }
}
