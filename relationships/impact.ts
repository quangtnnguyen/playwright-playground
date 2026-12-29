import {
    productOf,
    type Environment,
    type ProductId,
    type SurfaceId,
} from '@products/registry'
import {
    flowEligible,
    flowProducts,
    relationshipApplies,
    relationshipMap,
    type Relationship,
} from '@relationships/map'

export function applies(
    relation: Relationship,
    environment: Environment
): boolean {
    return relationshipApplies(relation, environment)
}

export function impactedBy(product: ProductId, environment: Environment) {
    const impacted = new Set<ProductId>([product])
    let changed = true
    while (changed) {
        changed = false
        for (const relation of relationshipMap.relationships) {
            if (
                !applies(relation, environment) ||
                relation.callee.startsWith('external:')
            )
                continue
            if (impacted.has(productOf(relation.callee as SurfaceId).id)) {
                const caller = productOf(relation.caller).id
                if (!impacted.has(caller)) {
                    impacted.add(caller)
                    changed = true
                }
            }
        }
    }
    const flows = relationshipMap.flows
        .filter(
            (flow) =>
                flowEligible(flow, environment) &&
                flowProducts(flow).includes(product)
        )
        .map((flow) => flow.id)
    const notYetCovered = relationshipMap.relationships
        .filter(
            (relation) =>
                relation.status === 'planned' &&
                (impacted.has(productOf(relation.caller).id) ||
                    (!relation.callee.startsWith('external:') &&
                        impacted.has(
                            productOf(relation.callee as SurfaceId).id
                        )))
        )
        .map((relation) => relation.id)
    return { products: [...impacted], flows, notYetCovered }
}
