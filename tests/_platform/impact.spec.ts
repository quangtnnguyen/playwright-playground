import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import { buildProjects } from '@config/selection'
import {
    products,
    productOf,
    type ProductId,
    type SurfaceId,
} from '@products/registry'
import { impactedBy } from '@relationships/impact'
import { relationshipMap } from '@relationships/map'

test('impact selection follows the four documented local examples', () => {
    const cases: Array<[ProductId, ProductId[], string[]]> = [
        [
            'transformer',
            ['transformer', 'uap-standard-proxy', 'contracts-routing'],
            ['cr-cancellation'],
        ],
        [
            'uap-standard-proxy',
            ['uap-standard-proxy', 'contracts-routing'],
            ['cr-cancellation'],
        ],
        ['contracts-routing', ['contracts-routing'], ['cr-cancellation']],
        ['express-recoveries', ['express-recoveries'], []],
    ]
    for (const [product, expectedProducts, expectedFlows] of cases) {
        const result = impactedBy(product, local)
        expect(result.products.sort()).toEqual(expectedProducts.sort())
        expect(result.flows).toEqual(expectedFlows)
        expect(result.notYetCovered).toEqual(['R5'])
    }
})

test('impact selection includes active dependents and excludes planned-only products', () => {
    for (const product of products) {
        const result = impactedBy(product.id, local)
        const expected = new Set<ProductId>([product.id])
        let previous = -1
        while (previous !== expected.size) {
            previous = expected.size
            for (const relation of relationshipMap.relationships) {
                if (
                    relation.status !== 'active' ||
                    !relation.environments.includes(local.id) ||
                    !local.bindings[relation.caller].available ||
                    relation.callee.startsWith('external:') ||
                    !local.bindings[relation.callee as SurfaceId].available
                )
                    continue
                if (expected.has(productOf(relation.callee as SurfaceId).id)) {
                    expected.add(productOf(relation.caller).id)
                }
            }
        }
        expect(result.products.sort()).toEqual([...expected].sort())
        const selection = buildProjects(local, { TEST_IMPACTED_BY: product.id })
        for (const candidate of products) {
            const availableApi = candidate.surfaces.some(
                (surface) =>
                    surface.kind === 'api' &&
                    local.bindings[surface.id].available
            )
            expect(
                selection.projects.some(
                    (project) => project.name === `${candidate.id}-api`
                )
            ).toBe(expected.has(candidate.id) && availableApi)
        }
        expect(
            selection.projects.some(
                (project) => project.name === 'cross-product'
            )
        ).toBe(result.flows.length > 0)
    }
})

test('impact selection refuses unknown IDs and conflicting product filters', () => {
    expect(() => buildProjects(local, { TEST_IMPACTED_BY: 'unknown' })).toThrow(
        /Unknown TEST_IMPACTED_BY/
    )
    expect(() =>
        buildProjects(local, {
            TEST_IMPACTED_BY: 'transformer',
            TEST_PRODUCTS: 'transformer',
        })
    ).toThrow('TEST_IMPACTED_BY cannot be combined with TEST_PRODUCTS')
})
