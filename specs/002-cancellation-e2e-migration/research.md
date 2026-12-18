# Research: Cancellation Service End-to-End Test Migration

**Feature**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Date**: 2026-12-18

Evidence sources: `fis-contracts-routing` branch `docker-stack` (`6bd4c64`; `scripts/local/docker_server.py`, `scripts/local/server.py`, `src/contracts_routing/settings.py`, `compose.yaml`, `postman/`), the running `fis-local` stack (read-only checks and one search-stage probe on 2026-12-18), and this repository.

## R1. Case authoring: case tables plus individual cases (A+B hybrid)

- **Decision**: Row-shaped cases are declared in `tests/cross-product/cr-cancellation/<suite>.cases.ts` as an exported literal array of `CancellationCase` rows; the spec calls `defineCaseTests(sections, rows)` to generate one `test()` per row inside one `test.describe('<n>. <section title>')` per section. Bespoke cases (time budget, hooks, local logs, auth) are written as literal `test('TC-x.y — …')` calls in the same spec, using the same runner with an inline scenario.
- **Rationale**: FR-005/FR-006/FR-021; one row per acceptance example keeps the provider replies on the case's own line.
- **Constraint found**: `tests/_platform/tags-and-plans.spec.ts` discovers cases by parsing string-literal `test()` titles, tags, and enclosing `describe` sections. Generated tests are invisible to it.
- **Resolution**: extend that platform check to also read the sibling `<suite>.cases.ts` (TypeScript AST): each row's literal `id`, `title`, `purpose`, optional `auth`, the exported `suiteTags` literal, and the exported `sections` literal. Rows MUST therefore use literals only (no computed IDs, titles, or tags). See [contracts/case-table.md](./contracts/case-table.md).
- **Alternatives**: explicit `test()` per row referencing the row by ID (duplicates every title in two files, drift risk); generating the plan from tables (rejected: plans stay human-authored contracts per Principle II).

## R2. Reply vocabulary and where replies live

- **Decision**: Named reply builders in `simulator/tmis/replies.ts` (shapes and defaults, ported from the legacy `default.js` with every key ER reads) and `simulator/tmis/scenarios.ts` (`happyPath()` composition). Case tables reference them by name; a row states only what differs from `happyPath()`.
- **Rationale**: Constitution I requires simulator behaviour in TypeScript in this repository; FR-006 allows at most one named-default lookup.
- **Alternatives**: JSON fixtures (constitution deviation; rejected in approaches.md C).

## R3. Test data: repository data with rewritten expectations

- **Decision**: Keep `cancellationRequest(vin)` (provider `14868882622884533813`, lender `28894464156139754`, customer "PWT Sample", dealer "PWT Dealer") and the pilot reply values (agreement `PWT00001`).
- **Finding**: lender `28894464156139754` is the **TMCC-FIS** lender (legacy XR-5200 definition: "TMCC-FIS lender 28894464156139754 (seeded link on provider 14868882622884533813); any other lender is unconfigured (channel FIS, Dealer payee)"). The legacy default lender `99999999999999999` is unconfigured.
- **Consequences** (recorded per row in `rewritten`):
    - Default payee becomes **Customer** for `Payoff`, **Lender** for other reasons; contact name `TMCC-FIS` instead of `FIS`.
    - Rows that relied on the unconfigured default set `request: { lenderId: UNCONFIGURED_LENDER }`, where `UNCONFIGURED_LENDER = '99999999999999999'` is documented as matching no record (Constitution III permitted fixed value).
    - Name tie-break and match replies use variants of "PWT Sample" (for example `'  pwt SAMPLE '`).
    - The `voided-search-` hook keys on agreement `V00000002` (hard-coded in `docker_server.py`), so that one row keeps `V00000002` as the second agreement's number, with the reason stated in the row.
- **Alternatives**: adopting legacy data (rejected by the user, Clarifications Q3).

## R4. Simulator capabilities required by FR-014

Gateway (`simulator/gateway.cjs`) currently: upstream `AbortSignal.timeout(10_000)`; any upstream fetch error becomes `502 {"error":"simulator unavailable"}`.

| Need                               | Decision                                                                                       | Why                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Delays up to 15 s                  | WireMock `fixedDelayMilliseconds`; raise gateway upstream timeout to 60 s                      | 10 s cap would turn 11–15 s replies into 502                                          |
| Dropped connection                 | Mapping returns header `X-Pwt-Fault: drop`; gateway destroys the client socket without writing | WireMock `fault` makes the gateway's fetch throw, which would become a misleading 502 |
| Empty / non-JSON / `null` body     | WireMock `body` string with explicit `Content-Type`                                            | gateway already forwards bodies verbatim                                              |
| Exact number text (`25.0`, `0.50`) | Serialise the reply body to a string with an `exact()` marker substitution, send as `body`     | `jsonBody` re-serialises numbers                                                      |
| Separate replies per search pass   | Existing `$.coreSystems` matching (`''`, `'Y'`)                                                | already in `ProviderSimulator.register()`                                             |

Gateway changes are covered by `tests/_platform/simulator-gateway.spec.ts`. See [contracts/simulator-replies.md](./contracts/simulator-replies.md).

## R5. Token-failure and injected-fault hooks (FR-025)

- **Finding** (`docker_server.py`): correlation-ID prefixes `token-fault-search-`, `token-fault-quote-`, `token-fault-cancel-` send that one UAP call to provider `TMISFAULT`; `uap-reject-cancel-` sends the cancel without `vin` (UAP refuses it); `voided-search-` rewrites agreement `V00000002` to mapped status Voided in UAP's search reply. Five legacy cases use them.
- **Finding** (UAP config, read-only): `TMISFAULT` exists; the `contracts-routing` integrator allows `TMIS,TMISFAULT`; TMISFAULT endpoints point at `https://host.docker.internal:8443/tmis-{search,quote,cancel}-fault` with token URL `…:8443/tmis-token-fault` (the legacy Postman mock). TMIS endpoints are repointed to our simulator on `:9443`.
- **Finding** (probe): with nothing listening on 8443, a `token-fault-search-` request returned `retry_later / PROVIDER_TEMPORARY_ERROR` after 11 s (UAP 502), **not** `PROVIDER_TOKEN_FAILURE`. The token URL must actively refuse (legacy: 401).
- **Decision**: the simulator gateway gains a **fault listener**: the same HTTPS gateway published on host port `SIM_FAULT_PORT` (default `8443`), answering `POST /tmis-token-fault` with `401 {"errors":[{"code":"401","message":"Token Authentication Failure"}]}` and every other path `501 not scripted`. No UAP configuration is created or changed.
- **Prerequisite P8** (declared in `relationships/map.ts`): TMISFAULT provider exists with endpoints for the three routes; the Contracts Routing integrator allows `TMISFAULT`; each TMISFAULT token URL origin equals the fault listener's origin as seen from the stack (`https://host.docker.internal:${SIM_FAULT_PORT}`); the fault listener answers 401 from the runner; and a run-scoped hook probe (`token-fault-search-` + fresh VIN, expect `PROVIDER_TOKEN_FAILURE` and zero simulator search calls) passes. All hooks live in the same wrapper, so one probe proves hook support.
- **In-case guard**: if a hook case finds the diverted operation in the simulator journal for its VIN, the hook was not applied: the case calls `markBlocked('blocked by prerequisite P8: local fault hook inactive')`.
- **Alternatives**: extending the seed repoint to TMISFAULT endpoints (needs a constitution amendment: the seed exception covers endpoints exclusively assigned to TMIS); keeping the cases as known gaps (rejected, Clarifications Q7).
- **Port conflict**: the fault listener and the legacy Postman mock both want 8443; they cannot run at the same time. The comparison run (R10) is sequential.

## R6. Second-tenant (Mazda) prerequisite (FR-023)

- **Finding**: `/__local/config` lists `PROVIDER | 14439473524072747789` and `LINK | PROVIDER#14439473524072747789#LENDER#28894464156139754`.
- **Decision**: Prerequisite **P7** checks both items through the existing typed `getLocalConfig()`; T002 rows declare `requires: ['P7']` and set `providerId: MAZDA_PROVIDER`. Blocked reason: `blocked by prerequisite P7: Mazda provider 14439473524072747789 or its lender link missing`.

## R7. Raised-timeout probe (FR-026)

- **Finding**: service defaults `search 5000, quote 5000, cancel 7000, margin 2000`, range cap 20 000 (raised to 60 000 by the local wrapper); the running `cr-api` has `UAP_TIMEOUT_SEARCH_MS=20000`, `UAP_TIMEOUT_QUOTE_MS=12000`. No endpoint exposes the effective values and the service does not log them.
- **Decision**: Prerequisite **P9** is a behavioural probe, run once per worker and only by time-budget cases, with two parallel probe VINs:
    - search delayed 15 500 ms returning an Expired agreement that expired before the cancel date → raised: `not_cancelled / EXPIRED_BEFORE_CANCEL_DATE`; default: `retry_later / PROVIDER_TIMEOUT`;
    - quote delayed 11 500 ms returning a 0.50 refund → raised: `not_cancelled / REFUND_BELOW_MINIMUM`; default: `retry_later / PROVIDER_TIMEOUT`.
      These are the longest delays the time-budget cases rely on (XR-5201 AC07 second pass 15 s; AC06 quote 11 s); both probes end before any further call, so the 29 s budget never interferes. Cost ≈ 16 s once.
- **Spec refinement**: FR-026 now states these thresholds (above 15 s and 11 s) alongside the documented 20 s / 12 s configuration.
- **Alternatives**: reading container environment through Docker (couples the suite to Docker access, which no surface provides); an operator flag (rejected, Clarifications Q8).

## R8. Local logs (FR-024)

- **Finding**: `GET /__local/logs?limit=200&correlationId=<id>` returns structured rows; legacy asserts `message: 'cancellation_request'` (level, `reason_code`, `correlation_id`, `product_type`, `calculated_payee`, `outcome`) and `message: 'uap_call'` (`operation`, `http_status`, `duration_ms`, `result`). The typed `getLocalLogs()` exists; add a typed `LocalLogEntry` union in `products/contracts-routing/api/`.
- **Decision**: XR-5200 AC10 and XR-5201 AC12 run their log assertions. The legacy AC12 request asserts logs only ("Metrics are not tested here"), so the AC's metrics part is not a case; its traceability row notes this (contracts/prerequisites.md "Excluded environment limitations").

## R9. Known gaps and expected failures (FR-017, SC-007)

- **Finding**: `summary-reporter.ts` classifies a `test.fail()` case that fails as `passed`.
- **Decision**: Known-gap rows set `knownGap: '<gap id>'`; the generator applies `test.fail(true, 'known gap <id>: <text>')` plus a `known-gap` annotation. The reporter gains a `knownGap` classification (own column, listed with reasons, never counted as pass; the run is not presented as a full pass). A known-gap case that passes is reported failed by Playwright, which flags the outdated expectation.
- Known gaps carried over: `uap-header-fix` (header assertions at the provider), `uap-error-reserved` (UAP_ERROR not yet returned), `resolution-text` (XR-5201 AC04 rows). Each is re-validated against the current stack during migration and dropped if already fixed. Outcome: none reproduces (XR-5198 AC10/AC13, XR-5200 AC06/AC11, and XR-5201 AC04 pass), so the registry is empty.

## R10. Parity comparison run (SC-003)

- **Finding**: Postman CLI 1.84 is installed; it accepts `--reporters cli,junit --reporter-junit-export <file>`. Playwright has a built-in JUnit reporter.
- **Decision**: one maintainer-run procedure (see [quickstart.md](./quickstart.md) §5): `npm run sim:down` → `npm run seed:restore` (TMIS back to the legacy mock) → start the Postman mock → run the legacy collection with JUnit export → stop the mock → `npm run seed` → `npm run sim:up` → run the migrated suite with JUnit export → `node scripts/parity-compare.mjs` joins both by the traceability table and writes `specs/002-cancellation-e2e-migration/parity/comparison.md`.
- **Alternatives**: static review only, continuous dual running (rejected, Clarifications Q6).

## R11. Response and error contract assertions (FR-011)

- **Decision**: Port the legacy `RESPONSE_SCHEMA`, outcome→reason→cancel-call table (`OUTCOME_REASONS`), and problem+json title set (`TITLES`) into `products/contracts-routing/api/cancellations.contract.ts` as typed assertion functions using `expect`. Contracts Routing's error body (`title`, `status`, `errors: Record<field, string[]>`) is typed in `cancellations.types.ts` and asserted field by field (Constitution V).
- **Rationale**: no JSON-schema validator in devDependencies; Constitution says new runtime dependencies SHOULD be avoided.
- **Alternatives**: adding `ajv` (dependency justification not worth it for one schema).

## R12. Placement, isolation, and correlation IDs

- **Decision**: all suites under `tests/cross-product/cr-cancellation/` (flow tag `@flow:cr-cancellation` is derived from the folder by the platform check). Validation rows register no scenario but still read the journal for their VIN (FR-013).
- Correlation ID: the existing `correlationId` fixture (`pwt-<runId>-<hash>`); hook rows send `<hook-prefix>-pwt-<runId>-<hash>` (FR-015). The runner asserts the echoed `X-Correlation-ID`/`correlationId` and the provider's `x-upstream-trace-id`.
- Auth rows (XR-5197 AC01 ×2) carry `@auth` and call `requireRealAuth('contracts-routing.api')`; Contracts Routing is bypass in `local`, so they are skipped with "real sign-in disabled".

## R13. Remaining env-gated cases

| Legacy request                      | Decision                                                                                                                                                                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XR-5198-AC09 fault-code             | No TMIS fault-code JSON shape exists → excluded (traceability: "no provider shape defined")                                                                                                                                                               |
| XR-5200-AC04 lender-without-address | Needs a migration-written lender → excluded (traceability: "lender without address needs a migration-written lender; not configurable locally"). Not a blocked case: a permanent block would make every full run exit non-zero (Constitution VI, gate 4). |
| XR-5197-AC01 ×2                     | Auth on bypass surface → `requireRealAuth` skip                                                                                                                                                                                                           |

## R14. Performance (SC-008: ≤ 10 min)

- Budget: ~185 cases × 1–3 s across the default workers; XR-5201 time cases (~25–30 s each) in one `describe.serial` block so one worker pays the P9 probe once; validation rows ~0.3 s. Expected total well under 10 minutes; the quickstart validates it.
- Measured (T046/T049): `fis-local` serves `cr-api` from a single-threaded `HTTPServer`, so concurrent workers only queue behind slow flows; queueing pushed preflight reads past 15 s and the time-budget response past 29 s. The `local` binding declares `serialRequests: true`: the `cross-product` project runs on one worker, and requests to the surface (and each whole cross-product test) hold a machine-wide first-come-first-served slot, so concurrent runs (SC-009) and other projects alternate rather than queue inside `cr-api`. The full flow takes about 2 minutes, and the SC-006 gate gives identical verdicts on 5 repetitions. Waiting for the slot (like every other wait in the suite) uses a bounded `expect.poll`, not a timer sleep (Constitution III); only the ticket heartbeat uses a timer, to prove its owner is alive.
