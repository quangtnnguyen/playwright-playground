# Contract: Resource Tracking & Cleanup Artifacts

**Consumers**: typed `create*` and `delete*` helpers, tests that create resources with raw calls, `global-teardown.ts`, and engineers who run the generated scripts. **Requirements**: FR-026–FR-029, SC-010.

## Tracking API (`shared/tracking/resource-tracker.ts`)

```ts
trackResource(input: {
    product: ProductId
    type: string            // product-scoped type, validated against the product's CleanupStrategy
    id: string
    description: string     // no secrets, no personal data
    parent?: { type: string; id: string }   // for embedded resources (api-version, provider-endpoint inside api-config)
    label?: string          // the existing spec-tag argument; defaults to the spec file's base name
}): void

markCleaned(input: { product: ProductId; type: string; id: string }): void
```

- **Every successful creation is recorded (FR-027).**
    - Typed `create*` helpers always call `trackResource`. The old optional spec-tag argument is now only a label.
    - **Seed prerequisites**: resources created by the `seed` project in apply mode (label `seed-prerequisites`) are recorded, but left out of per-run scripts. Their cleanup path is `npm run seed:restore` ([seed-prerequisites.md](./seed-prerequisites.md#guarantees)).
    - A test that creates a resource with a raw call (the request under test, for example mapper TC-4.1) MUST call `trackResource` with the returned ID.
- Typed `delete*` helpers call `markCleaned` after a 2xx or 404 response. A soft delete (the document persists) is **not** marked cleaned.
- `runId`, `environment`, `testTitle`, and `createdAt` are added automatically from `TEST_RUN_ID`, `TEST_ENV`, and `test.info()`.
- When the environment has `allowsDataChanges: false`, `trackResource` and the typed mutating helpers throw `Data changes are not allowed in <env>` (FR-009).
- **Storage**: append-only NDJSON events (`created` or `cleaned`) in `.test-runs/<runId>/resources.ndjson` (gitignored). Each line is a small atomic append, so one file per run is safe across workers.
- **Platform check**: every `create*` helper in `products/*/api` calls `trackResource`, and every test that issues a raw `POST` to a create route references `trackResource`.

## Cleanup strategies (per product)

| Product              | Store                      | Types → collection (local prefix)                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uap-standard-proxy` | Mongo `fis-config`         | `provider` → `providers`; `integrator` → `integrators`; `api-config` → `apis` (removing it removes embedded versions and endpoints; embedded records are listed under their parent); `mapper-config` → `mapperConfigs`, with `mapper-snapshot` records listed under their parent mapper config (storage verified on first use; if snapshots turn out to have their own collection, add it here and in data-model.md) (prefix `''`). `onboardProvider` records the `provider` it creates. |
| `transformer`        | Mongo `fis-config`         | `transformer` → `<prefix>transformers` (prefix `xtrans` in `local`; exact collection name verified on first use)                                                                                                                                                                                                                                                                                                                                                                         |
| `contracts-routing`  | DynamoDB (migration-owned) | none: tests create nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `express-recoveries` | MySQL                      | defined when the product's surfaces join (generated SQL script)                                                                                                                                                                                                                                                                                                                                                                                                                          |

Deletion order within a script: mapper configs → API configs → integrators → providers → transformers. This preserves today's reference-safe order.

## Generated artifacts (`global-teardown.ts`)

- The tracker events are reduced to resources still **needing cleanup**: created and not cleaned, including soft-deleted ones. Resources whose parent is cleaned are dropped.
- The path is `db-cleanup-scripts/<env>/<product>/<yyyy-mm-dd>-<runId>.js`. There is one file per product per run, written only when that product has resources still needing cleanup. Files are never merged across runs (FR-028).
- The console summary shows created / cleaned-in-suite / needing-script counts per product, then one line per script: `[cleanup] Created → db-cleanup-scripts/local/uap-standard-proxy/2026-12-17-<runId>.js (n resources)`.

Script header (mongosh):

```js
// Cleanup script — product: uap-standard-proxy | env: local | run: 20261217-101500-a1b2c3
// Generated: <ISO time> | Resources: <n> | Tests: <labels>
// Run: mongosh "mongodb://localhost:27018/?directConnection=true" --file <this file>
const DB_NAME = 'fis-config'
const COLLECTION_PREFIX = '' // from the environment map; do not edit
// <per-type listing: id, description, created, creating test, soft-deleted?>
```

The body is `db.getSiblingDB(DB_NAME).getCollection(COLLECTION_PREFIX + '<collection>').deleteMany({ _id: { $in: [ObjectId('…'), …] } })` for each non-empty type.

**Housekeeping**: `.test-runs/<runId>/` is deleted after its scripts are written. Generated scripts are kept until engineers delete them.

## Concurrency guarantee (SC-010)

Two runs always have different generated `runId`s, so they use different tracker files and different script files. A `platform` self-check simulates two run IDs writing at the same time and asserts that every record appears in exactly one run's output.
