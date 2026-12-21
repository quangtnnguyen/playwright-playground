import {
    productOf,
    type Environment,
    type EnvironmentId,
    type ProductId,
    type SurfaceId,
} from '@products/registry'

export type FlowId = 'cr-cancellation'
export type PrerequisiteId =
    | 'P1'
    | 'P2'
    | 'P3'
    | 'P4'
    | 'P5'
    | 'P6'
    | 'P7'
    | 'P8'
    | 'P9'
export type ExternalId = `external:${string}`

export interface Relationship {
    id: string
    caller: SurfaceId
    callee: SurfaceId | ExternalId
    purpose: string
    interface: string
    status: 'active' | 'planned'
    environments: EnvironmentId[]
    coveredBy: FlowId[]
}

export interface Flow {
    id: FlowId
    title: string
    hops: Array<{
        caller: SurfaceId
        callee: SurfaceId | ExternalId
        operation: string
        observable: string
    }>
    prerequisites: PrerequisiteId[]
    /** Checked only by the cases that require them, never by the flow preflight. */
    casePrerequisites: PrerequisiteId[]
}

export interface EnvironmentPrerequisite {
    id: PrerequisiteId
    environment: EnvironmentId
    owner: string
    verify: PrerequisiteId
    seed: 'create' | 'repoint' | 'manual'
    description: string
    surfaces: SurfaceId[]
}

export interface RelationshipMap {
    relationships: Relationship[]
    flows: Flow[]
    prerequisites: Record<string, EnvironmentPrerequisite[]>
}

export const relationshipMap: RelationshipMap = {
    relationships: [
        {
            id: 'R1',
            caller: 'contracts-routing.api',
            callee: 'uap-standard-proxy.proxy-runtime',
            purpose: 'Route contract cancellation operations to the provider',
            interface: 'REST search, quote, and cancel',
            status: 'active',
            environments: ['local'],
            coveredBy: ['cr-cancellation'],
        },
        {
            id: 'R2',
            caller: 'uap-standard-proxy.proxy-runtime',
            callee: 'transformer.api',
            purpose: 'Transform provider requests and responses',
            interface: 'REST evaluate',
            status: 'active',
            environments: ['local'],
            coveredBy: ['cr-cancellation'],
        },
        {
            id: 'R3a',
            caller: 'uap-standard-proxy.config-ui',
            callee: 'uap-standard-proxy.config-api',
            purpose: 'Manage proxy configuration',
            interface: 'REST configuration API',
            status: 'active',
            environments: [],
            coveredBy: [],
        },
        {
            id: 'R3b',
            caller: 'uap-standard-proxy.config-ui',
            callee: 'transformer.api',
            purpose: 'Manage transformer configuration',
            interface: 'REST Transformer API',
            status: 'active',
            environments: [],
            coveredBy: [],
        },
        {
            id: 'R4',
            caller: 'uap-standard-proxy.proxy-runtime',
            callee: 'external:tmis-provider',
            purpose: 'Call the TMIS provider',
            interface: 'HTTPS REST token, search, quote, and cancel',
            status: 'active',
            environments: ['local'],
            coveredBy: ['cr-cancellation'],
        },
        {
            id: 'R5',
            caller: 'express-recoveries.api',
            callee: 'contracts-routing.api',
            purpose: 'Submit cancellation requests',
            interface: 'REST cancellation',
            status: 'planned',
            environments: ['local'],
            coveredBy: [],
        },
    ],
    flows: [
        {
            id: 'cr-cancellation',
            title: 'Contracts Routing cancellation via TMIS',
            hops: [
                {
                    caller: 'contracts-routing.api',
                    callee: 'uap-standard-proxy.proxy-runtime',
                    operation: 'search, quote, cancel',
                    observable: 'Contracts Routing response and logs',
                },
                {
                    caller: 'uap-standard-proxy.proxy-runtime',
                    callee: 'transformer.api',
                    operation: 'evaluate',
                    observable: 'transformed response and error details',
                },
                {
                    caller: 'uap-standard-proxy.proxy-runtime',
                    callee: 'external:tmis-provider',
                    operation: 'token, search, quote, cancel',
                    observable: 'simulator request journal',
                },
            ],
            prerequisites: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'],
            casePrerequisites: ['P7', 'P8', 'P9'],
        },
    ],
    prerequisites: {
        local: [
            {
                id: 'P1',
                environment: 'local',
                owner: 'cr-migrations',
                verify: 'P1',
                seed: 'manual',
                description:
                    'Contracts Routing TMIS provider, lender, and link',
                surfaces: ['contracts-routing.api'],
            },
            {
                id: 'P2',
                environment: 'local',
                owner: 'this repository',
                verify: 'P2',
                seed: 'create',
                description: 'UAP integrator for the Contracts Routing client',
                surfaces: ['uap-standard-proxy.config-api'],
            },
            {
                id: 'P3',
                environment: 'local',
                owner: 'uap-migrations and TMIS onboarding',
                verify: 'P3',
                seed: 'manual',
                description:
                    'TMIS provider, endpoints, transformers, and mappers',
                surfaces: ['uap-standard-proxy.config-api', 'transformer.api'],
            },
            {
                id: 'P4',
                environment: 'local',
                owner: 'this repository',
                verify: 'P4',
                seed: 'repoint',
                description:
                    'TMIS endpoint and authentication origins point to the simulator',
                surfaces: ['uap-standard-proxy.config-api'],
            },
            {
                id: 'P5',
                environment: 'local',
                owner: 'this repository',
                verify: 'P5',
                seed: 'manual',
                description: 'Simulator is healthy and has default mappings',
                surfaces: [],
            },
            {
                id: 'P6',
                environment: 'local',
                owner: '.env.docker',
                verify: 'P6',
                seed: 'manual',
                description: 'Contracts Routing runs in flow mode',
                surfaces: ['contracts-routing.api'],
            },
            {
                id: 'P7',
                environment: 'local',
                owner: 'cr-migrations',
                verify: 'P7',
                seed: 'manual',
                description:
                    'Mazda provider 14439473524072747789 and its link to lender 28894464156139754 (T002 cases)',
                surfaces: ['contracts-routing.api'],
            },
            {
                id: 'P8',
                environment: 'local',
                owner: 'uap-migrations and fis-local docker_server.py',
                verify: 'P8',
                seed: 'manual',
                description:
                    'TMISFAULT provider, endpoints, and integrator permission; token URL on the simulator fault listener; local stack hooks active (hook cases)',
                surfaces: [
                    'uap-standard-proxy.config-api',
                    'contracts-routing.api',
                ],
            },
            {
                id: 'P9',
                environment: 'local',
                owner: 'fis-local compose',
                verify: 'P9',
                seed: 'manual',
                description:
                    'Effective search timeout above 15 s and quote timeout above 11 s (time-budget cases)',
                surfaces: ['contracts-routing.api'],
            },
        ],
    },
}

export function relationshipApplies(
    relation: Relationship,
    environment: Environment
): boolean {
    return (
        relation.status === 'active' &&
        relation.environments.includes(environment.id) &&
        Boolean(environment.bindings[relation.caller]?.available) &&
        (relation.callee.startsWith('external:') ||
            Boolean(
                environment.bindings[relation.callee as SurfaceId]?.available
            ))
    )
}

export function flowProducts(flow: Flow): ProductId[] {
    const result = new Set<ProductId>()
    for (const hop of flow.hops) {
        result.add(productOf(hop.caller).id)
        if (!hop.callee.startsWith('external:'))
            result.add(productOf(hop.callee as SurfaceId).id)
    }
    return [...result]
}

export function flowRequiredSurfaces(
    flow: Flow,
    environment: Environment
): SurfaceId[] {
    const result = new Set<SurfaceId>()
    for (const hop of flow.hops) {
        result.add(hop.caller)
        if (!hop.callee.startsWith('external:')) {
            result.add(hop.callee as SurfaceId)
        }
    }
    for (const prerequisite of relationshipMap.prerequisites[environment.id] ??
        []) {
        if (flow.prerequisites.includes(prerequisite.id)) {
            for (const surfaceId of prerequisite.surfaces) result.add(surfaceId)
        }
    }
    return [...result]
}

export function flowEligible(flow: Flow, environment: Environment): boolean {
    return flow.hops.every((hop) =>
        relationshipMap.relationships.some(
            (relation) =>
                relation.caller === hop.caller &&
                relation.callee === hop.callee &&
                relation.coveredBy.includes(flow.id) &&
                relationshipApplies(relation, environment)
        )
    )
}
