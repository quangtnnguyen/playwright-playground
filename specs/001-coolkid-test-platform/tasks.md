---
description: 'Task list for the CoolKid multi-product API & UI test platform'
---

# Tasks: CoolKid Multi-Product API & UI Test Platform

**Input**: Design documents from `specs/001-coolkid-test-platform/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: This feature's deliverables are themselves test suites (migrated, smoke, and flow). The offline platform self-checks in `tests/_platform/` are included because the constitution's `npm run test:platform` gate and quickstart V1 require them. No separate test-first tasks were requested.

**Organization**: Tasks are grouped by user story so each story can be implemented and verified on its own.

**Already done**: plan task 0, amending the constitution to v2.0.0 (commit `2914bbd`, FR-033).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: The user story the task belongs to (US1–US6)
- Paths are relative to the repository root, as in plan.md "Project Structure"

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Capture the pre-migration baseline, then prepare the package, aliases, ignores, and environment template.

- [x] T001 Capture the SC-001 baseline (quickstart.md V2 "before") on the current code, before anything moves:
    - With `fis-local` running, run `npm ci`.
    - Point the legacy `.env` keys at `fis-local`: `BASE_URL=http://localhost:5002`, `PROXY_BASE_URL=http://localhost:5176`, `TRANSFORMER_BASE_URL=http://localhost:5000`. Leave the credentials unchanged.
    - Run `npx cross-env PLAYWRIGHT_JSON_OUTPUT_NAME=.baseline/before-migration.json playwright test --reporter=json`.
    - Run the cleanup script it generates in `db-cleanup-scripts/`.
    - Do not commit `.baseline/`.
- [x] T002 [P] Refresh the Constitution Check in specs/001-coolkid-test-platform/plan.md against constitution v2.0.0 (done during `/speckit-analyze` remediation):
    - Rows for Principles I–VI, Security, and Workflow; add a Principle VI row.
    - The v1.0.0 deviations become compliant.
    - Mark the Complexity Tracking table as resolved by v2.0.0.
- [x] T003 [P] Update package.json, then run `npm install` to refresh package-lock.json (contracts/test-selection.md "npm scripts"):
    - Rename the package to `coolkid-test-platform`, with a CoolKid description.
    - Raise `@playwright/test` to `^1.64.0` and add devDependency `wiremock-captain` `^4.1.3`.
    - Remove the `test:dev`, `test:uat`, `test:prod`, and `test:headed` scripts.
    - Set `test` to `playwright test --pass-with-no-tests`, `test:platform` to `playwright test --project=platform`, and `report` to `node scripts/open-latest-report.mjs`.
- [x] T004 [P] Add path aliases to tsconfig.json: `@config` → `config/index.ts`, `@config/*`, `@shared/*`, `@products/*`, `@simulator/*`, `@relationships/*`. Keep `@fixtures`, and keep `@helpers/*` until T042.
- [x] T005 [P] Update the ignore files:
    - .gitignore: add `.test-runs/`, `.auth/`, `simulator/certs/`, `.baseline/`, and the legacy `.test-run-resources.ndjson`.
    - .prettierignore: add the generated `db-cleanup-scripts/` and `relationships/README.md`.
- [x] T006 [P] Rewrite .env.example with every variable in contracts/environment-config.md, each with a comment and empty secret values:
    - `TEST_ENV`, `TEST_RUN_LABEL`, and the surface overrides.
    - `AUTH0_TOKEN_URL` and `AUTH0_AUDIENCE`, the three required identities, and the optional read-only `UAP_CONFIG_READER_CLIENT_ID` and `UAP_CONFIG_READER_CLIENT_SECRET`.
    - `SIM_*`, `FIS_LOCAL_DIR`, `TMIS_SIM_*`, and `SEED_MODE`.
    - The selection variables `TEST_PRODUCTS`, `TEST_LAYERS`, `TEST_PURPOSE`, `TEST_IMPACTED_BY`, and `RELATIONSHIPS_DOC`, commented out.
    - Name the legacy URL keys only in a comment stating that they are refused. Name the legacy credential aliases as accepted fallbacks.
    - Merge this file in the same change (pull request) as the `config/` tasks that expose each variable (T015, T049, T068, T075, T088, T094), as the constitution's Security section requires.
- [x] T007 [P] Create the empty-folder placeholders from plan.md "Source Code": tests/uap-standard-proxy/ui/.gitkeep, tests/express-recoveries/api/.gitkeep, tests/express-recoveries/ui/.gitkeep, products/uap-standard-proxy/pages/.gitkeep.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The platform core every story uses: the registry, environment config, identities, contexts, preflight, tracking and cleanup, the summary reporter, project generation, and fixtures.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T008 Define the registry types in products/registry.ts:
    - `ProductId`, `SurfaceId`, `EnvironmentId`, `Product`, `ProductSurface`, `Identity`, `IdentityProvider`, `SurfaceBinding`, `Environment`, `CleanupStrategy`, `CleanupTarget`, `SimulatorBinding`.
    - Apply the rules for data-model.md `Product.id`, `Product.surfaces`, `Product.cleanup`, `ProductSurface.id`, `ProductSurface.kind`, `ProductSurface.product`, `ProductSurface.basePath`, `ProductSurface.health`, `Identity.id`, `Identity.provider`, `Identity.clientIdVars`, `Identity.clientSecretVars`, `Identity.scopes`, `IdentityProvider.bodyFormat`.
- [x] T009 [P] Create products/uap-standard-proxy/product.ts and products/uap-standard-proxy/cleanup.ts:
    - Surfaces: `config-api` (basePath `proxy-configs/v1`, health `/proxy-configs/v1/health`), `proxy-runtime` (health `/health`), and `config-ui` (kind `ui`).
    - Identities: `uap-config-admin` (`UAP_CONFIG_CLIENT_*`, then `AUTH_CLIENT_*`), `uap-integrator-contracts-routing` (`UAP_INTEGRATOR_CLIENT_*`, no fallback), and `uap-config-reader` (`UAP_CONFIG_READER_CLIENT_*`, no fallback, scope `read:configs` only; data-model.md `Identity.id`).
    - Cleanup strategy (Mongo `fis-config`): `provider` → `providers`, `integrator` → `integrators`, `api-config` → `apis` (with embedded `api-version` and `provider-endpoint`), `mapper-config` → `mapperConfigs`. Use the deletion order in contracts/resource-tracking-cleanup.md.
    - Register `mapper-snapshot` under `mapper-config`, in its verified separate `mapperConfigSnapshots` collection (data-model.md `TrackedResource.type`).
    - Flag soft-deleted types: `provider` is soft-deleted (delete-provider plan §7). The live API does not expose integrator DELETE (405); T078 uses the approved targeted MongoDB cleanup instead.
- [x] T010 [P] Create products/transformer/product.ts and products/transformer/cleanup.ts:
    - Surface `api`: basePath `transformers/v1`, health `/transformers/v1/health`.
    - Identity `transformer-admin`: `TRANSFORMER_CLIENT_*`, then `AUTH_CLIENT_*`.
    - Cleanup: `transformer` → `transformers` with the environment's prefix. Verify the exact collection name in `fis-local` on first use.
- [x] T011 [P] Create products/contracts-routing/product.ts: surface `api` (health `/__local/config`), no identity, and no cleanup strategy (tests create nothing).
- [x] T012 [P] Create products/express-recoveries/product.ts with surfaces `api` (health `/er-api/health`), `web`, and `legacy-web` (both kind `ui`). Identities and cleanup are deferred until the surfaces join (research R2).
- [x] T013 Register the four descriptors in products/registry.ts and export `products`, `surfaces`, `productOf(surfaceId)`, `surface(surfaceId)`, and `identity(id)`. Depends on T009–T012.
- [x] T014 [P] Create config/environments/local.ts with:
    - every registered surface, bound as in the data-model.md `local` bindings table;
    - identity provider `auth0-dev`;
    - cleanup targets: `mongodb://localhost:27018/?directConnection=true`, database `fis-config`, UAP prefix `''`, Transformer prefix `xtrans-`;
    - the simulator binding defaults from contracts/environment-config.md.

    Covers data-model.md `Environment.id`, `Environment.allowsDataChanges`, `Environment.bindings`, `Environment.identityProviders`, `Environment.cleanupTargets`, `Environment.simulator`, `SurfaceBinding.available`, `SurfaceBinding.baseUrl`, `SurfaceBinding.authMode`, `SurfaceBinding.identity`, `SurfaceBinding.bypassToken`, `IdentityProvider.id`.

- [x] T015 Create config/index.ts (contracts/environment-config.md):
    - Load `.env` quietly through dotenv, and hold the environments map, selected by `TEST_ENV` (default `local`).
    - Generate `TEST_RUN_ID` (`<yyyymmdd-hhmmss>-<6 hex>`) only in the runner process (for example, when `TEST_WORKER_INDEX` is unset), overwriting any external value. Workers inherit it.
    - Read `TEST_RUN_LABEL` and the `SIM_*` settings, with their defaults.
    - Export `settings`, `surfaceBinding(surfaceId)`, `routeUrl(surfaceId, path)`, `readVar(name)`, and `assertDataChangesAllowed()`. The last throws `Data changes are not allowed in <env>` (data-model.md `Environment.allowsDataChanges`).

    Depends on T013, T014.

- [x] T016 [P] Create shared/ids.ts with `uid(product)`:
    - Lowercase base-36, at most 12 characters, matching the charset and length of each spec's local `uid()` today, so migrated names and proxy codes keep their lengths.
    - Unique across runs, workers, and products (Constitution III).
- [x] T017 [P] Create shared/reporting/annotations.ts:
    - Annotation categories `missing-identity`, `bypass`, `blocked`, `stub-mode`, `not-available`.
    - `annotateAndSkip(type, reason)`, which pushes the annotation before `test.skip(true, reason)` (contracts/run-summary.md "Skip and blocked annotations").
    - `skipInEnvironment(envs, reason)`: when the selected environment is listed, skip through `annotateAndSkip('not-available', 'not applicable in <env>: <reason>')` (spec edge case "Environment-specific features"; data-model.md `RunSummary.skipReasons`). Depends on T015.
- [x] T018 Create shared/auth/token-manager.ts:
    - Client-credentials tokens cached per identity per worker, refreshed 30 seconds before `expires_in`.
    - JSON or form body per data-model.md `IdentityProvider.bodyFormat`.
    - Token URL and audience per data-model.md `IdentityProvider.tokenUrl` and `IdentityProvider.audience`: `AUTH0_*` first, then `AUTH_URL` and `AUTH_AUDIENCE`.
    - A non-2xx response throws `Token request for <identity> failed (<status>)` without the body. Tokens are never logged.

    Depends on T015.

- [x] T019 Create shared/auth/identities.ts:
    - `resolveIdentity(id)` returns `available` or `missing`; the first set variable wins, in the order of data-model.md `Identity.clientIdVars` and `Identity.clientSecretVars`.
    - `requireIdentity(id)` skips through `annotateAndSkip('missing-identity', 'missing identity <product>/<identity>: set <VARS>')`.
    - `authHeaders(id)`.

    Depends on T017, T018.

- [x] T020 [P] Create shared/auth/auth-mode.ts with `requireRealAuth(surfaceId)`. On a `bypass` binding it calls `annotateAndSkip('bypass', 'real sign-in disabled: <surface> runs in bypass mode in <env>')` (FR-012a). Depends on T015, T017.
- [x] T021 Create shared/http/contexts.ts with `newSurfaceContext(request, surfaceId, { identity?, correlationId? })`:
    - The binding's base URL, and JSON `Accept` and `Content-Type` headers.
    - `Authorization` from the identity, or `Bearer <bypassToken>` on bypass surfaces.
    - `X-Correlation-ID` when one is given.

    Depends on T019.

- [x] T022 [P] Create the preflight helpers:
    - shared/preflight/blocked.ts: `markBlocked(reason)` calls `annotateAndSkip('blocked', reason)`.
    - shared/preflight/health.ts: `checkSurfaceHealth(surfaceId)`, using data-model.md `ProductSurface.health` with the default timeout of 5000 ms.

    Depends on T015, T017.

- [x] T023 Create tests/\_setup/preflight.setup.ts with one setup test per available surface of the project's `metadata.product`. A failed check throws `blocked by preflight: <surface> unreachable at <url>` (or the unexpected status), so the reporter can name the blocker (FR-037). Depends on T022.
- [x] T024 Create shared/tracking/resource-tracker.ts per contracts/resource-tracking-cleanup.md:
    - `trackResource()` and `markCleaned()` append `created` and `cleaned` events to `.test-runs/<runId>/resources.ndjson`. They fill in the run ID, environment, test title, and creation time, and validate the type against the product's cleanup strategy.
    - `readEvents(runId)` and `needingCleanup(events)`: resources created and not cleaned, soft deletes kept, and embedded children of cleaned parents dropped. Separately stored snapshots still require cleanup.
    - `trackResource` calls `assertDataChangesAllowed()`.

    Covers data-model.md `TrackedResource.event`, `TrackedResource.runId`, `TrackedResource.environment`, `TrackedResource.product`, `TrackedResource.type`, `TrackedResource.id`, `TrackedResource.parent`, `TrackedResource.description`, `TrackedResource.label`, `TrackedResource.testTitle`, `TrackedResource.createdAt`. Depends on T013, T015.

- [x] T025 [P] Create shared/cleanup/mongo-script.ts, which renders one mongosh script per product per run:
    - The header from contracts/resource-tracking-cleanup.md.
    - Database, prefix, and connection hint from the environment's cleanup target.
    - One `deleteMany({ _id: { $in: [...] } })` per non-empty type, in the order: mapper snapshots → mapper configs → API configs → integrators → providers → transformers.
- [x] T026 Rewrite global-teardown.ts:
    - Reduce the run's tracker events per product.
    - Write `db-cleanup-scripts/<env>/<product>/<yyyy-mm-dd>-<runId>.js` only for products with resources needing cleanup.
    - Print the created, cleaned-in-suite, and needing-script counts, and one `[cleanup] Created → …` line per script.
    - Delete `.test-runs/<runId>/`.
    - Remove the merged `mm-dd-yyyy-{spec}` scripts and the `.json` state-file logic.

    Depends on T024, T025.

- [x] T027 [P] Create shared/reporting/summary-reporter.ts per contracts/run-summary.md:
    - `onBegin` takes an inventory of all tests, with each project's transitive dependency chain.
    - Failed `<product>-preflight` and `provider-simulator` setup tests are named blockers.
    - `onEnd` classifies tests with no result as blocked or not run.
    - Skip categories come from annotations.
    - One row per product × layer, plus one row per `@flow:<id>` tag.
    - Notices (bypass surfaces, unavailable surfaces, not-yet-covered relationships) come from the reporter options.
    - Writes `summary.json` to the run's output folder and prints the console table.
    - Exit policy: return `{ status: 'failed' }` only to promote a `passed` run that has blocked or not-run tests.

    Covers data-model.md `RunSummary.groups`, `RunSummary.skipReasons`, `RunSummary.blocked`, `RunSummary.bypassSurfaces`, `RunSummary.unavailableSurfaces`, `RunSummary.notYetCovered`, `RunSummary.status`.

- [x] T028 Create config/selection.ts with `buildProjects(environment, vars)`, a pure function used by playwright.config.ts and the platform self-checks:
    - `<product>-preflight` (`default: false`, dependency-only) for products with at least one available surface, and `<product>-api` (depends on that preflight) for products with an available `api` surface.
    - `platform` (`default: false`, matching `tests/_platform/**/*.spec.ts`).
    - Each project gets `metadata { product?, layer, requires }`.
    - Also returns the bypass and unavailable surface notices.

    See contracts/test-selection.md "Projects". Depends on T013, T015.

- [x] T029 Rewrite playwright.config.ts:
    - Projects from `buildProjects`.
    - `outputDir: test-results/<runId>`.
    - Reporters: `list`; `html` (`playwright-report/<runId>`, `open: 'never'`); `json` (`test-results/<runId>/results.json`); `junit` (`test-results/<runId>/junit.xml`); and the summary reporter with the notices.
    - Keep `retries` (1 in CI), `maxFailures: 5`, `workers` (2 in CI), `timeout`, and `actionTimeout`.
    - Set `globalTeardown: './global-teardown'`.
    - Print nothing while the config loads.

    Depends on T026–T028.

- [x] T030 [P] Create scripts/open-latest-report.mjs (Node built-ins only), which opens the newest `playwright-report/<runId>` with `playwright show-report`.
- [x] T031 Create fixtures/api.fixture.ts and point fixtures/index.ts at it through `mergeTests`, then delete fixtures/api-request.fixture.ts:
    - Per-surface contexts.
    - The legacy names that migrated specs use:
        - `apiRequest`, `authedRequest`, and worker-scoped `workerAuthedRequest` on `uap-standard-proxy.config-api` with `uap-config-admin`;
        - `transformerApiRequest`, `authedTransformerRequest`, and `workerAuthedTransformerRequest` on `transformer.api` with `transformer-admin`.
    - As today, worker fixtures provide a bare context when the identity is missing.

    Depends on T021.

- [x] T032 [P] Create tests/\_platform/project-generation.spec.ts. For `local`, `buildProjects` must return exactly the expected preflight, api, and platform projects, with the documented `default` flags, dependencies, and metadata, and no project for an unavailable surface.
- [x] T033 [P] Create tests/\_platform/reporter.spec.ts. Feed synthetic suites and results to the summary reporter and check: blocked versus not run, skip categories (including `not-available` and `other` for static skips), `flaky`, `passed-with-skips`, `timedout` kept as is, and promotion to `failed` only from `passed`.
- [x] T034 [P] Create tests/\_platform/tracker.spec.ts. Check event reduction (cleaned, soft-deleted, parent cleaned), script rendering per product with the environment prefix and deletion order, and that no secret appears in rendered output.

**Checkpoint**: `npx tsc --noEmit` and `npm run test:platform` pass. User stories can start.

---

## Phase 3: User Story 1 - Product-organized suites with lossless migration (Priority: P1) 🎯 MVP

**Goal**: The four UAP suites and their plans live under `tests/uap-standard-proxy/api/`, with unchanged case IDs and outcomes. Runs can be scoped to one product and layer.

**Independent Test**: Run quickstart.md V2. Then `--project=uap-standard-proxy-api` on the migrated suites matches .baseline/before-migration.json for every `TC-x.y`, and V3 and V4 list only the selected scope.

- [x] T035 [P] [US1] Move the UAP typed clients with `git mv` from utils/api-requests/uap/{providers,integrators,api-configs,api-versions,provider-endpoints,mappers}/ to products/uap-standard-proxy/api/<same>/, and create products/uap-standard-proxy/api/index.ts:
    - Build URLs with `routeUrl('uap-standard-proxy.config-api', …)`.
    - Every creating helper calls `trackResource` for product `uap-standard-proxy`. The old optional spec-tag argument becomes the label. The helpers are:
        - `createProvider`, `createIntegrator`, `createApiConfig`, `createMapperConfig`;
        - `createApiVersion` and `createProviderEndpoint`, with `parent` `api-config` (data-model.md `TrackedResource.parent`);
        - `createMapperSnapshot`, with `parent` `mapper-config`;
        - `onboardProvider`, after looking up the provider ID by proxy code.
    - Delete helpers call `markCleaned` after a 2xx or 404, except for soft-deleted types.
    - Every mutating helper calls `assertDataChangesAllowed()` first.
    - Error messages stay unchanged.
- [x] T036 [P] [US1] Move the Transformer typed client with `git mv` from utils/api-requests/transformer/ to products/transformer/api/, and create products/transformer/api/index.ts:
    - `createTransformer` always tracks (product `transformer`, type `transformer`). Transformer deletion is documented as soft, so deleted records remain in cleanup scripts.
    - Mutating helpers call `assertDataChangesAllowed()`.
    - URLs are built with `routeUrl('transformer.api', …)`.
- [x] T037 [P] [US1] Move utils/assertions.helper.ts to shared/assertions.ts and utils/api-requests/ApiErrorBody.ts to shared/api-error-body.ts with `git mv`. Content is unchanged.
- [x] T038 [P] [US1] Migrate tests/api/uap/config-management/providers/delete-provider.spec.ts to tests/uap-standard-proxy/api/config-management/providers/delete-provider.spec.ts, and specs/delete-provider.md to delete-provider.plan.md beside it, both with `git mv`. **These rules also apply to T039–T041.**
    - Plan: content unchanged, except a note that §8 can pass for the wrong reason, because `fis-local` reloads proxy configuration only on restart.
    - Imports: `@fixtures`, `@config`, `@shared/*`, and `@products/uap-standard-proxy/api`.
    - Replace `test.skip(!hasToken(), …)` with `requireIdentity('uap-config-admin')`.
    - Replace the local `uid()` with `uid('uap-standard-proxy')`.
    - Build the proxy context from the `uap-standard-proxy.proxy-runtime` binding with `authHeaders('uap-config-admin')`. This is the same client as before, which keeps parity.
    - Tags: describe-level `@uap-standard-proxy @api @regression`. Section 1 also gets `@auth` and `requireRealAuth('uap-standard-proxy.config-api')`.
    - Call `trackResource` after every successful raw create.
    - Where the spec has an always-skipped `test.skip('TC-1.3 — Returns 403 when token lacks write:configs scope', …)` (delete-provider-api-endpoint, delete-mapper-config, delete-mapper-config-snapshot), make it a real test. It calls `requireIdentity('uap-config-reader')`, sends the request with that read-only identity, and asserts the exact 403 its plan states. Update that plan case's preconditions to name the identity (FR-003 exception; constitution Security: 401/403 cases MUST run on real-sign-in surfaces).
    - Titles and `TC-x.y` IDs stay unchanged.

    Depends on T035, T037.

- [x] T039 [P] [US1] Migrate tests/api/uap/config-management/api-configs/delete-provider-api-endpoint.spec.ts and specs/delete-provider-api-endpoint.md to tests/uap-standard-proxy/api/config-management/api-configs/ under the rules of T038. This includes the section 4 proxy context.
- [x] T040 [P] [US1] Migrate tests/api/uap/config-management/mapper-configs/delete-mapper-config.spec.ts and specs/delete-mapper-config.md to tests/uap-standard-proxy/api/config-management/mapper-configs/ under the rules of T038. Call `trackResource` after the raw create in TC-4.1.
- [x] T041 [P] [US1] Migrate tests/api/uap/config-management/mapper-configs/delete-mapper-config-snapshot.spec.ts and specs/delete-mapper-config-snapshot.md to tests/uap-standard-proxy/api/config-management/mapper-configs/ under the rules of T038.
- [x] T042 [US1] Remove what the restructure replaces, then confirm `npx tsc --noEmit` passes. Depends on T035–T041.
    - utils/: config.ts, auth.helper.ts, token-manager.ts, resource-tracker.ts, README.md, and api-requests/index.ts.
    - tests/api/, tests/ui/.gitkeep, and specs/README.md.
    - The `@helpers/*` alias in tsconfig.json.
- [x] T043 [US1] Add `TEST_PRODUCTS` and `TEST_LAYERS` to config/selection.ts (contracts/test-selection.md "Selection variables"):
    - Keep only the listed products and layers.
    - Refuse unknown values, listing the valid ones.
    - Turn an empty selection into a single `empty-selection` project with the notice `No tests selected: <reason>`.
- [x] T044 [P] [US1] Create tests/\_platform/selection.spec.ts (quickstart.md V3, V4) to check that:
    - `TEST_PRODUCTS=transformer TEST_LAYERS=api` resolves to `transformer-api` and its preflight only;
    - API selections contain no browser project;
    - unknown values are refused;
    - `TEST_PRODUCTS=transformer TEST_LAYERS=ui` yields `empty-selection`.
- [x] T045 [P] [US1] Create tests/\_platform/tags-and-plans.spec.ts (data-model.md "TestPlan and TestCase": `TestPlan` plan path, `TestCase` case ID and tags; Constitution II). For every test under tests/<product>/ and tests/cross-product/, check that:
    - it carries its product, layer, and exactly one purpose tag (`@smoke` or `@regression`);
    - its spec has a sibling `<suite>.plan.md`;
    - every `TC-x.y` in its titles appears in the plan, and every case in the plan appears in a title.
- [x] T046 [P] [US1] Create tests/\_platform/tracking-coverage.spec.ts (FR-027) to check that:
    - every creating helper in products/\*/api calls `trackResource`;
    - every test that sends a raw `POST` to a create route references `trackResource`.
- [x] T047 [US1] Update AGENTS.md (FR-032, US1 AS3):
    - Rewrite the layout, path-alias, fixtures, and resource-tracking sections for the new structure.
    - Add the contributor-guide sections "Add a product" and "Add an API test".
- [x] T048 [US1] Validate SC-001 (quickstart.md V2):
    - Rename the `.env` keys, keeping the same `fis-local` addresses and identities.
    - Run `npx cross-env PLAYWRIGHT_JSON_OUTPUT_NAME=.baseline/after-migration.json playwright test --project=uap-standard-proxy-api --reporter=json`.
    - Compare each `TC-x.y` outcome with .baseline/before-migration.json, and record any accepted difference in the affected `<suite>.plan.md`. The one expected difference is the three `TC-1.3` cases: skipped before; after, skipped as a missing identity without `UAP_CONFIG_READER_CLIENT_*`, or passed with it (FR-003, quickstart.md V2).

**Checkpoint**: The MVP is complete: migrated suites run under the new structure with parity, and product or layer selection works.

---

## Phase 4: User Story 2 - One-switch environment selection with per-product identities (Priority: P1)

**Goal**: One `TEST_ENV` switch, per-surface overrides, per-identity credentials, and a fail-fast refusal of invalid configuration.

**Independent Test**: Run quickstart.md V5–V7 with the migrated suites. An override redirects only its product; a missing identity skips only that product's tests and is counted in `summary.json`; `TEST_ENV=foo` is refused before any test runs.

- [x] T049 [US2] Add per-surface address overrides to config/index.ts: `UAP_CONFIG_API_URL`, `UAP_CONFIG_API_BASE_PATH`, `UAP_PROXY_RUNTIME_URL`, `TRANSFORMER_API_URL`, `CONTRACTS_ROUTING_API_URL`. Each affects only its surface and never changes availability (FR-007; data-model.md `SurfaceBinding.baseUrl`, `SurfaceBinding.available`).
- [x] T050 [US2] Make config/index.ts refuse an unknown `TEST_ENV` while the config loads, with `Unknown TEST_ENV "<v>". Known: local` (data-model.md `Environment.id`).
- [x] T051 [US2] Create config/validate.ts as pure functions implementing refusal rules 1–7 of contracts/environment-config.md "Validation" (data-model.md `SurfaceBinding.authMode`, `Environment.allowsDataChanges`):
    - legacy URL keys, naming the replacement key;
    - loopback-only surface URLs in `local`;
    - bypass declared outside `local`;
    - missing `metadata.requires` settings, naming the project, product, and variable;
    - invalid simulator settings (`SIM_PROVIDER_BASE_URL` must be HTTPS);
    - selections without `@read-only` coverage in environments that disallow data changes.
- [x] T052 [US2] Create global-setup.ts and register `globalSetup: './global-setup'` in playwright.config.ts (FR-008). It collects `config.filteredProjects` plus their transitive dependencies, runs config/validate.ts, and throws before any test on a violation. Depends on T051.
- [x] T053 [P] [US2] Create tests/\_platform/environment.spec.ts (quickstart.md V6). It checks:
    - each refusal rule, against a synthetic environment;
    - a missing setting refuses only the selected product;
    - an override affects only its surface;
    - identity fallback order and the missing-identity reason;
    - the token error omits the response body (stubbed with a local `http.createServer`);
    - the tracker and the typed mutators throw `Data changes are not allowed in <env>`;
    - `provider-simulator` does not require `SIM_KEYSTORE_PASSWORD` (contracts/environment-config.md "Validation").
- [x] T054 [US2] Add the "Configure environments and identities" contributor-guide section to AGENTS.md: `TEST_ENV`, overrides, identities and their declared fallbacks, refused legacy keys, and bypass rules (FR-032).
- [x] T055 [US2] Validate against `fis-local` with the migrated suites (quickstart.md V5–V7):
    - An override redirects only its product, which is then blocked by preflight.
    - With `UAP_CONFIG_CLIENT_ID` and `AUTH_CLIENT_ID` unset, the authenticated UAP cases are skipped with `missing identity uap-standard-proxy/uap-config-admin …`.
    - test-results/<runId>/summary.json reports `passed-with-skips`, with skip counts per product.

**Checkpoint**: US1 and US2 both work. Configuration errors stop a run before any test executes.

---

## Phase 5: User Story 3 - UI tests for products with web interfaces (Priority: P2)

**Goal**: The UI layer machinery: UI projects, one sign-in per role, page models, API-side arrange, and failure evidence. It is validated offline, because no UI surface runs in `fis-local` yet (FR-014).

**Independent Test**: `npm run test:platform` passes `ui-layer.spec.ts` against a synthetic environment with one real-auth and one bypass UI surface. In `local`, API selections start no browser. The acceptance scenarios in spec.md run when the first UI surface joins `fis-local`.

- [x] T056 [US3] Extend the registry types in products/registry.ts for UI surfaces:
    - role declarations (data-model.md `Identity.role`, `Identity.tenant`);
    - an optional sign-in function, provided by the product's page models in products/<product>/pages/.
- [x] T057 [US3] Generate UI projects in config/selection.ts for available `ui` surfaces (contracts/test-selection.md; FR-011, FR-017, FR-018):
    - `<product>-ui-session`: `default: false`, Chromium, only for surfaces with `authMode: real`.
    - `<product>-ui`: Chromium with `devices['Desktop Chrome']`, `screenshot: 'only-on-failure'`, and `trace: 'retain-on-failure'`. It depends on the session project, or on preflight when there is no session project.
- [x] T058 [US3] Create tests/\_setup/ui-session.setup.ts (FR-011, FR-013, SC-007). For each role of the product's real-auth UI surfaces:
    - guard with `requireIdentity`;
    - sign in once, through the product's sign-in page model;
    - save the storage state to `.auth/<env>/<product>-<role>.json`, which is never logged or attached.

    Export the sign-in routine so T059 can reuse it for one re-sign-in when a session expires.

- [x] T059 [US3] Create fixtures/ui.fixture.ts and merge it in fixtures/index.ts (FR-015, FR-016). It provides:
    - a `role` option that loads the role's storage state (no session on bypass surfaces);
    - session-expiry handling: when the product's page model reports that the saved session was rejected (for example, a redirect to sign-in), sign that role in again **once** with T058's routine, overwrite its storage state, and continue the test. A second rejection fails the test (spec edge case "Session expiry"; SC-007);
    - page-model fixtures from products/<product>/pages/;
    - the API contexts used to arrange and clean up data.
- [x] T060 [P] [US3] Create tests/\_platform/ui-layer.spec.ts with a synthetic environment where one real-auth and one bypass UI surface are available (research R2; FR-018). It checks:
    - the expected UI and session projects, their dependencies, and browser options;
    - no session project for the bypass surface;
    - session paths under `.auth/<env>/`;
    - no UI project in `local`;
    - no browser project for API-only selections.
- [x] T061 [US3] Add the "Add a UI test" contributor-guide section to AGENTS.md: page models per product, role sessions, API-side arrange and cleanup, locator rules (role, label, or `data-testid`), and bypass handling (FR-032).

**Checkpoint**: The UI layer is ready for the first surface that joins `fis-local`. Its smoke suites then follow FR-034a.

---

## Phase 6: User Story 4 - Cross-product end-to-end flows (Priority: P2)

**Goal**: The `cr-cancellation` flow, Contracts Routing → UAP proxy runtime → TMIS simulator (WireMock), with preflight, a correlation ID, per-hop failure reporting, and the seed step.

**Independent Test**: Run quickstart.md V10–V13. TC-1.1 to TC-1.4 pass. With the simulator down, the endpoints not repointed, or `cr-api` stopped, the flow is reported as blocked and names the cause. Stub mode is reported as a skip. 10 consecutive runs pass.

- [x] T062 [US4] Create relationships/map.ts per contracts/relationship-map.md:
    - The typed `Relationship`, `Flow`, and `RelationshipMap`.
    - Relationships R1, R2, R3a, R3b, R4, and R5 (planned).
    - Flow `cr-cancellation` with its three hops.
    - The `local` prerequisites P1–P6: owner, the ID of their read-only check in shared/preflight/prerequisites.ts, and the seed action.

    Covers data-model.md `Relationship.id`, `Relationship.caller`, `Relationship.callee`, `Relationship.purpose`, `Relationship.interface`, `Relationship.status`, `Relationship.environments`, `Relationship.coveredBy`, `Flow.id`, `Flow.hops`, `Flow.prerequisites`, `EnvironmentPrerequisite.id`, `EnvironmentPrerequisite.environment`, `EnvironmentPrerequisite.owner`, `EnvironmentPrerequisite.seed`.

- [x] T063 [P] [US4] Create simulator/compose.yaml per contracts/provider-simulator.md "Deployment":
    - Compose project `coolkid-sim`, image `wiremock/wiremock:3.13.3`.
    - Ports: `127.0.0.1:9080` → 8080, and `${SIM_HTTPS_BIND}:${SIM_HTTPS_PORT}` → 8443.
    - The PKCS12 keystore flags, with `./certs` mounted read-only.
    - `--disable-banner --max-request-journal-entries 10000`.
    - A health check on `/__admin/health`.
- [x] T064 [P] [US4] Create scripts/sim-certs.mjs (Node built-ins only):
    - Read `${FIS_LOCAL_DIR}/.certs/localhost.pem` and the `tlsKeyPem` value in `tmis-mock-tls.environment.yaml`.
    - Write the key to a temporary file with mode 0600.
    - Run `alpine/openssl:3.5.10` (pinned, constitution Stack) with `pkcs12 -export … -passout env:SIM_KEYSTORE_PASSWORD` to produce simulator/certs/tmis-sim.p12.
    - Delete the temporary key, and never print key material.
    - Keep an existing keystore unless `--renew` is passed.
- [x] T065 [P] [US4] Create simulator/tmis/replies.ts: typed TMIS reply builders for search, quote, cancel, and error bodies, per contracts/provider-simulator.md "Reply shapes" (data-model.md `ProviderScenario.search`, `ProviderScenario.quote`, `ProviderScenario.cancel`).
- [x] T066 [P] [US4] Create simulator/tmis/defaults.ts with fixed mapping IDs:
    - the token stub (`client_id=${TMIS_SIM_CLIENT_ID}`, `client_secret=${TMIS_SIM_CLIENT_SECRET}` → a fixed token);
    - the priority-100 `501 not scripted` fallback.
- [x] T067 [US4] Create simulator/tmis/scenarios.ts with `activeWithRefund`, `notActive`, `refundBelowMinimum`, `providerError`, and `emptySearch`, composed from replies.ts. Depends on T065.
- [x] T068 [US4] Create simulator/provider-simulator.ts, the `ProviderSimulator` adapter:
    - `health`.
    - `ensureDefaults`: `POST /__admin/mappings/import` with `duplicatePolicy: OVERWRITE`.
    - `register`: wiremock-captain for single-pattern stubs, and checked admin REST calls for the VIN + `coreSystems` search stubs, all at priority 1.
    - `calls(vin)`: `/__admin/requests/find`.
    - `release`: delete the mapping IDs, then `/__admin/requests/remove` for the VIN.
    - Every call checks `response.ok`, and no global reset call is ever made.

    Covers data-model.md `ProviderScenario.vin`, `ProviderScenario.stubIds`, `RecordedCall.operation`, `RecordedCall.body`, `RecordedCall.headers`, `RecordedCall.loggedAt`. Depends on T066, T067.

- [x] T069 [P] [US4] Create the Contracts Routing typed client in products/contracts-routing/api/ (research R5):
    - cancellations.types.ts: the request; the response with `outcome`, `reasonCode`, `cancelCallStatus`, `retryable`, and `correlationId`; and the error shape.
    - cancellations.requests.ts: `POST /v1/product-contracts/cancellations` with `X-Api-Provider: TMIS`.
    - local-admin.requests.ts: `GET /__local/config` and `GET /__local/logs?correlationId=`.
    - index.ts.
- [x] T070 [P] [US4] Create products/contracts-routing/data/cancellation-request.builder.ts. It builds a request for a given VIN with providerId `14868882622884533813` and lenderId `28894464156139754`. Its sale date, retail price, product, and customer name match the TMIS scenario defaults under the research R5 matching rules.
- [x] T071 [P] [US4] Create products/uap-standard-proxy/api/proxy-runtime/tmis.requests.ts and tmis.types.ts, for the proxy runtime's TMIS search route (`/v1/search` with `X-Api-Provider: TMIS`) under the integrator identity. Export them from products/uap-standard-proxy/api/index.ts. Depends on T035.
- [x] T072 [P] [US4] Add `syntheticVin()` to shared/ids.ts: 17 characters, prefix `PWT`, derived from the run ID, worker index, and a counter, so every test attempt gets a fresh VIN (data-model.md `ProviderScenario.vin`).
- [x] T073 [US4] Create shared/preflight/prerequisites.ts with read-only checks. Each returns `present`, `missing`, or `unknown` (data-model.md `EnvironmentPrerequisite.verify`). Depends on T062, T068, T069.
    - P1: the Contracts Routing `/__local/config` keys.
    - P2: an integrator whose `auth0Id` equals `UAP_INTEGRATOR_CLIENT_ID` and that allows `TMIS`.
    - P3: the TMIS provider, its search, quote, and cancel endpoints, and its transformers and mapper configs.
    - P4: the endpoint and `AuthRequest.Url` origins equal `SIM_PROVIDER_BASE_URL`.
    - P5: simulator health and the default mapping IDs.
- [x] T074 [US4] Create fixtures/flow.fixture.ts and merge it in fixtures/index.ts, per contracts/provider-simulator.md "Fixtures" and contracts/run-summary.md:
    - Worker-scoped `tmisSimulator`.
    - `requireSimulator()`: calls `markBlocked` when the simulator is unhealthy, upserts the default stubs when it is healthy, and never starts it.
    - `tmisScenario(builder)`: registers the scenario, attaches `calls(vin)`, and releases the scenario even when the test fails.
    - Worker-scoped `liveRouteProbe()` (live P4 check).
    - `correlationId`: `pwt-<runId>-<testIdHash>`.
    - `flowPreflight(flowId)`: checks P1–P3 and calls `markBlocked` naming the missing prerequisite.
    - `skipStubMode()`.
    - `attachFlowEvidence()`: attaches redacted `cr-response.json`, `cr-logs.json`, `provider-calls.json`, and `flow-hop.txt`, and starts the failure message with the failing hop.

    Depends on T068, T069, T072, T073.

- [x] T075 [US4] Create tests/\_setup/provider-simulator.setup.ts. Depends on T068.
    - Check `/__admin/health`.
    - If the simulator is unhealthy and `SIM_AUTOSTART` is true, run `docker compose -f simulator/compose.yaml up -d --wait --wait-timeout 90` once, then check again. If that start is needed and `SIM_KEYSTORE_PASSWORD` is unset, throw `blocked by provider-simulator: SIM_KEYSTORE_PASSWORD not set (needed to start the simulator)` instead.
    - Upsert the default stubs.
    - On failure, throw `blocked by provider-simulator: <reason>`.
- [x] T076 [US4] Generate the `provider-simulator`, `cross-product`, and `seed` projects in config/selection.ts, per contracts/test-selection.md. Depends on T062.
    - `cross-product` is generated only when a flow is eligible: every hop surface is available and every hop's relationship applies.
    - `cross-product` depends on `provider-simulator` and on the preflight of every involved product.
    - With `TEST_PRODUCTS`, keep only the flows that involve a listed product; with `TEST_LAYERS` lacking `cross-product`, generate no `cross-product` project (contracts/test-selection.md "Selection variables").
    - `metadata.requires` follows contracts/environment-config.md; `provider-simulator` requires `SIM_ADMIN_URL` and `SIM_PROVIDER_BASE_URL` only.
- [x] T077 [US4] Add the npm scripts `test:flows`, `seed`, `seed:restore`, `sim:certs`, `sim:up`, and `sim:down` to package.json (contracts/test-selection.md "npm scripts").
- [x] T078 [US4] Create tests/\_seed/seed-prerequisites.seed.ts per contracts/seed-prerequisites.md (SC-015). Depends on T035, T073.
    - One test per prerequisite P1–P6, in `SEED_MODE=apply` or `restore`, each with a `seed` annotation stating its outcome.
    - P2 apply: create the integrator through `createIntegrator` (name `contracts-routing-pwt-<hash>`) only when no `auth0Id` match exists.
    - P2 restore: use a targeted MongoDB cleanup script to delete only integrators identified through the API whose names start `contracts-routing-pwt-` and whose `auth0Id` equals `UAP_INTEGRATOR_CLIENT_ID`. Guard the database deletion by ID, name prefix, and auth0Id; verify removal and report `removed`. The API has no DELETE endpoint.
    - P4: back up through fis-local's `mongo-backup` with `--no-deps`, then repoint only API-selected, exclusively TMIS endpoint IDs with guarded MongoDB updates. Refuse shared endpoints and unexpected origins, verify the result, and remind the user to restart `uap-proxy`.
    - No secret is read or written.
    - Print a final outcome table.
- [x] T079 [US4] Make global-teardown.ts leave resources created by the `seed` project in apply mode (label `seed-prerequisites`) out of the cleanup scripts, and list them in the seed summary instead. Resources recorded by the restore run (label `seed-restore`) stay in its script (contracts/seed-prerequisites.md "Guarantees: Cleanup").
- [x] T080 [US4] Write tests/cross-product/cr-cancellation/cr-cancellation.plan.md, with each case's preconditions, steps, expected status, body assertions, and cleanup (data-model.md "TestPlan and TestCase": `TestCase` case content):
    - Preconditions P1–P6.
    - Cases with the research R5 expected outcomes: TC-1.1 cancelled (`@smoke`), TC-1.2 not Active, TC-1.3 refund below minimum, TC-1.4 provider error (all three `@regression`). Each expects `outcome`, `reasonCode`, `cancelCallStatus`, `retryable`, the echoed correlation ID, and the provider-hop journal entries.
    - Blocked and stub-mode behavior, and the evidence attached on failure.
- [x] T081 [US4] Implement tests/cross-product/cr-cancellation/cr-cancellation.spec.ts per its plan. Depends on T069–T076, T080.
    - Describe-level tags: `@contracts-routing @uap-standard-proxy @transformer @cross-product @flow:cr-cancellation`. The purpose tag goes on each test: TC-1.1 `@smoke`, TC-1.2 to TC-1.4 `@regression` (contracts/test-selection.md "Tags").
    - Each test:
        - runs `flowPreflight` and `liveRouteProbe`;
        - registers its own `syntheticVin()` scenario and sends the request with its correlation ID;
        - calls `skipStubMode()` on `STUB_RESPONSE`;
        - asserts the Contracts Routing outcome and the simulator journal (VIN and correlation header);
        - attaches flow evidence on failure.
- [x] T082 [US4] Pin the correlation header at the provider hop on the first live run, either `X-Correlation-ID` or `x-upstream-trace-id` (research R10). Record it in tests/cross-product/cr-cancellation/cr-cancellation.plan.md and in the spec assertion.
- [x] T083 [P] [US4] Create tests/\_platform/simulator-safety.spec.ts (Constitution I, III; FR-019). It scans simulator/, fixtures/, and tests/ for:
    - forbidden calls to the shared server: `clearAll`, `clearAllExceptDefault`, `DELETE /__admin/mappings`, `DELETE /__admin/requests`, and `/__admin/reset`;
    - any `page.route` or `context.route` that fakes a CoolKid product.
- [x] T084 [US4] Extend tests/\_platform/project-generation.spec.ts to cover:
    - generation of `provider-simulator`, `cross-product`, and `seed`;
    - the `cross-product` dependencies;
    - no `cross-product` project when a hop surface is unavailable;
    - `TEST_PRODUCTS` and `TEST_LAYERS` filtering of flows.
- [x] T085 [US4] Add the "Add a cross-product flow", "Provider simulator", and "Seed prerequisites" sections to AGENTS.md (FR-032).
- [x] T086 [US4] Validate against `fis-local` (quickstart.md V10–V13):
    - The flows pass.
    - Blocked reporting works when the simulator is down, when the endpoints are not repointed, and when `cr-api` is stopped.
    - Stub mode is reported as a skip.
    - 10 consecutive runs pass.
    - All flows passed in 10 consecutive runs; simulator-down and unavailable Contracts Routing reporting were checked with isolated URL overrides, and stub mode against a separate real service. For P4, a real Contracts Routing → proxy request reached the original simulator instead of an isolated alternate; the worker probe was overridden to use the service's existing session after the identity-provider quota was exhausted, and the fixture reported P4 blocked.

**Checkpoint**: The flow passes end to end, and every blocking cause is named in the summary.

---

## Phase 7: User Story 5 - Relationship-aware ("impacted by") test selection (Priority: P3)

**Goal**: `TEST_IMPACTED_BY=<product>` selects the product, its transitive dependents through active relationships, and every eligible flow that involves it. Planned relationships are reported as "not yet covered". The relationship map is published as readable documentation.

**Independent Test**: Run quickstart.md V14, and check that `npm run test:platform` passes `impact.spec.ts` and `relationship-map.spec.ts`.

- [x] T087 [P] [US5] Create relationships/impact.ts with `applies(R, env)` and `impactedBy(product, env)`. `impactedBy` returns the impacted products, the eligible flows, and the planned relationships touching the result as not yet covered (contracts/relationship-map.md "Impact selection algorithm"; data-model.md `Relationship.status`, `Relationship.environments`, `Flow.products`).
- [x] T088 [US5] Add `TEST_IMPACTED_BY` to config/selection.ts, and pass `notYetCovered` from playwright.config.ts to the summary reporter's notices (FR-021a, FR-022). Depends on T087.
    - Products and flows come from `impactedBy`.
    - It is refused when combined with `TEST_PRODUCTS`. Unknown IDs are refused.
- [x] T089 [P] [US5] Create relationships/render.ts. It renders the three sections of relationships/README.md (Relationships, Flows, and Prerequisites per environment) from relationships/map.ts.
- [x] T090 [US5] Create tests/\_platform/relationship-map.spec.ts, add the `relationships:doc` npm script to package.json, and generate relationships/README.md. Depends on T089.
    - Check invariants 1–5 of contracts/relationship-map.md.
    - The "relationship map document" test writes relationships/README.md when `RELATIONSHIPS_DOC=write`, and otherwise fails on drift.
- [x] T091 [P] [US5] Create tests/\_platform/impact.spec.ts (SC-011):
    - The four worked examples of contracts/relationship-map.md, for `local`.
    - For every product in the map, the selection contains every suite and flow linked through active relationships, and none reached only through planned ones.
- [x] T092 [US5] Add the "Select runs" contributor-guide section to AGENTS.md: product, layer, purpose, and impact selection; `--project`, `--grep`, and `--list`; and empty selections (FR-032).
- [x] T093 [US5] Validate quickstart.md V14: `npx cross-env TEST_IMPACTED_BY=transformer playwright test --list` lists the Transformer, UAP, Contracts Routing, and cross-product projects, and prints `Not yet covered: R5`.

**Checkpoint**: Impact selection matches the map for every product, and the map's documentation is generated and in sync.

---

## Phase 8: User Story 6 - Consolidated reporting, smoke subset, and data hygiene across products (Priority: P3)

**Goal**: A smoke suite and plan for each of the 4 `fis-local` surfaces, the `test:smoke` subset (which also includes the flow's TC-1.1), and proof that concurrent runs keep their tracking and cleanup artifacts separate. The reporter and the cleanup infrastructure come from Phase 2.

**Independent Test**: Run quickstart.md V8, V9, V15, and V16. Smoke passes for the 4 surfaces and the flow's TC-1.1 in under 10 minutes; the report is grouped by product, layer, and flow; two concurrent runs produce separate, complete artifacts.

- [x] T094 [US6] Add `TEST_PURPOSE` to config/selection.ts (a per-project `grep` for `@smoke` or `@regression`), and add the `test:smoke` npm script to package.json.
- [x] T095 [P] [US6] Write tests/uap-standard-proxy/api/smoke/config-api.smoke.plan.md and implement config-api.smoke.spec.ts (FR-034a). Each plan case states preconditions, steps, expected status, body assertions, and cleanup (data-model.md "TestPlan and TestCase": `TestCase` case content). Tags: `@uap-standard-proxy @api @smoke`. Cases:
    - availability: `GET /proxy-configs/v1/health` → 200 with `status: "Healthy"`;
    - an authenticated happy path with `uap-config-admin`: `GET /proxy-configs/v1/providers` through the typed `getProviders` → 200 with a list body;
    - an unauthenticated 401, tagged `@auth`, with `requireRealAuth`.
- [x] T096 [P] [US6] Write tests/uap-standard-proxy/api/smoke/proxy-runtime.smoke.plan.md and implement proxy-runtime.smoke.spec.ts. Plan cases follow data-model.md `TestCase` case content. Cases:
    - availability: `GET /health`;
    - a TMIS search happy path with `uap-integrator-contracts-routing`, guarded by `requireSimulator()` and `liveRouteProbe()`, using its own VIN scenario;
    - an unauthenticated 401, tagged `@auth`.

    Depends on T071, T074.

- [x] T097 [P] [US6] Write tests/transformer/api/smoke/transformer-api.smoke.plan.md and implement transformer-api.smoke.spec.ts. Plan cases follow data-model.md `TestCase` case content. Cases:
    - availability: `GET /transformers/v1/health`;
    - an authenticated happy path with `transformer-admin`: `GET /transformers/v1/configs` through the typed `getTransformers` → 200 with a list body;
    - an unauthenticated 401, tagged `@auth`.
- [x] T098 [P] [US6] Write tests/contracts-routing/api/smoke/cancellations-api.smoke.plan.md and implement cancellations-api.smoke.spec.ts. Plan cases follow data-model.md `TestCase` case content. Cases:
    - availability: `GET /__local/config`;
    - a happy-path cancellation request for a `notActive` scenario, guarded by `requireSimulator()`, `liveRouteProbe()`, and `skipStubMode()` (contracts/test-selection.md: blocked, not failed, when the simulator is down);
    - the missing-bearer 401 case, tagged `@auth`, which is skipped on this bypass surface.

    Depends on T069, T074.

- [x] T099 [P] [US6] Create tests/\_platform/concurrency.spec.ts: two simulated run IDs write tracker events at the same time, and every record appears in exactly one run's tracker and script output (SC-010).
- [x] T100 [US6] Validate against `fis-local` (quickstart.md V8, V9, V15, V16):
    - Smoke passes for the 4 surfaces and the flow's TC-1.1 in under 10 minutes, with only the bypass skip.
    - Two concurrent `npm test` runs keep their artifacts separate.
    - Every created resource is either cleaned in-suite or listed in a cleanup script that runs without edits.
    - Smoke passed with only the bypass skip. Two concurrent full runs were blocked in their flows by the identity provider's monthly quota, but their 178 created resources were isolated, accounted for, cleaned with the two unedited scripts, and verified absent.

**Checkpoint**: All six stories are complete, and SC-013 is met.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, gates, and final validation across stories.

- [x] T101 [P] Replace the stale README.md with a short overview that points to AGENTS.md for the contributor guide (FR-032). Cover the purpose, prerequisites (`fis-local`, Docker, Node 24, and `npx playwright install chromium` for UI), setup, commands, and layout.
- [x] T102 Finalize AGENTS.md:
    - Remove the "migration in progress" governance note and its list of specs awaiting migration.
    - Update the Commands, Fixtures, Services & env, and Auth sections to the new keys and scripts.
    - Keep the research note.
- [x] T103 [P] Rewrite fixtures/README.md to describe fixtures/index.ts, api.fixture.ts, flow.fixture.ts, and ui.fixture.ts, or delete it.
- [x] T104 Run the gates (quickstart.md V1): `npx tsc --noEmit`, `npx prettier --check` on the changed files, and `npm run test:platform`.
- [x] T105 Run the secret scan of quickstart.md V17 across the repository, playwright-report/, test-results/, and db-cleanup-scripts/, and confirm 0 secret-bearing matches (SC-009). The original broad expression also matched field names, synthetic fixtures, and incidental base64; those candidates were classified without printing credentials.
- [ ] T106 Validate quickstart.md V18 and V19 in a scratch branch:
    - Time a contributor new to the repository who, following only AGENTS.md, adds a new Contracts Routing smoke case; it must pass within 2 hours (SC-004). Then add a dummy product by registration only (SC-005).
    - Break one assertion and confirm a non-zero exit code with `status: "failed"` in summary.json.
    - Partial validation: an isolated scratch project listed a newly registered product's preflight and API test. A scratch-branch Contracts Routing smoke case passed; after deliberately breaking it, `npm test` exited nonzero with `status: "failed"`. A timed exercise by a new contributor remains.
    - Consolidates duplicate tasks T127 and T141; do not substitute an experienced contributor.
- [x] T107 Delete the local .baseline/ folder once SC-001 parity is accepted. Verified identical outcomes for all 57 cases: 52 passed and 5 skipped.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 runs first, on the unchanged code. T002–T007 follow and can run in parallel.
- **Foundational (Phase 2)**: Depends on Setup. It blocks every user story.
- **US1 (Phase 3)**: Depends on Foundational. It is the MVP.
- **US2 (Phase 4)**: Depends on Foundational. Its self-check T053 and its validation T055 use the clients and suites migrated in US1.
- **US3 (Phase 5)**: Depends on Foundational only.
- **US4 (Phase 6)**: Depends on Foundational and on US1 (T035: the UAP client barrel and `createIntegrator` used by the seed step).
- **US5 (Phase 7)**: Depends on US4 (relationships/map.ts).
- **US6 (Phase 8)**: The config-API and Transformer smoke suites need only US1 (T037). The proxy-runtime and Contracts Routing smoke suites, and the full `test:smoke` run (which includes the flow's TC-1.1), need US4 (T069, T071, T074, T081).
- **Polish (Phase 9)**: Depends on every story being delivered.

### User Story Dependencies

```text
Setup ─▶ Foundational ─┬─▶ US1 (MVP) ─┬─▶ US2
                       │              ├─▶ US4 ─┬─▶ US5
                       │              │        └─▶ US6
                       └─▶ US3        └─▶ US6 (config-API and Transformer smoke only)
```

### Within Each Story

- Typed clients and data builders come before the specs that use them.
- Each `<suite>.plan.md` is written before or together with its spec (Constitution II).
- The tasks that edit config/selection.ts (T028, T043, T057, T076, T088, T094) and AGENTS.md (T047, T054, T061, T085, T092, T102) touch the same file, so they run one after another.
- Live validation tasks (T048, T055, T086, T093, T100) close each story.

### Parallel Opportunities

- Setup: T002–T007.
- Foundational: T009–T012 and T014 (after T008); T016, T017, T020, T022, T025, T027, and T030; and the self-checks T032–T034.
- US1: T035–T037 together, then T038–T041 together, plus T044–T046.
- US3 can proceed alongside US1, US2, and US4.
- US4: T063–T066 and T069–T072 together.
- US5: T087, T089, and T091.
- US6: T095–T099.

---

## Parallel Example: User Story 1

```bash
# Move the typed layers together:
Task: "T035 Move UAP typed clients to products/uap-standard-proxy/api/ with always-on tracking"
Task: "T036 Move the Transformer client to products/transformer/api/"
Task: "T037 Move assertions and ApiErrorBody to shared/"

# Then migrate the four suites and their plans together:
Task: "T038 Migrate delete-provider.spec.ts and its plan"
Task: "T039 Migrate delete-provider-api-endpoint.spec.ts and its plan"
Task: "T040 Migrate delete-mapper-config.spec.ts and its plan"
Task: "T041 Migrate delete-mapper-config-snapshot.spec.ts and its plan"
```

## Parallel Example: User Story 4

```bash
Task: "T063 simulator/compose.yaml"
Task: "T064 scripts/sim-certs.mjs"
Task: "T065 simulator/tmis/replies.ts"
Task: "T066 simulator/tmis/defaults.ts"
Task: "T069 Contracts Routing client in products/contracts-routing/api/"
Task: "T070 products/contracts-routing/data/cancellation-request.builder.ts"
Task: "T071 proxy-runtime TMIS client"
Task: "T072 syntheticVin() in shared/ids.ts"
```

## Parallel Example: User Story 6

```bash
Task: "T095 config-api smoke plan + spec"
Task: "T096 proxy-runtime smoke plan + spec"
Task: "T097 transformer-api smoke plan + spec"
Task: "T098 cancellations-api smoke plan + spec"
Task: "T099 concurrency self-check"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Capture the baseline (T001) before changing anything.
2. Complete Phase 1 (Setup) and Phase 2 (Foundational).
3. Complete Phase 3 (US1).
4. **Stop and validate**: SC-001 parity (T048), and the selection self-checks.

### Incremental Delivery

1. Setup + Foundational + US1: the restructured, parity-checked UAP suites (MVP).
2. Add US2: environment switching, overrides, identities, and fail-fast validation.
3. Add US4: the simulator, the seed step, and the `cr-cancellation` flow. US3 can be built in parallel.
4. Add US5: impact selection and the rendered relationship map.
5. Add US6: the four smoke suites, `test:smoke`, and concurrency proof (SC-013).
6. Polish: README.md, the final AGENTS.md, the gates, and the secret scan.

### Parallel Team Strategy

After Foundational: developer A takes US1 then US2; developer B takes US3; after T035, developer C takes US4, then US5 and US6.

---

## Notes

- Commit after each task or logical group. Use Conventional Commits, without a co-author trailer. Merge the feature as one change (pull request), so every new environment variable reaches `.env.example` and `config/` together (constitution, Security).
- Known items to confirm during implementation:
    - the correlation header name at the provider hop (T082);
    - the Transformer collection name in `fis-local` (T010);
    - how mapper snapshots are stored, and whether deleting an integrator is soft (T009);
    - delete-provider §8 under restart-only reload (T038).
- The integrator that seed P2 creates is long-lived. It is left out of per-run cleanup scripts (T079), and `npm run seed:restore` deletes it (T078).
- Never call a global reset on the shared simulator (T083). Never start, stop, or reset `fis-local` (FR-009a); the seed's repoint uses `--no-deps` (T078).

## Phase 10: Convergence

- [x] T108 CRITICAL Enforce the production data-change prohibition in `config/validate.ts` and `config/index.ts` even if a production environment is mistakenly registered with `allowsDataChanges: true`; add synthetic production-policy tests. per Constitution Security / FR-009 (contradicts)
- [ ] T109 CRITICAL Resolve the documented direct-MongoDB seed restore and repoint exception through a constitution-compliant typed-client path or a formally reviewed governance amendment before merge; preserve the guarded local-only behavior. per Constitution IV / plan: Complexity Tracking (contradicts)
    - Blocked: the live integrator DELETE is unavailable; the local proxy source exposes create, get, and update endpoints but no delete. Endpoint updates also lack the atomic guard used by the scoped MongoDB repoint. The exception has not received the required governance review.
    - Consolidates duplicate task T128.
- [x] T110 CRITICAL Resolve the conflict between real-auth 403 cases that skip when `uap-config-reader` is missing and the constitution's prohibition on skipping auth cases outside bypass mode; make the required identity failure explicit or obtain a reviewed governance amendment, and validate all three cases. per Constitution Security / FR-003 (contradicts)
    - Missing real-auth identity reports blocked and nonzero. All three live 403 cases passed against the real configuration API using a signed, read-only token from a local scope-aware fake issuer; this validates service authorization, not Auth0 integration. This supersedes T038 and T048's earlier missing-identity skip wording.
- [x] T111 CRITICAL Prevent credentials, tokens, and sensitive response data from reaching error messages, console output, or reports through typed clients' raw response bodies and summary labels; retain operation and status diagnostics and add sentinel-based redaction tests. per Constitution Security / FR-013 (contradicts)
- [x] T112 CRITICAL Prevent simulator token requests and shared token mappings from retaining or exposing client secrets or tokens in the WireMock journal or admin-facing artifacts; preserve safe request evidence and VIN-scoped cleanup, and test the behavior. per Constitution Security / FR-013 / FR-025a (contradicts)
    - The secure Compose gateway is running. Trusted HTTPS, public admin isolation, credential-free mappings and token journal entries, and VIN-scoped request/mapping cleanup passed against the deployed simulator. The isolated test project was removed.
- [ ] T113 CRITICAL Make `onboardProvider` safely and durably account for every successfully created provider, endpoint, mapper, and snapshot even if a subsequent lookup fails, omits parent IDs, or responses are reordered; add failure-path and multi-endpoint cleanup tests without guessing ownership. per Constitution III / FR-027 (partial)
    - Partial: reordered endpoints are associated only with API parents verified by lookup. When parent lookup fails, returned endpoint IDs and bounded API/version candidates are tracked; the cleanup script resolves exactly one match or refuses to delete. Focused checks and isolated MongoDB validation passed. Full recovery remains blocked when the provider ID or successful response itself is unavailable; no ownership is guessed.
    - Consolidates duplicate task T129.
- [x] T114 CRITICAL Partition UI session state by environment, product, role, and run in `shared/auth/ui-session.ts` and its fixtures; verify concurrent runs cannot overwrite each other's sessions and retain the one-recovery limit. per Constitution III / FR-011 / SC-007 (contradicts)
    - Session paths now use `.auth/<env>/<runId>/`, superseding T058's earlier shared-path wording.
- [x] T115 CRITICAL Reserve run identifiers atomically before using tracker and report directories so simultaneous starts cannot reuse the same random ID; test forced collisions and preserve independent run artifacts. per Constitution III / FR-028 / SC-010 (partial)
- [x] T116 CRITICAL Fix `delete-provider-api-endpoint.spec.ts` TC-3.2 to inspect the actual nested endpoint response and prove the deleted endpoint is absent, with a positive control that fails for a present endpoint. per Constitution V / FR-003 (contradicts)
    - The nested lookup validates the response shape, TC-3.1 confirms the endpoint exists before deletion, and offline positive/negative controls pass. Both live cases passed against the newer configuration API image with the scoped local issuer; their four tracked resources were cleaned and verified absent.
- [x] T117 CRITICAL Assert the documented empty 404 bodies in the migrated provider and provider-endpoint cases, and reconcile any verified contract differences with their adjacent plans without changing case identifiers. per Constitution V / FR-031 (partial)
    - The newer local configuration API image returned `application/problem+json` bodies, not empty bodies. The four affected cases and adjacent plans now assert the verified contracts; all passed live using the scoped local issuer, and their tracked resources were cleaned.
    - Consolidates completed duplicate task T130.
- [x] T118 CRITICAL Replace raw setup and secondary cleanup mutations in migrated specs, including the mapper and endpoint `beforeAll` deletes, with typed-client operations while preserving required status assertions. per Constitution IV / FR-004 (contradicts)
    - The affected mutations use typed clients with exact status assertions; offline checks and live mapper TC-4.1 and endpoint TC-2.7 passed with local fake-issued tokens. Endpoint routing now deletes only after the positive control; its full live case remains in T136.
- [x] T119 CRITICAL Extend flow failure handling to include scenario registration, context creation, and teardown failures, so each actual failure reports the failing hop and correlation identifier with safe evidence. per Constitution VI / FR-024 (partial)
    - Setup, teardown, preflight disposal, and route-probe failure paths pass focused offline checks with redacted hop/correlation evidence. All four live flow scenarios passed ten consecutive runs with local fake-issued tokens and the secured simulator.
- [x] T120 CRITICAL Assert the observable Transformer-hop outcomes and relevant transformed request and response fields in the cross-product flow, with focused checks for incorrect transformations. per Constitution V / US4/AC1 (partial)
    - The flow checks transformed agreement, refund, reference, quote, and cancellation fields; offline negative controls and ten consecutive live runs passed with local fake-issued tokens.
- [x] T121 CRITICAL Align the smoke and cross-product `describe` groups with their plans' numbered sections, and extend the plan-sync self-check to detect grouping drift. per Constitution II / FR-031 (contradicts)
    - Plan-sync positive and negative checks pass, and Playwright discovers the smoke and flow cases under the matching numbered groups.
- [x] T122 CRITICAL Import `test` and `expect` through `@fixtures` in infrastructure `.spec.ts` files, retaining direct Playwright imports only for needed types or other APIs. per Constitution IV (contradicts)
- [x] T123 Preserve and restore each TMIS endpoint's actual prior origin, or safely refuse restoration when the prior state cannot be established; cover endpoints already pointing at the simulator and mixed initial origins. per FR-025a / FR-009b (contradicts)
    - Restore now refuses an origin change when prior values are unknown, superseding T078's reversible-origin-swap wording.
- [x] T124 Prevent concurrent runs with different simulator credentials from overwriting one another's shared default mappings; verify mismatches are isolated or refused without globally resetting the simulator. per FR-028 / SC-010 (partial)
- [x] T125 Report bypass surfaces that actually participated in the selected run rather than every available bypass surface; cover product-only and platform-only selections. per FR-012a / SC-016 (partial)
- [x] T126 Extend the tag-and-plan self-check so cross-product cases must carry every product tag declared by their flow, not merely one registered product tag; add a negative self-check. per T045 / FR-005 (partial)

## Phase 11: Convergence

- [x] T131 CRITICAL Align the migrated proxy-routing cases' runtime credentials with the surface's declared identity, or obtain a reviewed governance resolution that preserves their intended behavior; cover unauthorized identity reuse. per Constitution Security / FR-010 (contradicts)
    - The runtime explicitly declares config-admin as the migration-parity alternative and the plans document its limited use. Surface contexts reject undeclared identities before obtaining credentials; focused positive and negative checks pass. Live routing behavior remains covered by T133 and T136.
- [x] T132 CRITICAL Assert the actual HTTP 404 status in provider deletion TC-8.1 in addition to the error body, and add a negative control for a mismatched HTTP status. per Constitution V / FR-031 (contradicts)
    - Both proxy cases use the shared HTTP-and-problem-status assertion; its mismatched-status negative control passes. Live routing validation remains in T136 and depends on T131 and T133.
- [x] T133 CRITICAL Add a positive live-routing control for the migrated provider and endpoint rejection cases, and report a missing or stale route as blocked rather than accepting a 404 for the wrong reason. per Constitution V / FR-003 (partial)
    - Each case requires its unique simulator response and journal entry before asserting rejection; its scoped mapping and journal are cleaned in `finally`. Offline positive/negative controls and a live simulator probe passed. Against the current runtime both cases were correctly reported blocked rather than passed; a green end-to-end routing run remains in T136.
- [x] T134 CRITICAL Prevent credentials and tokens in tracker descriptions, labels, and test titles from being persisted or included in cleanup scripts, including short configured secrets; add focused sentinel tests. per Constitution Security / FR-013 / SC-009 (contradicts)
    - Tracker events are redacted before persistence; cleanup comments reuse the same redaction, including short configured secrets and issued opaque tokens. Focused offline checks pass.
- [x] T135 CRITICAL Make simulator scenario release attempt every owned mapping deletion and VIN-scoped journal removal despite individual failures, preserving actionable recovery information without touching other runs; test partial failures. per Constitution III / FR-025a (partial)
    - Partial failures retain owned mappings for retry and report safe recovery IDs. Offline failure/retry checks and all four live flow scenarios passed.
- [ ] T136 CRITICAL Complete the remaining release-level live quality gates, including green positive-control routing cases and mutable stateful seed-project validation; report skips and blockers honestly and retain evidence of the completed checks. per Constitution Development Workflow / SC-013 / SC-017 (partial)
    - Using local fake-issued tokens and the run-scoped token broker, the three 403 cases and ten consecutive four-scenario flow runs passed. Smoke completed with 12 product/flow cases passed and one Contracts Routing bypass-auth case skipped. After the routing-control change, both migrated routing cases reported blocked; a live run with loaded routes is still needed. The stateful origin lifecycle passed against isolated MongoDB, but the mutable seed project has not been run end to end. Auth0 integration was not tested.
- [x] T137 CRITICAL Restrict cross-product project discovery to eligible flow IDs even when no product filter is set, and test mixed active, planned, and unavailable flows under default and cross-product-only selections. per Constitution VI / FR-021a (contradicts)
    - Default and cross-product-only selections now filter to eligible flow tags; mixed active, planned, and unavailable flow checks pass.
- [x] T138 Scope preflight checks and required surface settings to the selected product layers and flow dependencies, so an unselected UI surface cannot block an API-only selection; add synthetic mixed-surface tests. per FR-005 / FR-008 (partial)
    - Layer and native `--project` selections now narrow preflight requirements and checks, including declared flow prerequisites. Synthetic mixed-surface checks and live native-project and flow preflights passed.
- [x] T139 Refresh machine credentials for requests made through long-lived contexts before token expiry without replaying unsafe mutations, and test an expiring token across a running scenario. per spec: Session expiry / FR-010 (partial)
    - Requests obtain cached credentials and refresh before expiry; explicit authorization headers remain untouched. The expiring-context negative control and live flow/smoke checks passed.
- [x] T140 Preserve each seed-repointed endpoint's verified original origins and restore them safely, including mixed or already-simulator origins, with guarded isolation and tests; do not guess when prior state is unavailable. per FR-009b / FR-025a (partial)
    - The state capture, persistence, guarded apply, per-field restore, and state removal lifecycle passed against isolated MongoDB with mixed configured-source/simulator origins. Live read-only checks correctly refused automatic restoration of the historical repoint without state. Interrupted applies and unexpected origins require manual backup review. Full mutable `seed` project validation remains in T136.
