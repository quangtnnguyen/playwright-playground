# Contract: Product Relationship Map

**Consumers**: impact selection (`config/selection.ts`), flow preflight, the summary reporter, non-coding readers (`relationships/README.md`). **Requirements**: FR-020–FR-025, US5, SC-011.

## Source of truth

`relationships/map.ts` exports one typed constant. Product and surface IDs are typed unions taken from `products/registry.ts`, so a typo fails `tsc`.

```ts
type RelationshipStatus = 'active' | 'planned'

interface Relationship {
    id: string // 'R1'
    caller: SurfaceId
    callee: SurfaceId | `external:${string}`
    purpose: string
    interface: string
    status: RelationshipStatus
    environments: EnvironmentId[] // where it applies
    coveredBy: FlowId[] // must be [] when status is 'planned'
}

interface Flow {
    id: FlowId // 'cr-cancellation'
    title: string
    hops: {
        caller: SurfaceId
        callee: SurfaceId | `external:${string}`
        operation: string
        observable: string
    }[]
    prerequisites: PrerequisiteId[] // per environment, see seed-prerequisites.md
}

interface RelationshipMap {
    relationships: Relationship[]
    flows: Flow[]
    prerequisites: Record<EnvironmentId, EnvironmentPrerequisite[]>
}
```

The initial content is listed in [data-model.md](../data-model.md#relationship) (R1–R5 with R3a/R3b; flow `cr-cancellation`; P1–P6).

## Invariants (enforced by `platform` self-checks)

1. Every `caller` and non-external `callee` exists in the product registry.
2. `planned` ⇒ `coveredBy` is empty. `active` with environments ⇒ every listed flow exists.
3. Every flow ID has a folder `tests/cross-product/<id>/` whose tests carry the `@flow:<id>` tag.
4. Every flow hop is backed by a relationship with the same caller and callee.
5. `relationships/README.md` equals the rendering of `map.ts`. Run `npm run relationships:doc` to regenerate it.

## Impact selection algorithm

```text
applies(R, env) := R.status = active and env ∈ R.environments
                   and R.caller is available in env and (R.callee is external or available in env)

impactedBy(P, env):
  products := {P}
  repeat: for each R with applies(R, env) and R.callee not external and product(R.callee) ∈ products:
            add product(R.caller)
  until no change
  flows := { F eligible in env | P ∈ products(F) }      # eligible: every hop surface available, every hop's relationship applies
  notYetCovered := { R | R.status = planned and (product(R.caller) ∈ products or product(R.callee) ∈ products) }
```

Products whose surfaces are all unavailable in `env` contribute no projects, even when they are reached.

Worked examples (initial map, `local`; R3a and R3b do not apply because `config-ui` is unavailable):

| Request                          | Products                                                 | Flows           | Not yet covered                             |
| -------------------------------- | -------------------------------------------------------- | --------------- | ------------------------------------------- |
| `impactedBy(transformer)`        | transformer, uap-standard-proxy, contracts-routing       | cr-cancellation | R5 (express-recoveries → contracts-routing) |
| `impactedBy(uap-standard-proxy)` | uap-standard-proxy, contracts-routing                    | cr-cancellation | R5                                          |
| `impactedBy(contracts-routing)`  | contracts-routing                                        | cr-cancellation | R5                                          |
| `impactedBy(express-recoveries)` | express-recoveries (no available surfaces → no projects) | —               | R5                                          |

Express Recoveries reaches Contracts Routing only through planned relationship R5, so it is **not** added to the Contracts Routing selection (SC-011).

## Human-readable rendering (`relationships/README.md`)

The file is generated and has three sections:

1. **Relationships**: a table with ID, caller → callee, purpose, interface, status, environments, and covering flows.
2. **Flows**: the ordered hops, and how each hop is observed.
3. **Prerequisites per environment**: the prerequisite, owner, how it is verified, the seed action or manual step, and the product surfaces it needs.
