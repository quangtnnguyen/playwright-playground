import {
    FALLBACK_MAPPING_ID,
    JSON_TOKEN_MAPPING_ID,
    TOKEN_MAPPING_ID,
    defaultMappings,
} from '@simulator/tmis/defaults'
import {
    ECHO_AGREEMENT_NUMBER,
    ECHO_CANCEL_DATE,
    EXACT_PATTERN,
    VIN_FROM_SCENARIO,
    type TmisReply,
} from '@simulator/tmis/replies'
import type { TmisScenario } from '@simulator/tmis/scenarios'
import type { MappingSpec, ProviderProfile } from '@simulator/engine'
import { assertVin } from '@simulator/engine'
import { providerRoute } from '@simulator/provider-routes'

const SCENARIO_PRIORITY = 10

export interface RecordedCall {
    operation: 'search' | 'quote' | 'cancel'
    body: unknown
    headers: Record<string, string>
    /** Whether the provider request carried Authorization (never its value). */
    authorizationPresent: boolean
    loggedAt: string
}

function echo(path: string): string {
    return `{{jsonPath request.body '$.agreementCancelQuoteRequests[0].${path}'}}`
}

/** The WireMock `response` for a reply (contracts/simulator-replies.md). */
export function toWireMockResponse(
    reply: TmisReply,
    vin: string
): Record<string, unknown> {
    if (reply.kind === 'drop') {
        return { status: 200, headers: { 'X-Pwt-Fault': 'drop' } }
    }
    const delay = reply.delayMs ? { fixedDelayMilliseconds: reply.delayMs } : {}
    if (reply.kind === 'raw') {
        return {
            status: reply.status,
            body: reply.text,
            headers: { 'Content-Type': reply.contentType },
            ...delay,
        }
    }
    let body = JSON.stringify(reply.body)
        .replace(EXACT_PATTERN, '$1')
        .split(JSON.stringify(VIN_FROM_SCENARIO))
        .join(JSON.stringify(vin))
    const templated =
        body.includes(ECHO_AGREEMENT_NUMBER) || body.includes(ECHO_CANCEL_DATE)
    body = body
        .split(ECHO_AGREEMENT_NUMBER)
        .join(echo('agreementNumber'))
        .split(ECHO_CANCEL_DATE)
        .join(echo('cancelDate'))
    return {
        status: reply.status,
        body,
        headers: { 'Content-Type': 'application/json' },
        ...(templated ? { transformers: ['response-template'] } : {}),
        ...delay,
    }
}

export function scenarioReplies(scenario: TmisScenario): TmisReply[] {
    return [
        scenario.search.firstPass,
        scenario.search.secondPass,
        scenario.quote,
        scenario.cancel,
    ].filter((reply): reply is TmisReply => Boolean(reply))
}

function vinPattern(vin: string): string {
    assertVin(vin)
    return `$[?(@.vin == '${vin}')]`
}

function simple(
    vin: string,
    operation: 'quote' | 'cancel',
    reply: TmisReply
): MappingSpec {
    return {
        request: {
            method: 'POST',
            urlPath: `/tmis-${operation}`,
            bodyPatterns: [{ matchesJsonPath: vinPattern(vin) }],
        },
        response: toWireMockResponse(reply, vin),
        priority: SCENARIO_PRIORITY,
    }
}

function search(vin: string, pass: string, reply: TmisReply): MappingSpec {
    return {
        request: {
            method: 'POST',
            urlPath: '/tmis-search',
            bodyPatterns: [
                { matchesJsonPath: vinPattern(vin) },
                { matchesJsonPath: `$[?(@.coreSystems == '${pass}')]` },
            ],
        },
        response: toWireMockResponse(reply, vin),
        priority: SCENARIO_PRIORITY,
    }
}

/** TMIS: search (two passes), quote, and cancel, keyed by the VIN in each request body. */
export const tmisProfile: ProviderProfile<TmisScenario, RecordedCall> = {
    route: providerRoute('tmis'),
    defaultMappings,
    defaultMappingIds: [
        TOKEN_MAPPING_ID,
        JSON_TOKEN_MAPPING_ID,
        FALLBACK_MAPPING_ID,
    ],
    mappings(scenario) {
        const specs = [search(scenario.vin, '', scenario.search.firstPass)]
        if (scenario.search.secondPass)
            specs.push(search(scenario.vin, 'Y', scenario.search.secondPass))
        if (scenario.quote)
            specs.push(simple(scenario.vin, 'quote', scenario.quote))
        if (scenario.cancel)
            specs.push(simple(scenario.vin, 'cancel', scenario.cancel))
        return specs
    },
    delays(scenario) {
        return scenarioReplies(scenario).flatMap((reply) =>
            reply.kind !== 'drop' && reply.delayMs ? [reply.delayMs] : []
        )
    },
    journalPattern(vin) {
        return {
            method: 'POST',
            urlPathPattern: '/tmis-(search|quote|cancel)',
            bodyPatterns: [{ matchesJsonPath: vinPattern(vin) }],
        }
    },
    toCall(entry) {
        const match = entry.url.match(/^\/tmis-(search|quote|cancel)(?:\?|$)/)
        if (!match) return undefined
        return {
            operation: match[1] as RecordedCall['operation'],
            body: entry.body,
            headers: entry.headers,
            authorizationPresent: entry.authorizationPresent,
            loggedAt: entry.loggedAt,
        }
    },
    routeProbePattern(marker) {
        return {
            method: 'GET',
            urlPath: '/tmis-search',
            queryParameters: { pwtRouteProbe: { equalTo: marker } },
        }
    },
}
