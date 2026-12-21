import { devices, type Project } from '@playwright/test'
import {
    productOf,
    products,
    surfaces,
    type Environment,
} from '@products/registry'
import {
    flowEligible,
    flowProducts,
    flowRequiredSurfaces,
    relationshipMap,
} from '@relationships/map'
import { impactedBy } from '@relationships/impact'

export interface ProjectSelection {
    projects: Project[]
    bypassSurfaces: string[]
    unavailableSurfaces: string[]
    notYetCovered: string[]
    notice?: string
}

export function buildProjects(
    environment: Environment,
    vars: Record<string, string | undefined> = {}
): ProjectSelection {
    const parse = (value: string | undefined) =>
        (value ?? '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
    const explicitProducts = parse(vars.TEST_PRODUCTS)
    const selectedLayers = parse(vars.TEST_LAYERS)
    const purpose = vars.TEST_PURPOSE?.trim() || ''
    if (purpose && !['smoke', 'regression'].includes(purpose)) {
        throw new Error(
            `Unknown TEST_PURPOSE: ${purpose}. Known: smoke, regression`
        )
    }
    const productIds = products.map((product) => product.id)
    const impactedProduct = vars.TEST_IMPACTED_BY?.trim() || ''
    if (impactedProduct && explicitProducts.length) {
        throw new Error(
            'TEST_IMPACTED_BY cannot be combined with TEST_PRODUCTS'
        )
    }
    if (
        impactedProduct &&
        !productIds.includes(impactedProduct as (typeof productIds)[number])
    ) {
        throw new Error(
            `Unknown TEST_IMPACTED_BY: ${impactedProduct}. Known: ${productIds.join(', ')}`
        )
    }
    const impact = impactedProduct
        ? impactedBy(
              impactedProduct as (typeof productIds)[number],
              environment
          )
        : undefined
    const selectedProducts = impact?.products ?? explicitProducts
    const layerIds = ['api', 'ui', 'cross-product']
    const unknownProducts = explicitProducts.filter(
        (value) => !productIds.includes(value as (typeof productIds)[number])
    )
    const unknownLayers = selectedLayers.filter(
        (value) => !layerIds.includes(value)
    )
    if (unknownProducts.length) {
        throw new Error(
            `Unknown TEST_PRODUCTS: ${unknownProducts.join(', ')}. Known: ${productIds.join(', ')}`
        )
    }
    if (unknownLayers.length) {
        throw new Error(
            `Unknown TEST_LAYERS: ${unknownLayers.join(', ')}. Known: ${layerIds.join(', ')}`
        )
    }
    const filtered = selectedProducts.length > 0 || selectedLayers.length > 0
    const flows =
        environment.simulator &&
        (!selectedLayers.length || selectedLayers.includes('cross-product'))
            ? relationshipMap.flows.filter(
                  (flow) =>
                      flowEligible(flow, environment) &&
                      (impact
                          ? impact.flows.includes(flow.id)
                          : !selectedProducts.length ||
                            flowProducts(flow).some((product) =>
                                selectedProducts.includes(product)
                            ))
              )
            : []
    const flowSurfaces = new Set(
        flows.flatMap((flow) => flowRequiredSurfaces(flow, environment))
    )
    const flowOwners = new Set([
        ...flows.flatMap(flowProducts),
        ...[...flowSurfaces].map((id) => productOf(id).id),
    ])
    const projects: Project[] = []
    for (const product of products) {
        const selected =
            !selectedProducts.length || selectedProducts.includes(product.id)
        const available = product.surfaces.filter(
            (item) => environment.bindings[item.id]?.available
        )
        const apiAvailable =
            selected &&
            available.some((item) => item.kind === 'api') &&
            (!selectedLayers.length || selectedLayers.includes('api'))
        const uiAvailable =
            selected &&
            available.some((item) => item.kind === 'ui') &&
            (!selectedLayers.length || selectedLayers.includes('ui'))
        if (!apiAvailable && !uiAvailable && !flowOwners.has(product.id))
            continue
        const selectedSurfaces = available.filter(
            (item) =>
                (apiAvailable && item.kind === 'api') ||
                (uiAvailable && item.kind === 'ui') ||
                flowSurfaces.has(item.id)
        )
        const requiresFor = (items: typeof available) =>
            items.flatMap((item) => (item.urlVar ? [item.urlVar] : []))
        const requires = requiresFor(selectedSurfaces)
        const apiSurfaces = available.filter((item) => item.kind === 'api')
        const uiSurfaces = available.filter((item) => item.kind === 'ui')
        const escapeRegex = (value: string) =>
            value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const surfacePattern = selectedSurfaces
            .map((item) => escapeRegex(item.id))
            .join('|')
        const preflight = `${product.id}-preflight`
        projects.push({
            name: preflight,
            default: false,
            testMatch: '**/_setup/preflight.setup.ts',
            grep: new RegExp(
                `(?=.*@preflight:${escapeRegex(product.id)}(?:\\s|$))(?=.*@preflight-surface:(?:${surfacePattern})(?:\\s|$))`
            ),
            metadata: {
                product: product.id,
                layer: 'setup',
                requires,
                surfaces: selectedSurfaces.map((item) => item.id),
            },
        })
        if (apiAvailable) {
            projects.push({
                name: `${product.id}-api`,
                default: true,
                testMatch: `**/${product.id}/api/**/*.spec.ts`,
                dependencies: [preflight],
                metadata: {
                    product: product.id,
                    layer: 'api',
                    requires: requiresFor(apiSurfaces),
                    surfaces: apiSurfaces.map((item) => item.id),
                },
            })
        }
        if (uiAvailable) {
            const realAuth = available.some(
                (item) =>
                    item.kind === 'ui' &&
                    environment.bindings[item.id].authMode === 'real'
            )
            const session = `${product.id}-ui-session`
            if (realAuth) {
                projects.push({
                    name: session,
                    default: false,
                    testMatch: '**/_setup/ui-session.setup.ts',
                    grep: new RegExp(`@ui-session:${product.id}(?:\\s|$)`),
                    dependencies: [preflight],
                    use: { browserName: 'chromium' },
                    metadata: {
                        product: product.id,
                        layer: 'setup',
                        requires: requiresFor(uiSurfaces),
                        surfaces: uiSurfaces.map((item) => item.id),
                    },
                })
            }
            projects.push({
                name: `${product.id}-ui`,
                default: true,
                workers: 1,
                testMatch: `**/${product.id}/ui/**/*.spec.ts`,
                dependencies: [realAuth ? session : preflight],
                use: {
                    ...devices['Desktop Chrome'],
                    browserName: 'chromium',
                    screenshot: 'only-on-failure',
                    trace: 'retain-on-failure',
                },
                metadata: {
                    product: product.id,
                    layer: 'ui',
                    requires: requiresFor(uiSurfaces),
                    surfaces: uiSurfaces.map((item) => item.id),
                },
            })
        }
    }
    if (environment.simulator && (!filtered || flows.length)) {
        projects.push({
            name: 'provider-simulator',
            default: false,
            testMatch: [
                '**/_setup/provider-simulator.setup.ts',
                '**/_setup/tmis-simulator-contract.setup.ts',
            ],
            timeout: 110_000,
            metadata: {
                layer: 'setup',
                requires: ['SIM_ADMIN_URL', 'SIM_PROVIDER_BASE_URL'],
            },
        })
    }
    if (flows.length) {
        const requires = surfaces.flatMap((item) =>
            flowSurfaces.has(item.id) && item.urlVar ? [item.urlVar] : []
        )
        const serial = [...flowSurfaces].some(
            (id) => environment.bindings[id]?.serialRequests
        )
        projects.push({
            name: 'cross-product',
            default: true,
            ...(serial ? { workers: 1 } : {}),
            testMatch: '**/cross-product/**/*.spec.ts',
            dependencies: [
                'provider-simulator',
                ...[...flowOwners].map((product) => `${product}-preflight`),
            ],
            grep: new RegExp(
                `@flow:(?:${flows.map((flow) => flow.id).join('|')})(?:\\s|$)`
            ),
            metadata: {
                layer: 'cross-product',
                surfaces: [...flowSurfaces],
                requires: [
                    ...requires,
                    'SIM_ADMIN_URL',
                    'SIM_PROVIDER_BASE_URL',
                ],
            },
        })
    }
    if (!filtered) {
        projects.push({
            name: 'seed',
            default: false,
            testMatch: '**/_seed/**/*.seed.ts',
            metadata: {
                layer: 'setup',
                requires: [
                    'UAP_CONFIG_API_URL',
                    'CONTRACTS_ROUTING_API_URL',
                    'SIM_ADMIN_URL',
                    'SIM_PROVIDER_BASE_URL',
                    'SIM_REPOINT_FROM',
                ],
            },
        })
        projects.push({
            name: 'platform',
            default: false,
            testMatch: '**/_platform/**/*.spec.ts',
            metadata: { layer: 'platform', requires: [] },
        })
    }
    if (purpose) {
        for (const project of projects) {
            if (
                !['api', 'ui', 'cross-product'].includes(
                    String(project.metadata?.layer)
                )
            )
                continue
            const existing = project.grep
            const purposePattern = `@${purpose}(?:\\s|$)`
            project.grep =
                existing instanceof RegExp
                    ? new RegExp(
                          `(?=.*${existing.source})(?=.*${purposePattern}).*`
                      )
                    : new RegExp(purposePattern)
        }
    }
    let notice: string | undefined
    if (!projects.length) {
        const scope =
            selectedProducts.length === 1 && selectedLayers.length === 1
                ? `${selectedProducts[0]} has no ${selectedLayers[0]} surface`
                : 'no available projects match the selection'
        notice = `No tests selected: ${scope}`
        projects.push({
            name: 'empty-selection',
            testMatch: '**/__empty-selection__/**/*.spec.ts',
            metadata: { layer: 'platform', requires: [] },
        })
    }
    return {
        projects,
        notice,
        notYetCovered: impact?.notYetCovered ?? [],
        bypassSurfaces: surfaces
            .filter(
                (item) =>
                    environment.bindings[item.id]?.available &&
                    environment.bindings[item.id]?.authMode === 'bypass'
            )
            .map((item) => item.id),
        unavailableSurfaces: surfaces
            .filter((item) => !environment.bindings[item.id]?.available)
            .map((item) => item.id),
    }
}
