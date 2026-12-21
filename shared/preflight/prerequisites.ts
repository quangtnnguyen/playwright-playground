import type { APIRequestContext } from '@playwright/test'
import { readVar, settings } from '@config'
import { getLocalConfig } from '@products/contracts-routing/api'
import { getTransformers } from '@products/transformer/api'
import {
    getIntegrators,
    getMapperConfigs,
    getProviderEndpoints,
    getProviders,
} from '@products/uap-standard-proxy/api'
import { tokenFailureReason } from '@shared/auth/token-manager'
import { redactEvidence } from '@shared/reporting/redact'
import type { PrerequisiteId } from '@relationships/map'
import type { ProviderSimulator } from '@simulator/provider-simulator'

export interface PrerequisiteResult {
    id: PrerequisiteId
    status: 'present' | 'missing' | 'unknown'
    reason: string
    /**
     * P8 only: why the token-fault hooks cannot pass although the hooks are active (UAP does not
     * report ProviderToken.Failure). Rows using another hook do not need it.
     */
    tokenFailure?: string
}

export interface PrerequisiteContexts {
    config?: APIRequestContext
    transformer?: APIRequestContext
    contractsRouting?: APIRequestContext
    simulator?: ProviderSimulator
}

interface EndpointGroup {
    prefixPath: string
    providerApiEndpoints: Array<{
        id: string
        endpoint: string
        authRequest?: { url?: string | null } | null
        requestTransformer?: { transformerId?: string | null } | null
        responseTransformer?: { transformerId?: string | null } | null
    }>
}

const routes = ['v1/search', 'v1/cancel/quotes', 'v1/cancel']
const providerId = '14868882622884533813'
const lenderId = '28894464156139754'

function result(
    id: PrerequisiteId,
    status: PrerequisiteResult['status'],
    reason: string
): PrerequisiteResult {
    return { id, status, reason }
}

async function endpoints(
    context: APIRequestContext,
    proxyCode = 'TMIS'
): Promise<EndpointGroup[]> {
    return (await getProviderEndpoints(context, {
        proxyCode,
    })) as EndpointGroup[]
}

function origin(value: string | null | undefined): string | undefined {
    try {
        return value ? new URL(value).origin : undefined
    } catch {
        return undefined
    }
}

export async function checkTmisOrigins(
    context: APIRequestContext,
    expectedUrl: string
): Promise<PrerequisiteResult> {
    try {
        const groups = await endpoints(context)
        const target = origin(expectedUrl)
        for (const route of routes) {
            const group = groups.find(
                (item) => item.prefixPath.replace(/^\/+|\/+$/g, '') === route
            )
            if (!group?.providerApiEndpoints.length) {
                return result('P4', 'missing', `TMIS ${route} endpoint missing`)
            }
            for (const endpoint of group.providerApiEndpoints) {
                if (
                    !target ||
                    origin(endpoint.endpoint) !== target ||
                    origin(endpoint.authRequest?.url) !== target
                ) {
                    return result(
                        'P4',
                        'missing',
                        `TMIS ${route} does not point to the expected origin`
                    )
                }
            }
        }
        return result('P4', 'present', 'TMIS endpoint origins match')
    } catch {
        return result('P4', 'unknown', 'Prerequisite P4 could not be verified')
    }
}

export async function checkSafeTmisRestore(
    context: APIRequestContext,
    expectedUrl: string
): Promise<PrerequisiteResult> {
    const check = await checkTmisOrigins(context, expectedUrl)
    if (check.status !== 'missing') return check
    return result(
        'P4',
        'missing',
        'previous TMIS endpoint origins are not recorded; verify the backup and restore manually'
    )
}

export async function checkPrerequisite(
    id: PrerequisiteId,
    contexts: PrerequisiteContexts
): Promise<PrerequisiteResult> {
    try {
        if (id === 'P1') {
            if (!contexts.contractsRouting)
                return result(
                    id,
                    'unknown',
                    'Contracts Routing context unavailable'
                )
            const config = await getLocalConfig(contexts.contractsRouting)
            const keys = new Set(
                config.items.map((item) => `${item.PK}:${item.SK}`)
            )
            const present = [
                `PROVIDER:${providerId}`,
                `LENDER:${lenderId}`,
                `LINK:PROVIDER#${providerId}#LENDER#${lenderId}`,
            ].every((key) => keys.has(key))
            return result(
                id,
                present ? 'present' : 'missing',
                present
                    ? 'Contracts Routing TMIS configuration present'
                    : 'Contracts Routing TMIS configuration missing'
            )
        }
        if (id === 'P2') {
            const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
            if (!clientId)
                return result(id, 'missing', 'UAP_INTEGRATOR_CLIENT_ID not set')
            if (!contexts.config)
                return result(
                    id,
                    'unknown',
                    'UAP configuration context unavailable'
                )
            const integrators = await getIntegrators(contexts.config)
            const found = integrators.some(
                (item) =>
                    item.auth0Id === clientId &&
                    item.isActive &&
                    (item.hasUnlimitedProviderAccess ||
                        (item.allowedProviderProxyCodes ?? []).includes('TMIS'))
            )
            return result(
                id,
                found ? 'present' : 'missing',
                found ? 'TMIS integrator present' : 'TMIS integrator missing'
            )
        }
        if (id === 'P3') {
            if (!contexts.config || !contexts.transformer)
                return result(
                    id,
                    'unknown',
                    'UAP or Transformer context unavailable'
                )
            const [providers, groups, mappers, transformers, integrators] =
                await Promise.all([
                    getProviders(contexts.config),
                    endpoints(contexts.config),
                    getMapperConfigs(contexts.config),
                    getTransformers(contexts.transformer),
                    getIntegrators(contexts.config),
                ])
            if (!providers.some((item) => item.proxyCode === 'TMIS'))
                return result(id, 'missing', 'TMIS provider missing')
            const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
            const integratorIds = new Set(
                integrators
                    .filter((item) => item.auth0Id === clientId)
                    .map((item) => item.id)
            )
            const transformerIds = new Set(
                transformers.items.map((item) => item.id)
            )
            for (const route of routes) {
                const group = groups.find(
                    (item) =>
                        item.prefixPath.replace(/^\/+|\/+$/g, '') === route
                )
                const valid = group?.providerApiEndpoints.some((item) => {
                    const requestId = item.requestTransformer?.transformerId
                    const responseId = item.responseTransformer?.transformerId
                    return Boolean(
                        requestId &&
                        responseId &&
                        transformerIds.has(requestId) &&
                        transformerIds.has(responseId) &&
                        mappers.some(
                            (mapper) =>
                                mapper.active &&
                                mapper.providerApiEndpointId === item.id &&
                                integratorIds.has(mapper.integratorId)
                        )
                    )
                })
                if (!valid)
                    return result(
                        id,
                        'missing',
                        `TMIS ${route} endpoint, transformers, or integrator mapper missing`
                    )
            }
            return result(
                id,
                'present',
                'TMIS endpoints, transformers, and mappers present'
            )
        }
        if (id === 'P4') {
            if (!contexts.config || !settings.simulator)
                return result(
                    id,
                    'unknown',
                    'UAP or simulator configuration unavailable'
                )
            return checkTmisOrigins(
                contexts.config,
                settings.simulator.providerBaseUrl
            )
        }
        if (id === 'P5') {
            if (!contexts.simulator)
                return result(id, 'unknown', 'Simulator adapter unavailable')
            if (!(await contexts.simulator.health()))
                return result(id, 'missing', 'Simulator is not healthy')
            const present = await contexts.simulator.hasDefaults()
            return result(
                id,
                present ? 'present' : 'missing',
                present
                    ? 'Simulator defaults present'
                    : 'Simulator default mappings missing'
            )
        }
        return result(
            id,
            'unknown',
            'Flow mode is verified by the cancellation response'
        )
    } catch (error) {
        return unavailable(id, error)
    }
}

export const MAZDA_PROVIDER_ID = '14439473524072747789'

export interface ProbeOutcome {
    outcome?: string
    reasonCode?: string
}

/**
 * What the case prerequisites read. The probes send business requests through the flow and
 * release their own VINs; they are injected so the decision logic is testable offline.
 */
export interface CasePrerequisiteDeps {
    config?: APIRequestContext
    contractsRouting?: APIRequestContext
    faultBaseUrl?: string
    /** Status of `POST <faultProbeUrl>/tmis-token-fault` from the runner. */
    faultTokenStatus?: () => Promise<number>
    /** P8 (f): a token-fault-search request and the searches the simulator recorded. */
    hookProbe?: () => Promise<ProbeOutcome & { searches: number }>
    /** P9: the delayed search and quote probes, run in parallel. */
    timeoutProbes?: () => Promise<{ search: ProbeOutcome; quote: ProbeOutcome }>
}

function unavailable(id: PrerequisiteId, error: unknown): PrerequisiteResult {
    const detail =
        error instanceof Error
            ? String(redactEvidence(error.message.split('\n')[0])).slice(0, 160)
            : ''
    const cause =
        tokenFailureReason(error) ||
        (detail ? `request failed: ${detail}` : 'request failed')
    return result(id, 'unknown', `unavailable (${cause})`)
}

async function checkMazda(
    context: APIRequestContext
): Promise<PrerequisiteResult> {
    const config = await getLocalConfig(context)
    const keys = new Set(config.items.map((item) => `${item.PK}:${item.SK}`))
    const present =
        keys.has(`PROVIDER:${MAZDA_PROVIDER_ID}`) &&
        keys.has(`LINK:PROVIDER#${MAZDA_PROVIDER_ID}#LENDER#${lenderId}`)
    return present
        ? result('P7', 'present', 'Mazda provider and lender link present')
        : result(
              'P7',
              'missing',
              `Mazda provider ${MAZDA_PROVIDER_ID} or its lender link missing`
          )
}

async function checkFaultProvider(
    deps: CasePrerequisiteDeps
): Promise<PrerequisiteResult> {
    const config = deps.config!
    const [providers, groups, integrators] = await Promise.all([
        getProviders(config),
        endpoints(config, 'TMISFAULT'),
        getIntegrators(config),
    ])
    if (!providers.some((item) => item.proxyCode === 'TMISFAULT'))
        return result('P8', 'missing', 'TMISFAULT provider missing')
    const listener = origin(deps.faultBaseUrl)
    for (const route of routes) {
        const group = groups.find(
            (item) => item.prefixPath.replace(/^\/+|\/+$/g, '') === route
        )
        if (!group?.providerApiEndpoints.length)
            return result(
                'P8',
                'missing',
                `TMISFAULT ${route} endpoint missing`
            )
        if (
            group.providerApiEndpoints.some(
                (item) =>
                    !listener || origin(item.authRequest?.url) !== listener
            )
        )
            return result(
                'P8',
                'missing',
                `TMISFAULT ${route} token URL is not the fault listener ${deps.faultBaseUrl}`
            )
    }
    const clientId = readVar('UAP_INTEGRATOR_CLIENT_ID')
    const allowed = integrators.some(
        (item) =>
            item.auth0Id === clientId &&
            item.isActive &&
            (item.hasUnlimitedProviderAccess ||
                (item.allowedProviderProxyCodes ?? []).includes('TMISFAULT'))
    )
    if (!allowed)
        return result(
            'P8',
            'missing',
            'the Contracts Routing integrator does not allow TMISFAULT'
        )
    const status = await deps.faultTokenStatus!()
    if (status !== 401)
        return result(
            'P8',
            'missing',
            `fault listener answered ${status || 'nothing'}, not 401 (npm run sim:up; SIM_FAULT_PORT)`
        )
    const probe = await deps.hookProbe!()
    const answer = `${probe.outcome ?? 'no outcome'} / ${probe.reasonCode ?? 'no reason'}`
    if (probe.searches !== 0)
        return result(
            'P8',
            'missing',
            `local fault hook inactive (probe: ${answer}, ${probe.searches} search call(s) at the simulator)`
        )
    if (
        probe.outcome !== 'retry_later' ||
        probe.reasonCode !== 'PROVIDER_TOKEN_FAILURE'
    )
        return {
            ...result('P8', 'present', 'TMISFAULT and local hooks verified'),
            tokenFailure: `hook probe reached TMISFAULT but gave ${answer}, not retry_later / PROVIDER_TOKEN_FAILURE (the UAP build does not report ProviderToken.Failure)`,
        }
    return result('P8', 'present', 'TMISFAULT and local hooks verified')
}

async function checkTimeouts(
    deps: CasePrerequisiteDeps
): Promise<PrerequisiteResult> {
    const { search, quote } = await deps.timeoutProbes!()
    for (const [name, probe, expected, seconds] of [
        ['search', search, 'EXPIRED_BEFORE_CANCEL_DATE', 15],
        ['quote', quote, 'REFUND_BELOW_MINIMUM', 11],
    ] as const) {
        if (probe.reasonCode === expected) continue
        return result(
            'P9',
            'missing',
            probe.reasonCode === 'PROVIDER_TIMEOUT'
                ? `effective ${name} timeout not above ${seconds} s`
                : `${name} timeout probe gave ${probe.outcome ?? 'no outcome'} / ${probe.reasonCode ?? 'no reason'}`
        )
    }
    return result('P9', 'present', 'raised search and quote timeouts verified')
}

/** P7–P9: checked only by the cases that require them (contracts/prerequisites.md). */
export async function checkCasePrerequisite(
    id: 'P7' | 'P8' | 'P9',
    deps: CasePrerequisiteDeps
): Promise<PrerequisiteResult> {
    try {
        if (id === 'P7') {
            if (!deps.contractsRouting)
                return result(id, 'unknown', 'unavailable (Contracts Routing)')
            return await checkMazda(deps.contractsRouting)
        }
        if (id === 'P8') {
            if (
                !deps.config ||
                !deps.faultTokenStatus ||
                !deps.hookProbe ||
                !deps.faultBaseUrl
            )
                return result(id, 'unknown', 'unavailable (UAP or simulator)')
            return await checkFaultProvider(deps)
        }
        if (!deps.timeoutProbes)
            return result(id, 'unknown', 'unavailable (Contracts Routing)')
        return await checkTimeouts(deps)
    } catch (error) {
        return unavailable(id, error)
    }
}
