import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import { buildProjects } from '@config/selection'
import { relationshipMap, type FlowId } from '@relationships/map'

test('product and API selection includes only its dependency', () => {
    const result = buildProjects(local, {
        TEST_PRODUCTS: 'transformer',
        TEST_LAYERS: 'api',
    })
    expect(result.projects.map((project) => project.name)).toEqual([
        'transformer-preflight',
        'transformer-api',
    ])
    expect(
        result.projects.every(
            (project) =>
                !(project.use as { browserName?: string } | undefined)
                    ?.browserName
        )
    ).toBe(true)
})

test('unknown products and layers are refused', () => {
    expect(() => buildProjects(local, { TEST_PRODUCTS: 'unknown' })).toThrow(
        /Unknown TEST_PRODUCTS.*transformer/
    )
    expect(() => buildProjects(local, { TEST_LAYERS: 'unknown' })).toThrow(
        /Unknown TEST_LAYERS.*api/
    )
})

test('unavailable layer selection produces an empty project and notice', () => {
    const result = buildProjects(local, {
        TEST_PRODUCTS: 'transformer',
        TEST_LAYERS: 'ui',
    })
    expect(result.projects.map((project) => project.name)).toEqual([
        'empty-selection',
    ])
    expect(result.notice).toBe(
        'No tests selected: transformer has no ui surface'
    )
})

test('purpose selection composes with flow and product filters', () => {
    const result = buildProjects(local, {
        TEST_PRODUCTS: 'transformer',
        TEST_PURPOSE: 'smoke',
    })

    const flow = result.projects.find(
        (project) => project.name === 'cross-product'
    )!
    const grep = flow.grep as RegExp
    expect(grep.test('case @flow:cr-cancellation @smoke')).toBe(true)
    expect(grep.test('case @flow:cr-cancellation @regression')).toBe(false)
    expect(grep.test('case @flow:other @smoke')).toBe(false)
    expect(() => buildProjects(local, { TEST_PURPOSE: 'unknown' })).toThrow(
        /Unknown TEST_PURPOSE/
    )
})

test('default and cross-product selections exclude ineligible flows', () => {
    const planned = {
        ...relationshipMap.flows[0],
        id: 'planned-future' as FlowId,
    }
    const unavailable = {
        ...relationshipMap.flows[0],
        id: 'unavailable-future' as FlowId,
        hops: relationshipMap.flows[0].hops.map((hop, index) =>
            index === 0
                ? { ...hop, caller: 'express-recoveries.api' as const }
                : hop
        ),
    }
    const added = [planned, unavailable].flatMap((flow) =>
        flow.hops.map((hop, index) => ({
            id: `test-${flow.id}-${index}`,
            caller: hop.caller,
            callee: hop.callee,
            purpose: 'selection test',
            interface: 'HTTP',
            status:
                flow === planned && index === 0
                    ? ('planned' as const)
                    : ('active' as const),
            environments: ['local'],
            coveredBy: flow === planned && index === 0 ? [] : [flow.id],
        }))
    )
    relationshipMap.flows.push(planned, unavailable)
    relationshipMap.relationships.push(...added)
    try {
        for (const vars of [{}, { TEST_LAYERS: 'cross-product' }]) {
            const project = buildProjects(local, vars).projects.find(
                (item) => item.name === 'cross-product'
            )!
            const grep = project.grep as RegExp
            expect(grep).toBeInstanceOf(RegExp)
            expect(grep.test('case @flow:cr-cancellation @smoke')).toBe(true)
            expect(grep.test('case @flow:planned-future @smoke')).toBe(false)
            expect(grep.test('case @flow:unavailable-future @smoke')).toBe(
                false
            )
        }
    } finally {
        for (const flow of [planned, unavailable]) {
            relationshipMap.flows.splice(relationshipMap.flows.indexOf(flow), 1)
        }
        for (const relation of added) {
            relationshipMap.relationships.splice(
                relationshipMap.relationships.indexOf(relation),
                1
            )
        }
    }
})
