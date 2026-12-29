# AGENTS.md

## What this repo is

Playwright TypeScript API, UI, and cross-product test infrastructure for CoolKid products. Current suites exercise UAP, Transformer, and Contracts Routing; no UI surface is available in `local`. Tests can create persistent resources in `fis-local`.

## Governance

`.specify/memory/constitution.md` v3.0.0 governs this repository and takes precedence over this guide. Its local-only MongoDB seed exception and the amendment itself need review before merge; see the feature plan.

## Before start planning/implementation

For unfamiliar or complex features, research existing open-source projects on GitHub for planning and implementation. Compare their approaches, architecture, licenses, and trade-offs. Choose the most suitable solution for the current project instead of reinventing the wheel.

## Commands

- `npm test` — run default projects and their preflights.
- `npm run test:platform` — run offline platform self-checks.
- `npm run test:smoke` / `npm run test:flows` — run smoke or cross-product tests.
- `npm run seed` / `npm run seed:restore` — prepare or restore flow prerequisites.
- `npm run sim:certs`, `npm run sim:up`, `npm run sim:down` — prepare and manage the provider simulator.
- `npm run report` — open the newest per-run HTML report.
- `node scripts/evidence-report.mjs <runId> --out <dir>` / `node scripts/collect-cr-logs.mjs <runId> --out <file>` — build ticket evidence from a run; the `selftest` skill has the full procedure.
- `npm run relationships:doc` — regenerate `relationships/README.md` from `relationships/map.ts`.
- `npx playwright test --project=uap-standard-proxy-api -g "TC-3.1"` — run a case.
- `npm run lint` / `npm run lint:fix` — ESLint. The Husky pre-commit hook (`.husky/pre-commit`) runs gitleaks, then ESLint and Prettier on staged files.
- `deslop-please --allow .deslop-please.allow` — check code structure; the allow file lists the accepted findings. Install with `cargo install deslop-please`.
- `npx tsc --noEmit` — typecheck.
- `npx prettier --check <changed files>` — check formatting (4 spaces, single quotes, no semicolons).

CI uses one retry and two workers when `CI` is set. Lint rules, including the path-alias import rule, live in `eslint.config.mjs`; `.github/workflows/lint.yml` runs lint, the typecheck, the platform self-checks and a gitleaks history scan on pull requests and on `main`.

## Code structure

-  Run [`deslop-please`](https://github.com/deterministic-machines/deslop-please) to check for sloppy code structure.
-  Errors flagged by `deslop-please` must be fixed from first principles, don't do mechanical moves to hide them.
    - `module-cycle` & `tangle`: what is the indented layer of abstraction? Which module should be at which layer?
    - `field-leak` & `shallow-module`: Why we have these fields/functions at all? What are the patterns of use? Can they be hidden behind a narrow interface? Don't fix each leak one at a time, fix them holistically.
    - `time-in-test`: what is the test waiting for? Wait for that itself, or pass the clock in and let the test set it.
    - Draw a diagram to help user understand the before and proposed after structure.

## Layout and aliases

- `tests/<product>/<layer>/` contains suites and adjacent `<suite>.plan.md` files.
- `tests/_setup/` contains preflights; `tests/_platform/` contains offline self-checks of the infrastructure itself (project generation, tags-and-plans, traceability, simulator safety, reporter, teardown). Run `npm run test:platform` after changing `config/`, `shared/`, `products/registry.ts`, `relationships/`, `simulator/`, or test conventions; these checks enforce the plan and tag rules below.
- `products/registry.ts` registers product descriptors, surfaces, identities, and cleanup strategies. Each `products/<id>/product.ts` is the single source of truth for its product; typed clients live in `products/<id>/api/`, page models in `products/<id>/pages/`. Product IDs: `uap-standard-proxy`, `transformer`, `contracts-routing`, `express-recoveries`.
- `config/` contains environment bindings and project generation; `shared/` contains cross-product infrastructure.
- `relationships/map.ts` drives `TEST_IMPACTED_BY` (`impact.ts`) and the generated relationship document (`npm run relationships:doc`).
- `specs/NNN-*/` holds Spec Kit feature artifacts (spec, plan, tasks, quickstart, contracts), driven by `.specify/` and the `speckit-*` skills. Each feature's `quickstart.md` holds its validation procedure.
- `@fixtures` → `fixtures/index.ts`; `@config` and `@config/*` → `config/`; `@shared/*` → `shared/`; `@products/*` → `products/`; `@simulator/*` → `simulator/`; `@relationships/*` → `relationships/`; `@tests/*` → `tests/`; `@global-setup` and `@global-teardown` → the root files of the same names.

## How a run is assembled

- Projects are generated, not hand-written: `playwright.config.ts` calls `buildProjects()` in `config/selection.ts`, which combines the environment (`config/environments/<env>.ts`), the registry, and the selection variables. Add suites by registering surfaces and products, not by editing the config. Inspect the result with `npx playwright test --list`.
- Each product gets a `<product>-preflight` project (`tests/_setup/preflight.setup.ts`, health checks filtered to the selected surfaces). `<product>-api` and `<product>-ui` depend on it; a real-auth UI project depends on `<product>-ui-session` instead. `cross-product` depends on `provider-simulator` and every flow owner's preflight, and its grep comes from `@flow:<id>` tags. `seed`, `platform`, and setup projects are `default: false` and run only when named with `--project` or pulled in as a dependency.
- `global-setup.ts` walks the selected projects and their dependencies to find the surfaces and identities in use, validates the environment, and starts the run-scoped token broker.
- `global-teardown.ts` reads the run's resource tracker and renders the per-product cleanup scripts (`shared/cleanup/mongo-script.ts` plus each product's `cleanup.ts`). In a `seed` apply run, resources labelled `seed-prerequisites` are retained rather than scripted.
- Every artifact is keyed by run ID (`TEST_RUN_ID`, resolved in `config/index.ts`): `test-results/<runId>/`, `playwright-report/<runId>/`, `.test-runs/<runId>/`, `.auth/<env>/<runId>/`, and cleanup script names.
- `shared/reporting/summary-reporter.ts` prints the run summary: skipped or blocked identities, bypassed or unavailable surfaces, flows not yet covered, and known gaps. JSON and JUnit results go to `test-results/<runId>/`.

## Authentication and fixtures

- `shared/auth/token-manager.ts` caches OAuth client-credentials tokens per identity and worker. A run-scoped, memory-only broker shares each issuance across workers; independent runs acquire their own tokens. `AUTH0_TOKEN_URL` must be the full token endpoint ending in `/oauth/token`; `AUTH_URL` is its legacy fallback.
- Use the shared authentication helpers instead of requesting tokens per test. Failed acquisitions are throttled for 30 seconds; repeated independent runs can still consume issuer quota.
- The UAP config and Transformer admin identities accept their product-specific client credentials, with `AUTH_CLIENT_ID` / `AUTH_CLIENT_SECRET` as declared fallbacks. `uap-config-reader` has no fallback and is required for real-auth 403 cases.
- Surface contexts reject undeclared identities. The UAP runtime explicitly permits config-admin only for the two migrated routing cases; new runtime flows use the integrator identity.
- Local fake issuers may be used for `local` validation when each service trusts the issuer and audience. Use synthetic credentials, never real client secrets. These runs validate service-side token and scope handling, not Auth0 integration.
- `fis-local` started with fake auth publishes its issuers on loopback. The configuration API trusts only the scoped one, so its identities use the `uap-config-issuer` provider, whose `UAP_CONFIG_TOKEN_URL` falls back to `AUTH0_TOKEN_URL`. Set `AUTH0_TOKEN_URL=https://localhost:18443/oauth/token`, `UAP_CONFIG_TOKEN_URL=https://localhost:18444/oauth/token`, `AUTH0_AUDIENCE=local-debug`, and `NODE_EXTRA_CA_CERTS` to that stack's `.certs/fake-auth/ca.pem` in the shell, because Node reads it only at start. `UAP_INTEGRATOR_CLIENT_ID` must still be the integrator record's `auth0Id`.
- Guard authenticated tests with `requireIdentity()`. Missing identities are skipped and counted in the run summary. Guard auth cases with `requireRealAuth()`; when a real-auth case needs an identity, pass `{ authCase: true }` to `requireIdentity()` so missing credentials are reported as blocked rather than skipped.
- Import `{ test, expect }` from `@fixtures`. `apiRequest` / `authedRequest` target the UAP config API; `transformerApiRequest` / `authedTransformerRequest` target Transformer. The worker-scoped authenticated fixtures are available to `beforeAll`; they provide a bare context when credentials are missing.
- `surfaceContext(surfaceId, options)` creates and disposes a test-scoped context for a registered surface.

## Resource tracking and cleanup

- Every typed create records a resource automatically; the optional final label is descriptive only. Raw successful create requests must call `trackResource()` themselves.
- The tracker is `.test-runs/<runId>/resources.ndjson`. Teardown writes a separate script to `db-cleanup-scripts/<env>/<product>/<date>-<runId>.js`; the script contains the environment's database and collection prefix.
- UAP provider endpoints and versions are embedded in `apis`; mapper snapshots are separate `mapperConfigSnapshots` documents. Transformer uses `xtrans-transformers` in `local`. Soft-deleted records remain in cleanup scripts.
- If an onboarding endpoint's parent lookup fails, its cleanup script searches only the recorded candidate API/version IDs and refuses deletion unless exactly one endpoint matches. A missing provider ID still requires manual recovery.
- Run generated scripts with the connection hint in their header. Do not mix scripts or trackers across runs; never put credentials or personal data in resource descriptions.

## Add a product

1. Add its descriptor under `products/<product>/`, including surfaces, identities, health checks, URL variable names, and a cleanup strategy if it creates data.
2. Register its ID and surfaces in `products/registry.ts`, add its environment bindings in `config/environments/local.ts`, and register the descriptor. Add any environment variables to `.env.example` in the same change.
3. Add suites and adjacent plans under `tests/<product>/<layer>/`. Run the typecheck and `npm run test:platform`.

## Add an API test

1. Write `<suite>.plan.md` beside the spec, with stable `TC-x.y` cases, preconditions, steps, assertions, and cleanup.
2. Import fixtures from `@fixtures`, typed clients from `@products/<product>/api`, and assertions from `@shared/assertions`. Build paths with `routeUrl()` and use `uid(product)` for test data.
3. Tag each case with product, `@api`, and exactly one of `@smoke` / `@regression`; add `@auth` to authentication cases. Guard credentials and real-auth cases as above.
4. Track every successful raw create. Run the targeted suite against its live service, report skips, and run the generated cleanup script.

## Add a UI test

1. Register the UI surface, role identities, sign-in function, session-rejection check, and page-model factory in its product descriptor. Implement the page models under `products/<product>/pages/`; prefer role, label, and `data-testid` locators.
2. Set `uiSurface` and `role` with `test.use()`, and use the `pageModels` fixture rather than interacting with pages directly. Arrange and clean up data through typed API clients.
3. When a page model detects an expired session, it calls the supplied `recoverSession()` guard and resumes safely; actions are not automatically replayed. A role can be re-signed-in once per run. UI projects use one worker to avoid competing refreshes.
4. Real-auth sessions are stored under `.auth/<env>/<runId>/` and must never be logged or attached. Bypass surfaces use no saved session; auth tests call `requireRealAuth()`. Screenshots and traces are retained on failure.

No UI surface is currently available in `local`; the scaffolding is checked offline until one joins.

## Add a cross-product flow

Declare active relationships, hops, and prerequisites in `relationships/map.ts`, then add a plan and spec under `tests/cross-product/<flow>/`. Give cases their product, `@cross-product`, purpose, and `@flow:<id>` tags. Run prerequisite checks and the live-route probe before business requests; use a fresh `syntheticVin()` and correlation ID for each attempt. On failure attach redacted per-hop evidence.

### Cancellation cases (`cr-cancellation`)

- Each suite is a case table `<suite>.cases.ts` (`suiteTags`, `sections`, literal `rows`) whose spec calls `defineCaseTests(sections, rows, suiteTags)` from `case-table.ts`; the tags-and-plans check reads the rows, so `id`, `title`, `purpose`, and `auth` must be literals. A row states only what differs from `happyPath()` and `cancellationRequest(vin)`. Cases a row cannot express are literal tests in a `describe('<n>. <title> — bespoke')` that reuses the section number, calling the `runCancellationCase` fixture.
- Write TMIS replies with the named builders in `simulator/tmis/replies.ts` (`found`, `notFound`, `quote`, `refund(exact('0.50'))`, `cancelRejected`, `httpError`, `raw`, `dropped`, `slow`, and the others exported there) and `scenarioFor`/`ScenarioSpec` in `simulator/tmis/scenarios.ts`. Use `tmis: 'not-reached'` for requests that must not call the provider. `rawBody` sends a body that is not an object; `exactBodies` makes `quoteBody` and `cancelBody` list every field.
- Case prerequisites: P7 (Mazda provider and lender link, T002 rows), P8 (TMISFAULT provider, the simulator fault listener, and the `fis-local` correlation-ID hooks `token-fault-search|quote|cancel-`, `uap-reject-cancel-`, `voided-search-`), and P9 (raised search and quote timeouts, time-budget cases). A row with `hook` requires P8 automatically; a missing prerequisite reports the case as blocked.
- A row that cannot pass on the current stack sets `knownGap` from `known-gaps.ts`; the row keeps the correct expectation, and the gap's `actual` records the wrong result returned today. The case is an expected failure only while the response is exactly that result: the summary counts it in the `known gap` column and prints `not a full pass`. It fails when the gap no longer reproduces and when it breaks in any other way. Such a row cannot have `variants`. A row whose expectation differs from legacy because of repository data or a newer service rule sets `rewritten`.
- In `local`, `cr-api` serves one request at a time (`serialRequests` on its binding). The `cross-product` project runs on one worker, and every request to a serial surface, as well as each whole cross-product test, holds a machine-wide first-come-first-served slot under `.test-runs/.slots/` (`shared/http/serial-slot.ts`). Concurrent runs therefore alternate instead of queueing inside the service; time spent waiting for the slot does not count against test or request timeouts (the wait is a bounded `expect.poll`).
- `traceability.md` maps every legacy request (`legacy-requests.txt`) to its case and status; `tests/_platform/traceability.spec.ts` checks it. `ac-coverage.md` maps every ticket acceptance criterion to its cases and names what no case checks; add each new case to it (`tests/_platform/ac-coverage.spec.ts` checks it). For the parity procedure, see `specs/002-cancellation-e2e-migration/quickstart.md` section 5 and `scripts/parity-compare.mjs`.

## Select runs

- `TEST_PRODUCTS` is a comma-separated product list; `TEST_LAYERS` selects `api`, `ui`, and/or `cross-product`. `TEST_PURPOSE` selects `smoke` or `regression`.
- `TEST_IMPACTED_BY=<product>` selects active transitive dependents and eligible flows from the relationship map; planned relationships are reported but do not add tests. It cannot be combined with `TEST_PRODUCTS`.
- Use `--project`, `--grep`, and `--list` to narrow or inspect a selection. For example, `npx cross-env TEST_IMPACTED_BY=transformer playwright test --list`.
- An empty product/layer selection produces an `empty-selection` project and a notice; scripts using `--pass-with-no-tests` exit successfully.

## Provider simulator

The shared WireMock simulator serves the external providers listed in `simulator/provider-routes.cjs` (today only TMIS). Set `FIS_LOCAL_DIR` and `SIM_KEYSTORE_PASSWORD`, generate the `fis-local` development certificate files using that stack's instructions, then run `npm run sim:certs` and `npm run sim:up`. HTTPS binds to all interfaces by default; use it only for local mock data. A gateway handles mock authentication without putting credentials in WireMock and restricts administration to loopback. When no other run uses a legacy `coolkid-sim-wiremock-1` container, stop that specific container before `npm run sim:up`; it is not part of the new Compose services. Stop the new simulator with `npm run sim:down` only when no other run is using it.

Register a scenario per VIN through the flow fixture. Read and remove only that VIN's journal entries and mappings; never reset the shared simulator globally. The simulator project may start its own container, but never starts `fis-local`.

Structure: `simulator/engine.ts` is the provider-agnostic WireMock admin client (per-VIN ownership, rollback of a failed registration, journal reads and removal, redaction, loopback guard). A provider is a `ProviderProfile` (`simulator/<id>/profile.ts`: its default stubs, the stubs of a scenario, how to match one VIN's calls, how to read a recorded call) plus one entry in the route table `simulator/provider-routes.cjs` (business routes, token and fault-token paths, mock token, `<ENV_PREFIX>_SIM_CLIENT_ID/SECRET`) that the gateway also loads. `simulator/registry.ts` lists the profiles and `createSimulator(id)` builds an engine; `ProviderSimulator` is the TMIS engine.

To add a provider:

1. Add its entry to `simulator/provider-routes.cjs`. Its URLs are the real ones configured in the product under test, and must not collide with another provider's.
2. Add `<ENV_PREFIX>_SIM_CLIENT_ID` and `<ENV_PREFIX>_SIM_CLIENT_SECRET` to the gateway `environment` in `simulator/compose.yaml` and to `.env.example`.
3. Write `simulator/<id>/` (replies, scenario type, `profile.ts`) and register the profile in `simulator/registry.ts`. Give its default token stubs their own IDs.
4. Declare its prerequisites and relationships in `relationships/map.ts`, add a fixture beside `tmisSimulator` (`createSimulator('<id>')`), and write a contract self-check like `tests/_setup/tmis-simulator-contract.setup.ts`.
5. Run `npm run sim:down` and `npm run sim:up` once: the gateway reads the route table at start.

The gateway also publishes a fault listener on `SIM_FAULT_PORT` (default 8443), which answers 401 on every provider's `faultTokenPath` (TMIS: `/tmis-token-fault`, the TMISFAULT provider's token URL). `tmisSimulator.setTokenFault(503)` switches it for one case; restore 401 in a `finally` block (the gateway also restores it after 60 seconds). The legacy Postman TMIS mock uses the same port, so `npm run sim:up` refuses to start while it runs: stop the mock or set another `SIM_FAULT_PORT`. `npx playwright test --project=provider-simulator` checks the simulator against the TMIS contract with only the simulator running.

## Seed prerequisites

Run `npm run seed` separately from tests and follow its manual-action and proxy-restart reminders. It verifies P1–P6, creates only a missing test-owned integrator, and backs up with `mongo-backup --no-deps` before guarded TMIS-only origin updates when `FIS_LOCAL_DIR` is set. New repoints record endpoint IDs, prior origins, and target metadata—not auth fields—in ignored `.seed-state/local/`; `npm run seed:restore` uses that state to restore them safely. Repointing refuses origins other than the configured source or simulator. If state is missing, incomplete, or does not match the target, do not guess: inspect the verified backup and restore manually. A stale origin lock also requires manual inspection. Because the live API has no integrator DELETE, restore uses the user-approved targeted MongoDB cleanup described in the feature plan; governance review is required before merge.

## Local environment

Copy `.env.example` to `.env` and set credentials without committing them. `local` binds UAP config to `localhost:5002`, UAP proxy to `localhost:5176`, Transformer to `localhost:5000`, and Contracts Routing to `localhost:8080`. The suite must not start or reset `fis-local`.

## Configure environments and identities

- `TEST_ENV` selects the environment (`local` is the only one registered). Shell variables override `.env`, which overrides environment defaults.
- `UAP_CONFIG_API_URL`, `UAP_CONFIG_API_BASE_PATH`, `UAP_PROXY_RUNTIME_URL`, `TRANSFORMER_API_URL`, and `CONTRACTS_ROUTING_API_URL` affect only their named surfaces and do not enable unavailable surfaces. Local URLs must be loopback.
- Legacy `BASE_URL`, `PROXY_BASE_URL`, `TRANSFORMER_BASE_URL`, and `CONFIG_API_BASE_PATH` are refused; use the corresponding new overrides above.
- `AUTH0_TOKEN_URL` / `AUTH0_AUDIENCE` fall back to `AUTH_URL` / `AUTH_AUDIENCE`. UAP config admin and Transformer admin credentials each fall back to `AUTH_CLIENT_ID` / `AUTH_CLIENT_SECRET`. The UAP integrator and read-only reader identities have no fallback.
- Contracts Routing uses bypass in `local`. Bypass is forbidden elsewhere; `requireRealAuth()` skips auth cases on bypass. Environments that disallow data changes reject write-capable selections and typed mutations.
