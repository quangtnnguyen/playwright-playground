import { test, expect } from '@fixtures'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import path from 'path'
import { readVar } from '@config'
import { surfaces } from '@products/registry'
import { relationshipMap } from '@relationships/map'
import { renderRelationshipMap } from '@relationships/render'

test('relationships and flow hops reference valid, active boundaries', () => {
    const surfaceIds = new Set(surfaces.map((surface) => surface.id))
    const flowIds = new Set(relationshipMap.flows.map((flow) => flow.id))
    expect(
        new Set(relationshipMap.relationships.map((relation) => relation.id))
            .size
    ).toBe(relationshipMap.relationships.length)
    for (const relation of relationshipMap.relationships) {
        expect(surfaceIds.has(relation.caller)).toBe(true)
        if (!relation.callee.startsWith('external:')) {
            expect(
                surfaceIds.has(relation.callee as typeof relation.caller)
            ).toBe(true)
        }
        if (relation.status === 'planned')
            expect(relation.coveredBy).toEqual([])
        for (const flow of relation.coveredBy)
            expect(flowIds.has(flow)).toBe(true)
    }
    for (const flow of relationshipMap.flows) {
        for (const hop of flow.hops) {
            expect(
                relationshipMap.relationships.some(
                    (relation) =>
                        relation.caller === hop.caller &&
                        relation.callee === hop.callee &&
                        relation.status === 'active' &&
                        relation.coveredBy.includes(flow.id)
                )
            ).toBe(true)
        }
        for (const id of flow.prerequisites) {
            expect(
                relationshipMap.prerequisites.local.some(
                    (prerequisite) => prerequisite.id === id
                )
            ).toBe(true)
        }
    }
    for (const prerequisites of Object.values(relationshipMap.prerequisites)) {
        for (const prerequisite of prerequisites) {
            for (const surfaceId of prerequisite.surfaces) {
                expect(surfaceIds.has(surfaceId)).toBe(true)
            }
        }
    }
})

test('relationship flows have a tagged suite', () => {
    for (const flow of relationshipMap.flows) {
        const directory = path.resolve('tests', 'cross-product', flow.id)
        expect(
            existsSync(directory),
            `missing flow directory: ${flow.id}`
        ).toBe(true)
        const specs = readdirSync(directory).filter((file) =>
            file.endsWith('.spec.ts')
        )
        expect(specs.length).toBeGreaterThan(0)
        // Case-table suites inherit the flow tag from the suite's shared module.
        const sources = readdirSync(directory).filter((file) =>
            file.endsWith('.ts')
        )
        expect(
            sources.some((file) =>
                readFileSync(path.join(directory, file), 'utf8').includes(
                    `'@flow:${flow.id}'`
                )
            )
        ).toBe(true)
    }
})

test('relationship map document matches the registry', () => {
    const file = path.resolve('relationships', 'README.md')
    const rendered = renderRelationshipMap()
    if (readVar('RELATIONSHIPS_DOC') === 'write')
        writeFileSync(file, rendered, 'utf8')
    expect(existsSync(file), 'run npm run relationships:doc').toBe(true)
    expect(readFileSync(file, 'utf8')).toBe(rendered)
})
