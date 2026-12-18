# Implementation Plan: Cancellation Service End-to-End Test Migration

**Branch**: `002-cancellation-e2e-migration` (spec directory; current git branch `001-coolkid-test-platform`) | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-cancellation-e2e-migration/spec.md`

## Summary

Migrate the 169 Contracts Routing cancellation e2e cases (XR-5197–XR-5201), the 13 TMIS mock-contract checks, and the 3 smoke checks from the Postman collection on `fis-contracts-routing@docker-stack` to the `cr-cancellation` cross-product flow. Each case states its own TMIS replies with a shared, named reply vocabulary (A+B hybrid: per-ticket case tables plus individual bespoke cases), registered per fresh synthetic VIN in this repository's WireMock simulator, and attaches the registered replies and recorded provider calls to the report.

Research changed four parts of the design:

1. The simulator gateway needs delays up to 15 s, dropped connections, and exact number text (R4).
2. TMISFAULT's token URL (`host.docker.internal:8443/tmis-token-fault`) must actively answer 401. Our simulator therefore publishes a fault listener on 8443 instead of changing UAP configuration (R5).
3. Raised timeouts are verified by a behavioural probe (R7).
4. The platform plan/spec check must learn to read case tables (R1).

## Technical Context

**Language/Version**: TypeScript 6 (`strict: true`) on Node.js 24; WireMock 3.13.3 and a Node 24.21 gateway (existing pinned images)

**Primary Dependencies**: `@playwright/test` ^1.64 (existing). No new npm packages or images. The response contract is checked with typed `expect` assertions, not a schema library (R11).

**Storage**: N/A. Committed documents: per-suite plans, `traceability.md`, `parity/comparison.md`. Ignored: `.parity/`

**Testing**: Playwright projects `platform` (offline self-checks), `provider-simulator` (simulator setup plus live simulator contract), `cross-product` (flow suites); `npx tsc --noEmit`; Prettier

**Target Platform**: Windows/Linux developer machines against `fis-local` (Docker), local environment only

**Project Type**: Test platform (Playwright API and cross-product suites with a repository-owned provider simulator)

**Performance Goals**: Full `cr-cancellation` run ≤ 10 min (SC-008); time-budget cases stable 5/5 (SC-006)

**Constraints**:

- Simulate only TMIS.
- Never start, stop, or change `fis-local` or UAP/CR configuration.
- Per-VIN stubs, no global simulator reset.
- No fixed sleeps.
- Synthetic data only.
- Host port 8443 is shared with the legacy Postman mock, so the two cannot run together.

**Scale/Scope**: ~185 legacy requests; about 171 executable cases (169 legacy ticket requests − 2 excluded: XR-5198 AC09 fault-code and XR-5200 AC04 lender-without-address; + 4 smoke) across 6 suites. Validation rows register no scenario. Five cases use the local stack's test hooks; three are time-budget cases.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design._

| Principle / constraint                                                                   | Evaluation                                                                                                                                                                                                                                                                                                                                                                                                                                    | Status |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Live services; only external dependencies simulated, in TypeScript under `simulator/` | CR, UAP, and Transformer stay real. TMIS replies are named TypeScript builders in `simulator/tmis/`, and cases are TypeScript tables beside the specs. Gateway changes stay in `simulator/`. The fault listener is our own simulator, and `fis-local` is not touched.                                                                                                                                                                         | Pass   |
| II. Plan-first, traceable cases                                                          | Each suite has a `.plan.md`, `TC-x.y` IDs, describe sections mirroring the plan, and flow/product/purpose tags. Generated tests are made visible to the plan/spec check by extending it (contracts/case-table.md); `@auth` goes on XR-5197 AC01.                                                                                                                                                                                              | Pass   |
| III. Isolation and data hygiene                                                          | Every case and probe uses a fresh `syntheticVin()`. P7–P9 are declared in the map and only verified. `UNCONFIGURED_LENDER` is documented as matching no record. Journal reads and releases are per VIN. Delays are simulator-side, with no test sleeps. No resources are created.                                                                                                                                                             | Pass   |
| IV. Typed, reusable layers                                                               | Uses `@fixtures` and aliases. CR response and error contract types and assertions live in `products/contracts-routing/api/`. P7/P8 reads use the existing typed clients (`getLocalConfig`, `getProviders`, `getProviderEndpoints`, `getIntegrators`). Raw calls are only for the request under test.                                                                                                                                          | Pass   |
| V. Contract-level assertions                                                             | Exact status, a full response contract, and the CR error body field by field. Assertions also cover downstream hops: recorded calls, bodies, headers, and local logs.                                                                                                                                                                                                                                                                         | Pass   |
| VI. Relationships and honest reporting                                                   | P7–P9 are added to `relationships/map.ts` and the README is regenerated. Blocks go through `markBlocked`, and bypass auth through `requireRealAuth`. A new `knownGap` classification keeps expected failures out of passes. Permanent environment limits are recorded as `excluded` in traceability, not as blocked cases, so a full run can exit 0; only fixable prerequisites (P7–P9) block. A correlation ID is carried through every hop. | Pass   |
| Security and environment                                                                 | No secrets in replies or attachments; authorization is recorded as presence only. New variable `SIM_FAULT_PORT` goes into `.env.example` and `config/`. Local addresses stay on loopback. No new dependencies.                                                                                                                                                                                                                                | Pass   |
| Quality gates                                                                            | `tsc`, Prettier, `test:platform`, a green live run with counts stated, and plan/README sync. These are the done criteria for every increment (quickstart §6).                                                                                                                                                                                                                                                                                 | Pass   |

**Post-design re-check (after Phase 1)**: unchanged. All rows pass, there are no deviations, and Complexity Tracking stays empty.

## Project Structure

### Documentation (this feature)

```text
specs/002-cancellation-e2e-migration/
├── spec.md
├── approaches.md
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── case-table.md
│   ├── simulator-replies.md
│   ├── prerequisites.md
│   └── reporting-and-parity.md
├── parity/comparison.md # produced by the comparison run (increment 6)
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
simulator/
├── gateway.cjs                     # 60 s upstream timeout, X-Pwt-Fault drop, auth-presence marker, fault listener
├── compose.yaml                    # publish fault listener on ${SIM_FAULT_PORT:-8443}
├── provider-simulator.ts           # TmisReply union → mappings; RecordedCall.authorizationPresent
└── tmis/
    ├── replies.ts                  # named reply vocabulary (full ER key set, exact())
    ├── scenarios.ts                # happyPath(), ScenarioSpec merge
    └── defaults.ts                 # unchanged

products/contracts-routing/api/
├── cancellations.types.ts          # + error body, LocalLogEntry
├── cancellations.contract.ts       # NEW: response/error contract + outcome table assertions
└── index.ts

relationships/map.ts, relationships/README.md   # P7–P9, casePrerequisites
shared/preflight/prerequisites.ts               # P7–P9 checks (worker-cached)
shared/reporting/summary-reporter.ts            # knownGap classification
config/environments/local.ts, config/index.ts, config/validate.ts, config/selection.ts, .env.example
                                                # SIM_FAULT_PORT, faultBaseUrl/faultProbeUrl; provider-simulator testMatch
fixtures/flow.fixture.ts                        # hook-prefixed correlation IDs, tmis-scenario.json attachment

tests/cross-product/cr-cancellation/
├── case-table.ts                   # CancellationCase types, defineCaseTests(), runner glue
├── cancellation-case.ts            # extended runner (expectations, calls, logs, hook guard)
├── known-gaps.ts
├── legacy-requests.txt             # 169 legacy names (generated once)
├── traceability.md
├── cr-cancellation.{spec.ts,plan.md}               # smoke, re-expressed pilot
├── xr-5200-cancel.{spec.ts,cases.ts,plan.md}
├── xr-5198-search.{spec.ts,cases.ts,plan.md}
├── xr-5199-quote.{spec.ts,cases.ts,plan.md}
├── xr-5201-orchestration.{spec.ts,cases.ts,plan.md}
└── xr-5197-contract.{spec.ts,cases.ts,plan.md}

tests/_setup/tmis-simulator-contract.setup.ts      # migrated "mock contract" checks
tests/_platform/
├── tags-and-plans.spec.ts          # reads case tables
├── traceability.spec.ts            # NEW
├── simulator-gateway.spec.ts, simulator-adapter.spec.ts, simulator-scenarios.spec.ts, reporter.spec.ts, prerequisites.spec.ts
scripts/parity-compare.mjs                      # NEW
```

**Structure Decision**: All suites stay in the existing `cr-cancellation` flow folder, because the platform check derives `@flow:` from the folder. Reply vocabulary goes in `simulator/tmis/` (Constitution I). Product contract assertions go in `products/contracts-routing/api/` (IV). Prerequisite checks and reporting go in `shared/` (IV, VI). The flow-specific runner and tables stay beside the specs, following the pilot's precedent.

## Delivery Increments (FR-027)

| #   | Increment                      | Content                                                                                                                                                                                                                                                                                     | Done when                                                    |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | Foundation + XR-5200           | Reply vocabulary, gateway/simulator capabilities, `SIM_FAULT_PORT`, case-table generator + platform check extension, contract assertions, attachments, `knownGap` reporter, P8 (XR-5200 has two hook cases), traceability scaffolding + check, smoke suite re-expressed, XR-5200 suite (39) | quickstart §2, §4 for `@xr-5200` and the smoke suite         |
| 2   | XR-5198 search                 | 45 rows incl. pass handling, voided hook, unconfigured-lender rewrites                                                                                                                                                                                                                      | §4 for `@xr-5198`                                            |
| 3   | XR-5199 quote                  | 39 rows incl. P7 (T002)                                                                                                                                                                                                                                                                     | §4 for `@xr-5199`                                            |
| 4   | XR-5201 orchestration          | 18 rows, P9 probe, `@time-budget` serial block, local-log case                                                                                                                                                                                                                              | §4 incl. `@time-budget\|@timing\|@transport-fault\|@hook` ×5 |
| 5   | XR-5197 contract               | 28 rows: 16 validation (`not-reached`), 2 auth (bypass skip, also assert no provider call), payee rules                                                                                                                                                                                     | §4 for `@xr-5197`                                            |
| 6   | Simulator self-checks + parity | `tmis-simulator-contract.setup.ts`, `parity-compare.mjs`, comparison run, `comparison.md`                                                                                                                                                                                                   | quickstart §3, §5                                            |

## Risks

| Risk                                              | Mitigation                                                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Port 8443 taken by the legacy Postman mock        | `sim:up` names the conflict; the comparison procedure is sequential; P8 blocks (not fails) when the fault listener is absent |
| A different `cr-api` build without hooks          | P8 hook probe plus the in-case hook guard both report blocked                                                                |
| Rewritten expectations drift from legacy intent   | Each rewrite is noted in the row and the traceability table, and the parity run compares verdicts                            |
| Known gaps already fixed in the current UAP build | `test.fail` turns a fixed gap into a failure, which tells us to remove it                                                    |
| Time-budget flakiness on a loaded machine         | Serial block, probe-verified timeouts, and the SC-006 5× repetition gate                                                     |

## Complexity Tracking

No constitution violations; nothing to justify.
