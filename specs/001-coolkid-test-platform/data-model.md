# Data Model: CoolKid Multi-Product API & UI Test Platform

**Feature**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md) | **Date**: 2026-12-17

The suite owns no database. These entities are TypeScript types and in-repository data (registries, maps), plus run artifacts written as files. Identifiers are kebab-case strings, unless stated otherwise.

## Overview

```text
Product 1─* ProductSurface *─1 (per Environment) SurfaceBinding ─0..1 Identity ─1 IdentityProvider
Product 1─1 CleanupStrategy
Relationship: callerSurface ─▶ calleeSurface | external dependency      (status: active | planned)
Flow *─* Product (via Hops) ; Flow 1─* EnvironmentPrerequisite (per Environment)
Test run 1─* TrackedResource ; Test run 1─1 RunSummary
ProviderScenario 1─* SimulatorStub ; ProviderScenario 1─* RecordedCall
TestPlan 1─* TestCase  (one plan per *.spec.ts)
```

## Entities

### Product

| Field      | Type                                                                                   | Rules                                                       |
| ---------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `id`       | `'express-recoveries' \| 'uap-standard-proxy' \| 'transformer' \| 'contracts-routing'` | Unique. Used in project names, tags (`@<id>`), and folders. |
| `name`     | string                                                                                 | Display name.                                               |
| `owner`    | string                                                                                 | Owning team (documentation).                                |
| `surfaces` | `ProductSurface[]`                                                                     | At least one.                                               |
| `cleanup`  | `CleanupStrategy`                                                                      | Required when any test can create resources in the product. |

Registration (`products/registry.ts`) is the only change needed to add a product (FR-002). A product's projects are generated only for surfaces that are available in the selected environment.

### ProductSurface

| Field                   | Type                                                        | Rules                                                                                                 |
| ----------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `id`                    | string                                                      | `<product>.<surface>`, for example `uap-standard-proxy.config-api`. Unique.                           |
| `product`               | Product id                                                  | Owner.                                                                                                |
| `kind`                  | `'api' \| 'ui'`                                             | Determines the layer (`<product>-api` or `<product>-ui` project).                                     |
| `basePath`              | string?                                                     | Route prefix, for example `proxy-configs/v1` or `transformers/v1`.                                    |
| `health`                | `{ path: string; expectStatus: number; timeoutMs: number }` | Used by preflight. The default timeout is 5000 ms.                                                    |
| `alternativeIdentities` | Identity id[]?                                              | Explicit same-product identities permitted in addition to the environment binding's primary identity. |

Registered surfaces:

- `uap-standard-proxy.config-api`, `uap-standard-proxy.proxy-runtime`, `uap-standard-proxy.config-ui`
- `transformer.api`
- `contracts-routing.api`
- `express-recoveries.api`, `express-recoveries.web`, `express-recoveries.legacy-web`

### Environment

| Field               | Type                                | Rules                                                                                                                                           |
| ------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | string                              | Selected by `TEST_ENV`; the default is `local`. Unknown IDs are refused and the error lists the known IDs. Only `local` exists in this release. |
| `allowsDataChanges` | boolean                             | `false` makes typed mutating helpers and the tracker throw (FR-009). `local` is `true`. Production is never defined with `true`.                |
| `bindings`          | `Record<surfaceId, SurfaceBinding>` | Every registered surface has a binding, even when unavailable.                                                                                  |
| `identityProviders` | `Record<id, IdentityProvider>`      | See below.                                                                                                                                      |
| `cleanupTargets`    | `Record<productId, CleanupTarget>`  | Connection hint, database, and collection prefix per product data store.                                                                        |
| `simulator`         | `SimulatorBinding?`                 | Present when flows can run.                                                                                                                     |

**Validation (in `config/validate.ts`, called from `global-setup.ts`)**:

- A binding with `authMode: 'bypass'` in any environment other than `local` → refuse the run (FR-012a).
- In `local`, every resolved surface URL must be loopback (`localhost`, `127.0.0.1`, `::1`) → otherwise refuse (FR-009).
- A legacy URL key (`BASE_URL`, `PROXY_BASE_URL`, `TRANSFORMER_BASE_URL`, `CONFIG_API_BASE_PATH`) is set → refuse, naming the replacement key.
- A selected project (from `config.filteredProjects` plus dependencies) whose `metadata.requires` settings are missing → `globalSetup` throws before any test runs, naming the project, product, and variables (FR-008).
- Projects that are not selected require nothing.

### SurfaceBinding (Environment × ProductSurface)

| Field         | Type                 | Rules                                                                                                                       |
| ------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `available`   | boolean              | `false` → no project or tests are generated. The summary lists the surface as "not available in `<env>`".                   |
| `baseUrl`     | URL                  | Default from the environment file. It can be overridden with `<SURFACE>_URL` (FR-007); for example `UAP_CONFIG_API_URL`.    |
| `authMode`    | `'real' \| 'bypass'` | `bypass` → auth and authorization tests are skipped with "real sign-in disabled", and the surface is listed in the summary. |
| `identity`    | Identity id?         | Required when `authMode` is `real` and the surface needs credentials.                                                       |
| `bypassToken` | string?              | For API bypass surfaces (Contracts Routing `local`: `local`). Not a credential.                                             |

`local` bindings:

| Surface                                         | `available` | `baseUrl`               | `authMode` | `identity`                         |
| ----------------------------------------------- | ----------- | ----------------------- | ---------- | ---------------------------------- |
| `uap-standard-proxy.config-api`                 | yes         | `http://localhost:5002` | real       | `uap-config-admin`                 |
| `uap-standard-proxy.proxy-runtime`              | yes         | `http://localhost:5176` | real       | `uap-integrator-contracts-routing` |
| `transformer.api`                               | yes         | `http://localhost:5000` | real       | `transformer-admin`                |
| `contracts-routing.api`                         | yes         | `http://localhost:8080` | bypass     | —                                  |
| `uap-standard-proxy.config-ui`                  | no          | —                       | —          | —                                  |
| `express-recoveries.api`, `.web`, `.legacy-web` | no          | —                       | —          | —                                  |

### IdentityProvider and Identity

| IdentityProvider field | Type               | Rules                                                        |
| ---------------------- | ------------------ | ------------------------------------------------------------ |
| `id`                   | string             | Example: `auth0-dev`.                                        |
| `tokenUrl`             | URL                | From `AUTH0_TOKEN_URL`, with legacy fallback `AUTH_URL`.     |
| `audience`             | string             | From `AUTH0_AUDIENCE`, with legacy fallback `AUTH_AUDIENCE`. |
| `bodyFormat`           | `'json' \| 'form'` | Auth0 uses `json`; Cognito (later) uses `form`.              |

| Identity field                      | Type                | Rules                                                                                                                                                                                                                                      |
| ----------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                | string              | `uap-config-admin`, `transformer-admin`, `uap-integrator-contracts-routing`, and `uap-config-reader` (UAP configuration API, `read:configs` only, used by the 403 "lacks `write:configs`" cases). UI roles are added with the UI surfaces. |
| `provider`                          | IdentityProvider id | —                                                                                                                                                                                                                                          |
| `clientIdVars` / `clientSecretVars` | string[]            | Checked in order. The first is the canonical name, and later entries are **explicitly declared** legacy fallbacks (never implicit sharing; FR-010).                                                                                        |
| `scopes`                            | string[]            | Documentation and an optional token check.                                                                                                                                                                                                 |
| `role` / `tenant`                   | string?             | For UI users (later).                                                                                                                                                                                                                      |

**State**: `available` (all variables set) or `missing`. `missing` → `requireIdentity()` skips with the reason `missing identity <product>/<identity>: set <VARS>`; real-auth authentication and authorization cases pass `{ authCase: true }` and are blocked (FR-012). Tokens are cached per identity and credential configuration in each worker and shared in memory across the run; concurrent acquisitions are coalesced and refresh occurs shortly before expiry. Tokens are never logged or persisted by the broker.

### Relationship

| Field          | Type                      | Rules                                                                                                        |
| -------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`           | string                    | `R1`, `R2`, and so on.                                                                                       |
| `caller`       | surface id                | Must exist in the registry.                                                                                  |
| `callee`       | surface id \| external id | External IDs, such as `external:tmis-provider`, are documented but ignored by impact selection.              |
| `purpose`      | string                    | Required (FR-020).                                                                                           |
| `interface`    | string                    | Required. Example: `HTTPS REST /v1/search, /v1/cancel/quotes, /v1/cancel (X-Api-Provider)`.                  |
| `status`       | `'active' \| 'planned'`   | `planned` → excluded from preflight, flows, and impact selection, and listed as "not yet covered" (FR-021a). |
| `environments` | Environment id[]          | Where the relationship applies.                                                                              |
| `coveredBy`    | Flow id[]                 | A `planned` relationship must have an empty list.                                                            |

Initial relationships (FR-021):

| ID  | Caller → callee                                                  | Status                                  |
| --- | ---------------------------------------------------------------- | --------------------------------------- |
| R1  | `contracts-routing.api` → `uap-standard-proxy.proxy-runtime`     | active, covered by `cr-cancellation`    |
| R2  | `uap-standard-proxy.proxy-runtime` → `transformer.api`           | active, covered by `cr-cancellation`    |
| R3a | `uap-standard-proxy.config-ui` → `uap-standard-proxy.config-api` | active, no environments in this release |
| R3b | `uap-standard-proxy.config-ui` → `transformer.api`               | active, no environments in this release |
| R4  | `uap-standard-proxy.proxy-runtime` → `external:tmis-provider`    | active, simulated in `local`            |
| R5  | `express-recoveries.api` → `contracts-routing.api`               | **planned**                             |

**Transition**: `planned` → `active` happens only by editing the map once the integration exists and a covering flow is added. No test changes are needed for selection (US5 AS2).

### Flow, Hop, and EnvironmentPrerequisite

| Flow field      | Type                         | Rules                                                                                          |
| --------------- | ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `id`            | string                       | Tag `@flow:<id>`; folder `tests/cross-product/<id>/`.                                          |
| `products`      | Product id[]                 | Derived from hops. Used for impact selection.                                                  |
| `hops`          | `Hop[]`                      | Ordered. Each has `caller`, `callee`, `operation`, and `observable` (how the hop is verified). |
| `prerequisites` | EnvironmentPrerequisite id[] | Verified by the flow preflight.                                                                |

`cr-cancellation` hops:

1. `contracts-routing.api` → `uap-standard-proxy.proxy-runtime` (search, quote, cancel)
2. `uap-standard-proxy.proxy-runtime` → `transformer.api` (evaluate)
3. `uap-standard-proxy.proxy-runtime` → `external:tmis-provider` (token, search, quote, cancel; observable through the simulator journal)

| EnvironmentPrerequisite field | Type                                | Rules                                                                                                                                                                                                    |
| ----------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                          | `P1`…`P6`                           | See [research R7](./research.md#r7-environment-prerequisites-and-the-seed-step).                                                                                                                         |
| `environment`                 | Environment id                      | —                                                                                                                                                                                                        |
| `owner`                       | string                              | `cr-migrations`, `uap-migrations + TMIS onboarding`, `this repository`, `.env.docker`.                                                                                                                   |
| `verify`                      | function reference                  | Read-only check that returns `present`, `missing`, or `unknown` (unreachable).                                                                                                                           |
| `seed`                        | `'create' \| 'repoint' \| 'manual'` | `manual` comes with documented instructions. `repoint` uses guarded local MongoDB updates after backup; endpoint auth fields are not replayed. Tests never write migration-owned configuration (FR-029). |
| `surfaces`                    | Surface id[]                        | Available surfaces needed by this prerequisite; selected flow preflights include them.                                                                                                                   |

**Prerequisite state (seed step)**: `missing` → `created`, `repointed`, or `manual-action-required`; or `already-present`. Restore removes seed-owned P2 integrators and restores P4 origins only when their original values were recorded. Missing or incomplete state requires manual backup review. P4 also has a **live** state, checked at test time by `liveRouteProbe()`: `routing` (the proxy reached the simulator) or `not-routing` (the flow is blocked, with a restart hint).

### TrackedResource (append-only events)

| Field                 | Type                         | Rules                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event`               | `'created' \| 'cleaned'`     | `created` is written by every successful creation (typed helper, or `trackResource` after a raw create). `cleaned` is written by typed `delete*` helpers after a 2xx or 404. A soft delete is not `cleaned`.                                                                                                                                                                                          |
| `runId`               | string                       | `TEST_RUN_ID` (always generated internally, once per run).                                                                                                                                                                                                                                                                                                                                            |
| `environment`         | Environment id               | —                                                                                                                                                                                                                                                                                                                                                                                                     |
| `product`             | Product id                   | —                                                                                                                                                                                                                                                                                                                                                                                                     |
| `type`                | string                       | Product-scoped: `provider`, `integrator`, `api-config`, `mapper-config`, `mapper-snapshot` (UAP); `transformer` (Transformer). `api-version` and `provider-endpoint` are embedded under `api-config`. A `mapper-snapshot` has a `mapper-config` parent but is stored separately in `mapperConfigSnapshots`. `onboardProvider` records the `provider` it creates, with the ID looked up by proxy code. |
| `id`                  | string                       | Database ID (24-character hex for Mongo).                                                                                                                                                                                                                                                                                                                                                             |
| `parent`              | `{ type, id }?`              | Owning resource for embedded records and snapshots. Only embedded records are dropped when their parent is removed; snapshots require separate cleanup.                                                                                                                                                                                                                                               |
| `parentCandidates`    | `{ type, id, versionId }[]?` | Bounded API/version candidates for an onboarding endpoint whose parent lookup failed. Cleanup must resolve exactly one matching endpoint before deletion.                                                                                                                                                                                                                                             |
| `description`         | string                       | Human label, never secrets.                                                                                                                                                                                                                                                                                                                                                                           |
| `label` / `testTitle` | string                       | Creating test. `label` is the old spec-tag argument, defaulting to the spec file base name.                                                                                                                                                                                                                                                                                                           |
| `createdAt`           | ISO-8601                     | —                                                                                                                                                                                                                                                                                                                                                                                                     |

**Derived state per resource**: `created` → `cleaned` (no script), or it stays `created` (included in the run's cleanup script).

**Partitioning**: `.test-runs/<runId>/resources.ndjson`, and scripts at `db-cleanup-scripts/<env>/<product>/<yyyy-mm-dd>-<runId>.js`. Two concurrent runs never share a file (FR-028, SC-010).

### ProviderScenario, SimulatorStub, and RecordedCall

| ProviderScenario field | Type                                               | Rules                                                                                                           |
| ---------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `vin`                  | string                                             | Unique per test attempt (`syntheticVin()`: 17 characters, prefix `PWT`, derived from run, worker, and counter). |
| `search`               | `{ firstPass: TmisReply; secondPass?: TmisReply }` | Matched on `$.vin` and `$.coreSystems` (`""` or `"Y"`).                                                         |
| `quote` / `cancel`     | `TmisReply?`                                       | Matched on `$.vin`.                                                                                             |
| `stubIds`              | string[]                                           | Returned by registration and deleted at fixture teardown.                                                       |

`TmisReply` is `{ status: number; body: object }`, built by `simulator/tmis/replies.ts`. The canned scenarios are `activeWithRefund(amount ≥ 1.00)`, `notActive(status)`, `refundBelowMinimum(0.99)`, `providerError(503)`, and `emptySearch` (used only by the live-route probe).

| RecordedCall field | Type                                         | Notes                                                 |
| ------------------ | -------------------------------------------- | ----------------------------------------------------- |
| `operation`        | `'token' \| 'search' \| 'quote' \| 'cancel'` | Derived from the path.                                |
| `body`             | object                                       | Parsed JSON or form data.                             |
| `headers`          | `Record<string,string>`                      | Includes the correlation header when UAP forwards it. |
| `loggedAt`         | ISO-8601                                     | Journal order.                                        |

**Default stubs** (fixed IDs, upserted by the `provider-simulator` setup project):

- `POST /tmis-token` with `client_id=mock-client` and `client_secret=mock-secret` → 200 with a fixed token.
- Any other request → 501 `not scripted` at priority 100.

Scenario stubs use priority 1.

### RunSummary

| Field                                                      | Type                                                                                                            | Rules                                                                                                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runId`, `label`, `environment`, `startedAt`, `durationMs` | —                                                                                                               | —                                                                                                                                                                                                  |
| `groups[]`                                                 | `{ product, layer: 'api'\|'ui'\|'cross-product', flow?, passed, failed, skipped, blocked, notRun, flaky }`      | One row per product × layer, plus one row per flow (FR-030). Setup, seed, and platform projects are not counted.                                                                                   |
| `skipReasons[]`                                            | `{ category: 'missing-identity'\|'bypass'\|'not-available'\|'stub-mode'\|'other', product, count, examples[] }` | `not-available` comes from `skipInEnvironment()` (a test that does not apply to the selected environment). `other` covers static skips.                                                            |
| `blocked[]`                                                | `{ product?, flow?, reason, tests }`                                                                            | From `blocked` annotations, and from inventoried tests left undispatched by a failed named setup (preflight or `provider-simulator`) in their dependency chain.                                    |
| `bypassSurfaces[]`                                         | surface id[]                                                                                                    | SC-016.                                                                                                                                                                                            |
| `unavailableSurfaces[]`                                    | surface id[]                                                                                                    | Unavailable in this environment.                                                                                                                                                                   |
| `notYetCovered[]`                                          | Relationship id[]                                                                                               | Planned relationships that touch the selection.                                                                                                                                                    |
| `status`                                                   | `'passed' \| 'passed-with-skips' \| 'failed' \| 'interrupted' \| 'timedout'`                                    | `failed` if any test failed, or anything is blocked or not run; `passed-with-skips` if anything was skipped (SC-012). Playwright's own `interrupted` and `timedout` statuses are kept as they are. |

### TestPlan and TestCase

| Field        | Rules                                                                                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan path    | `<suite>.plan.md` next to `<suite>.spec.ts` (FR-031).                                                                                                                        |
| Case ID      | `TC-x.y`, stable. Test titles start with it. Plan sections mirror the `describe` blocks.                                                                                     |
| Case content | Preconditions, steps, expected status, body assertions, cleanup. Auth cases are marked "skipped on bypass surfaces".                                                         |
| Tags         | Every test carries `@<product>` and a layer tag (`@api`, `@ui`, or `@cross-product`), plus `@smoke` or `@regression`; flows also carry `@flow:<id>`, and auth cases `@auth`. |
