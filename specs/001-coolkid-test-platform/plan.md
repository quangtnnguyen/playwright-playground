# Implementation Plan: CoolKid Multi-Product API & UI Test Platform

**Branch**: `001-coolkid-test-platform` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-coolkid-test-platform/spec.md`

## Summary

This feature restructures the single-product Playwright API suite into a test platform for the CoolKid products. Tests are organized by product × layer, with a separate cross-product area.

The first release targets the local Docker Compose stack `fis-local` and covers four surfaces: the UAP configuration API, the UAP proxy runtime, the Transformer API, and the Contracts Routing API. It delivers:

- the four existing UAP suites, migrated without loss;
- one smoke suite per surface;
- one live flow (Contracts Routing → UAP proxy runtime → TMIS provider simulator);
- a declarative relationship map that drives the "impacted by" selection;
- per-identity machine credentials;
- per-product preflight that reports "blocked";
- per-run, per-product cleanup scripts;
- a consolidated summary.

The Express Recoveries surfaces and the UAP configuration UI are registered but unavailable in `local`. Their suites follow when they join `fis-local`, and the UI layer is built and validated by platform self-checks.

The approach is native Playwright (1.66 installed; the design needs ≥ 1.64) on top of the existing fixture and typed-client pattern:

- generated projects with dependency-only setup projects (`testProject.default: false`);
- `filteredProjects` validation in `globalSetup`;
- `testProject.default: false` for the seed and platform projects;
- a detached, shared simulator with a credential-filtering gateway, started on demand by a bounded setup bootstrap;
- tags with per-project `grep`;
- a custom summary reporter alongside the JSON and JUnit reporters.

The provider simulator is **WireMock 3.13.3 in Docker**, driven from TypeScript through **wiremock-captain**. A Node gateway authenticates mock token requests before they reach WireMock and exposes the admin API only on loopback. It is shared by all workers on its own HTTPS port `9443` and reuses `fis-local`'s trusted development certificate. Research: [research.md](./research.md) Parts C–D.

## Technical Context

**Language/Version**: TypeScript 6 (`strict`, CommonJS) on Node.js 24 (24.21 installed).

**Primary Dependencies**:

- Existing: `@playwright/test` ^1.60 (1.66.0 installed; the plan relies on ≥ 1.64 for `FullConfig.filteredProjects` and `testProject.default`), `dotenv`, `cross-env`, `prettier` 3.8.3.
- New: `wiremock-captain` ^4.1.3 (devDependency, MIT).
- Docker images: `wiremock/wiremock:3.13.3`, `node:24.21.0-alpine` (simulator gateway), and `alpine/openssl:3.5.10` (one-time certificate conversion). All are pinned (constitution, Stack).
- Raise the `@playwright/test` floor to `^1.64.0` so the native features are guaranteed.

**Storage**: No database owned by the suite. Run artifacts live in files:

- `.test-runs/<runId>/resources.ndjson` (tracker: `created` and `cleaned` events);
- `db-cleanup-scripts/<env>/<product>/<yyyy-mm-dd>-<runId>.js` (mongosh);
- `test-results/<runId>/` (`outputDir`, plus `summary.json`, `results.json`, `junit.xml`) and `playwright-report/<runId>/`. Each run has its own folders, because Playwright clears `outputDir` on start;
- `.auth/<env>/<runId>/*.json` (UI role sessions);
- `.seed-state/local/tmis-origins.json` (non-secret, guarded endpoint-origin recovery state);
- `simulator/certs/tmis-sim.p12`;
- `.baseline/` (local SC-001 parity results, never committed).

All except the cleanup scripts are gitignored. The seed step backs up before scoped TMIS updates and records prior origins for later guarded restoration. It refuses to guess when recovery state is absent or incomplete, and removes only the integrator the seed step created.

**Testing**:

- Playwright Test for everything: API and cross-product projects (no browser); UI projects (Chromium, Desktop Chrome viewport; generated only for available UI surfaces); setup projects (`<product>-preflight`, `provider-simulator`, UI sessions); `seed` and `platform` projects that run only on request.
- Gates: `npx tsc --noEmit`, `npx prettier --check` on the changed files, and `npm run test:platform` (offline self-checks).

**Target Platform**: Engineers' Windows, macOS, or Linux machines with Docker Desktop and `fis-local` running in flow mode. The suite is pipeline-ready (non-interactive, environment-variable driven, machine-readable output, non-zero exit on failure or blocked), but no pipeline is added in this release.

**Project Type**: Test automation suite (single npm package, no deployable).

**Performance Goals**:

- Smoke across all available products under 10 minutes against `fis-local` (SC-008).
- The cancellation flow passes 10 consecutive runs with no data resets (SC-017).
- Health checks time out after 5 seconds per surface, so blocked products are reported quickly.

**Constraints**:

- The suite must not start, stop, or reset `fis-local` (FR-009a).
- No secrets are committed or written to reports (FR-013, SC-009).
- Bypass is allowed only in `local` (FR-012a).
- UAP calls only HTTPS providers with a trusted certificate.
- UAP caches the provider token for 30 minutes.
- UAP reloads configuration only on restart in `fis-local` (in-memory MassTransit).
- `cr-api` replays one Auth0 token.
- The proxy image lacks the header-lookup fix `a2a9a32c` (research R1).
- Contracts Routing duplicate-cancel protection is not guaranteed, so every flow test uses a fresh VIN.

**Scale/Scope**:

- 4 products and 7 surfaces registered; 4 available in `local`.
- 4 migrated suites, 4 smoke suites, and 1 flow with 4 scenarios.
- About 6 relationships (1 planned) and 6 environment prerequisites.
- One QA team; two concurrent runs on one machine must not collide (SC-010).

All Technical Context unknowns are resolved in [research.md Part D](./research.md#part-d--planning-research-phase-0-of-speckit-plan-2026-12-17). None remain marked NEEDS CLARIFICATION.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

The table below records the design-time check against constitution **v2.0.0** (`.specify/memory/constitution.md`, commit `2914bbd`). The project now uses v3.0.0. Its amendment and local MongoDB exception still require review; outstanding implementation and validation tasks mean the current merge gate is **pending**, not passed.

| Rule (v2.0.0)                                        | Status  | Notes                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I.** Live services, organized by product and layer | ✅ Pass | Tests live in `tests/<product>/{api,ui}` and `tests/cross-product/<flow>`. Only the external TMIS provider is simulated, by `simulator/`; no CoolKid product is mocked (FR-019). Products and environments are registered in `products/registry.ts` and `config/environments/`. The suite never starts `fis-local`: the seed step's backup uses `docker compose run --no-deps`.                          |
| **II.** Plan-first, traceable test cases             | ✅ Pass | `<suite>.plan.md` sits next to every spec (FR-031), and infrastructure projects are exempt. `TC-x.y` titles and the required tags are enforced by the `tags-and-plans` self-check.                                                                                                                                                                                                                       |
| **III.** Isolation and data hygiene                  | ✅ Pass | `uid(product)` and `syntheticVin()` keep data unique. Environment prerequisites are declared in `relationships/map.ts` and verified by preflight; only the seed step writes them. Every creation is tracked, and cleanup scripts are per run and per product. The seed step's integrator is removed by `seed:restore`.                                                                                   |
| **IV.** Typed, reusable product layers               | ✅ Pass | Aliases `@config`, `@shared/*`, `@products/*`, `@simulator/*`, `@relationships/*`. Typed clients live in `products/<product>/api/`, throw on non-2xx, and refuse to run when data changes are disallowed.                                                                                                                                                                                                |
| **V.** Precise, contract-level assertions            | ✅ Pass | Exact statuses, with `[401, 403]` only where a plan justifies it. `ApiErrorBody` covers the .NET services, and the Contracts Routing error shape is typed. The flow asserts every observable hop, including the simulator journal.                                                                                                                                                                       |
| **VI.** Declared relationships and honest reporting  | ✅ Pass | One map, plus a generated `relationships/README.md`; impact selection uses active relationships only. Flows run preflight, a live-route probe, and carry a correlation ID. Every skip records its category. The summary reports blocked and not-run counts and applies the exit policy.                                                                                                                  |
| **Security and environment constraints**             | ✅ Pass | Per-identity client credentials, including the read-only `uap-config-reader` that the 403 cases use. 401/403 cases run on real-sign-in surfaces and are skipped only on `local` bypass surfaces. Secrets, sessions, and keystores are gitignored. New variables go into `.env.example` and `config/` in the same change. Docker images are pinned (`wiremock/wiremock:3.13.3`, `alpine/openssl:3.5.10`). |
| **Development workflow and quality gates**           | ✅ Pass | `npx tsc --noEmit`, `npx prettier --check` on changed files, `npm run test:platform`, plan sync, and relationship-README sync. `retries` and `maxFailures` are unchanged.                                                                                                                                                                                                                                |

**Historical gate result (pre-research)**: PASS against v2.0.0. This does not close the current v3.0.0 review.

**Historical re-check (post-design)**: PASS against v2.0.0. The design adds `wiremock-captain` as its only new npm dependency (research R12) and mocks no CoolKid product. The later scoped local MongoDB exception is recorded below.

## Project Structure

### Documentation (this feature)

```text
specs/001-coolkid-test-platform/
├── spec.md              # Feature specification (clarified)
├── plan.md              # This file
├── research.md          # Parts A–C (pre-spec) + Part D (planning research R1–R12)
├── data-model.md        # Phase 1: entities, fields, validation, state transitions
├── quickstart.md        # Phase 1: validation guide mapped to SC-001…SC-017
├── contracts/           # Phase 1: interface contracts
│   ├── environment-config.md
│   ├── test-selection.md
│   ├── relationship-map.md
│   ├── provider-simulator.md
│   ├── seed-prerequisites.md
│   ├── resource-tracking-cleanup.md
│   └── run-summary.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks; not created here)
```

### Source Code (repository root)

```text
playwright.config.ts              # builds projects from products/registry × config/environments; applies selection;
                                  # reporters (list, html, json, junit, summary); per-run outputDir/report folders
global-setup.ts                   # validates selected projects and starts the run-scoped in-memory token broker
global-teardown.ts                # per-run, per-product cleanup scripts from the partitioned tracker
.env.example                      # TEST_ENV, surface overrides, identities, simulator, FIS_LOCAL_DIR; legacy URL keys listed as refused
config/
├── index.ts                      # settings: environment, surface bindings, identities, runId (TEST_RUN_ID)
├── environments/local.ts         # fis-local bindings, auth modes, data-change policy, cleanup targets
├── selection.ts                  # buildProjects(): projects + per-project grep from TEST_PRODUCTS/LAYERS/PURPOSE/IMPACTED_BY
└── validate.ts                   # required settings per product; environment-level rules (bypass, prod, unknown env)
products/
├── registry.ts                   # product descriptors (ids, surfaces, identities, cleanup strategies)
├── uap-standard-proxy/
│   ├── product.ts
│   ├── api/                      # moved from utils/api-requests/uap/* (+ proxy-runtime/tmis.requests.ts); index.ts barrel
│   ├── cleanup.ts                # providers, integrators, apis, mapperConfigs (Mongo, prefix from env)
│   └── pages/                    # config-UI page models (populated when the UI joins local)
├── transformer/
│   ├── product.ts
│   ├── api/                      # moved from utils/api-requests/transformer/*
│   └── cleanup.ts                # transformers collection (prefix from env, local: xtrans-)
├── contracts-routing/
│   ├── product.ts
│   ├── api/                      # cancellations.requests.ts/.types.ts, local-admin.requests.ts (/__local/config, /__local/logs)
│   └── data/cancellation-request.builder.ts
└── express-recoveries/
    └── product.ts                # surfaces declared; unavailable in local
shared/
├── auth/token-manager.ts         # worker and run-scoped client-credentials cache (json | form body)
├── auth/token-broker.ts          # authenticated loopback broker shared by workers; no token files
├── auth/identities.ts            # resolveIdentity(), requireIdentity()
├── auth/auth-mode.ts             # requireRealAuth(surfaceId) → skip "real sign-in disabled" on bypass
├── http/contexts.ts              # APIRequestContext per surface (+ X-Correlation-ID when given)
├── assertions.ts                 # assertStatus / assertOk / assertJsonBody (moved from utils/)
├── api-error-body.ts             # ApiErrorBody (moved)
├── ids.ts                        # uid(product), syntheticVin()
├── preflight/
│   ├── health.ts                 # checkSurfaceHealth(surfaceId) with the surface's timeout
│   ├── blocked.ts                # markBlocked(reason)
│   └── prerequisites.ts          # read-only checks for P1–P5 (present | missing | unknown)
├── tracking/resource-tracker.ts  # .test-runs/<runId>/resources.ndjson
├── cleanup/mongo-script.ts       # mongosh script writer used by product cleanup strategies
└── reporting/
    ├── annotations.ts            # skip and blocked annotation categories; annotateAndSkip(), skipInEnvironment()
    └── summary-reporter.ts       # grouped counts, blocked/bypass/not-available lists, summary.json, exit policy
simulator/
├── compose.yaml                  # WireMock + gateway: 127.0.0.1:9080 (admin/HTTP), 9443 (HTTPS, PKCS12)
├── gateway.cjs                   # in-memory mock authentication and sanitized forwarding
├── certs/                        # gitignored: tmis-sim.p12
├── provider-simulator.ts         # adapter: wiremock-captain + checked admin REST (find/remove/import)
└── tmis/
    ├── defaults.ts               # token stub + 501 fallback (fixed ids, upserted)
    ├── replies.ts                # typed TMIS reply builders
    └── scenarios.ts              # activeWithRefund, notActive, refundBelowMinimum, providerError
relationships/
├── map.ts                        # relationships, flows, prerequisites (typed, single source)
├── impact.ts                     # impactedBy(product): reverse transitive closure over active edges
├── render.ts                     # renders README.md from map.ts
└── README.md                     # rendered map for non-coders (npm run relationships:doc, via the platform project)
fixtures/
├── index.ts                      # mergeTests → test, expect (import via @fixtures)
├── api.fixture.ts                # per-surface contexts; legacy fixture names kept for migrated specs
├── flow.fixture.ts               # correlationId, providerSimulator, flow reporting helpers
└── ui.fixture.ts                 # page models + role sessions (UI layer)
scripts/
├── sim-certs.mjs                 # PEM (fis-local .certs) → PKCS12 via an alpine/openssl:3.5.10 container (Node builtins only)
└── open-latest-report.mjs        # npm run report → newest playwright-report/<runId>
tests/
├── uap-standard-proxy/
│   ├── api/config-management/    # 4 migrated specs + <suite>.plan.md (moved from tests/api/uap/** and specs/*.md)
│   ├── api/smoke/                # config-api.smoke.spec.ts, proxy-runtime.smoke.spec.ts + plans
│   └── ui/                       # empty until the config UI joins local
├── transformer/api/smoke/        # transformer-api.smoke.spec.ts + plan
├── contracts-routing/api/smoke/  # cancellations-api.smoke.spec.ts + plan
├── express-recoveries/{api,ui}/  # empty until ER joins local
├── cross-product/cr-cancellation/# cr-cancellation.spec.ts + plan (4 scenarios)
├── _setup/                       # preflight.setup.ts, provider-simulator.setup.ts, ui-session.setup.ts
├── _seed/                        # seed-prerequisites.seed.ts (apply | restore)
└── _platform/                    # offline self-checks: env, selection, impact, tracker, reporter, project generation
```

**Removed or replaced**: the `utils/` folder (its contents move to `shared/` and `products/*/api/`), `fixtures/api-request.fixture.ts` (replaced by `fixtures/api.fixture.ts`), the stale `tests/api/**` and `tests/ui/` placeholders, the four plans in `specs/*.md`, `specs/README.md` (replaced by guidance in `AGENTS.md`), and the `test:dev`, `test:uat`, and `test:prod` npm scripts.

**Structure Decision**: One npm package organized as product × layer (research D1), with shared infrastructure in `shared/` and product-specific code in `products/<product>/`.

- **Projects**: generated from the product registry and the selected environment, so adding a product or surface is registration only (FR-002, SC-005). Project names are `<product>-api`, `<product>-ui`, `<product>-preflight`, `cross-product`, `provider-simulator`, `seed`, and `platform`.
- **Ownership**: the relationship map (`relationships/map.ts`) is the single source for impact selection, flow involvement, and prerequisites. The simulator lives in `simulator/` because it is an external-dependency stand-in owned by the suite, not a product.
- **Plans**: each test plan sits next to its spec.

### Key design flows

1. **Run start**:
    - `playwright.config.ts` resolves `TEST_ENV` (default `local`) and atomically reserves `TEST_RUN_ID` once in the runner process, avoiding active reservations and existing reports, sessions, and cleanup scripts; workers reuse it from `process.env`. Empty reservations are released on exit. It then builds the projects deterministically from environment variables and applies the selection variables. It prints nothing.
    - `global-setup.ts` validates the `metadata.requires` of `config.filteredProjects` and their dependencies. It refuses legacy URL keys, non-loopback addresses in `local`, and bypass outside `local`. It stops the run before any test if anything is wrong, and the message names the project, product, and setting. It then starts a capability-protected loopback broker that shares in-memory tokens across workers for this run.
2. **Per product**: `<product>-preflight` (dependency-only) checks available surfaces in the selected layers and declared flow prerequisites. On failure, that product's projects and any dependent flows are not dispatched. The summary marks the inventoried tests **blocked by preflight: `<surface>` unreachable at `<url>`**, and other products continue.
3. **Per test**:
    - `requireIdentity(id)` skips with a "missing identity" reason; real-auth authentication and authorization cases use `{ authCase: true }` to report a missing identity as blocked instead.
    - `requireRealAuth(surface)` skips with "real sign-in disabled" on bypass surfaces.
    - `skipInEnvironment(envs, reason)` skips a test that does not apply to the selected environment, with category `not-available` (spec edge case "Environment-specific features").
    - Typed `create*` helpers refuse to run if the environment disallows data changes, and they always record a `created` event. Typed `delete*` helpers record `cleaned`.
4. **Flow**:
    - `provider-simulator` (dependency-only setup) checks the shared WireMock. If it is down, it runs one bounded `docker compose up -d --wait`. Then it upserts the default stubs. A failure here blocks only the flows.
    - `liveRouteProbe()` (once per worker) proves the **running** proxy routes TMIS to the simulator. Each flow test then checks prerequisites P1–P3 (failure → **blocked** annotation + skip), registers its VIN scenario, and sends the request with its correlation ID.
    - It asserts the Contracts Routing outcome and the provider-hop journal. On failure it attaches the CR logs and the journal and names the failing hop.
    - A `STUB_RESPONSE` outcome → skip "Contracts Routing in stub mode".
5. **Run end**: `global-teardown.ts` reduces the tracker events and writes per-product scripts for resources still needing cleanup. The summary reporter classifies results from its `onBegin` inventory (blocked vs not run), writes `test-results/<runId>/summary.json`, and prints the grouped table: bypass and unavailable surfaces, plus planned relationships not yet covered. It promotes a passed run to `failed` only when anything is blocked or not run.

### Known limitations and risks

| Item                                                                                                         | Impact                                                                                                                                       | Handling                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| The `fis-local` proxy reloads configuration only on restart (in-memory MassTransit)                          | The migrated `delete-provider` section 8 (proxy routing rejection) can get its 404 for the wrong reason, because new routes are never loaded | Migrated unchanged (FR-003); flagged in its `.plan.md`. A positive routing control is a follow-up.                                   |
| The proxy image on `docker-stack` lacks fix `a2a9a32c`                                                       | Header-derived TMIS fields arrive empty                                                                                                      | Stubs match on the body VIN only; tests do not assert those headers                                                                  |
| The correlation header name at the provider hop is unconfirmed (`X-Correlation-ID` vs `x-upstream-trace-id`) | The hop assertion could target the wrong header                                                                                              | Pinned on the first implementation run and recorded in the flow plan (research R10)                                                  |
| The simulator HTTPS port binds all interfaces                                                                | The mock provider is reachable from the LAN while running                                                                                    | The gateway rejects admin routes on HTTPS; the admin listener is loopback-only. Use mock data only and stop the simulator when idle. |
| `filteredProjects` ignores `--grep` and path filters                                                         | Validation can require settings for products whose tests are filtered out by grep                                                            | Documented; use `TEST_PRODUCTS` or `--project` to scope                                                                              |
| `cr-api` replays one Auth0 token                                                                             | A permission change needs `docker compose restart cr-api`                                                                                    | Documented in the quickstart troubleshooting                                                                                         |

## Complexity Tracking

> The rows below record the v1.0.0 deviations that motivated the v2.0.0 amendment, and are kept as history.

**Implementation exception requiring governance review:** the live UAP configuration API has no integrator DELETE endpoint (verified by Swagger and a 405 response). The user approved targeted MongoDB cleanup for seed restore. The planned broad repoint tool also matched non-TMIS endpoints, so P4 uses a guarded TMIS-only update after a backup. Constitution v3.0.0 permits this narrow local-only exception; the amendment and implementation still require review before merge.

| Violation                                                                  | Why Needed                                                                                            | Simpler Alternative Rejected Because                                                                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI layer and cross-product project (Principle I)                           | FR-001, FR-014, FR-034b; the user asked for API + UI and managed relationships                        | Staying API-only fails the core request; UI tests in product repositories cannot cover cross-product flows (research D1)                           |
| External provider simulated (Principle I, "MUST NOT be mocked")            | FR-025a: no real TMIS in `fis-local`; Contracts Routing needs a provider to reach quote and cancel    | The real TMIS test system is not reachable or safe from `fis-local`; the Postman mock is hard to maintain (user)                                   |
| Test plans next to specs (Principle II location)                           | User decision; `specs/` is now shared with Spec Kit feature folders                                   | Keeping `specs/{name}.md` mixes feature specs and test plans and collides as products grow                                                         |
| Pre-existing environment prerequisites (Principle III)                     | FR-023, FR-025, FR-029: migration-owned and onboarding-owned configuration cannot be created by tests | Creating Contracts Routing configuration from tests violates FR-029 (only migrations write that table)                                             |
| New aliases and typed-client locations (Principle IV paths)                | FR-004: product-specific code lives with its product                                                  | Keeping everything in `utils/api-requests/` does not scale to 4 products and hides ownership                                                       |
| Per-identity credentials; auth tests skipped on bypass surfaces (Security) | FR-010, FR-012a; `cr-api` with `STAGE=local` accepts any bearer token                                 | A single shared token cannot satisfy several audiences and scopes; running 401/403 cases on a bypass surface would report false passes or failures |
