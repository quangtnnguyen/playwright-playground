---
description: 'Task list for the Cancellation Service e2e migration (Postman → Playwright)'
---

# Tasks: Cancellation Service End-to-End Test Migration

**Input**: Design documents from `specs/002-cancellation-e2e-migration/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: The deliverable of this feature _is_ a test suite. No TDD tasks are generated. Offline platform self-checks are included where the constitution's quality gates require them (gate 3: `npm run test:platform`).

**Organization**: Shared infrastructure is in Phase 2. Each user story has its own phase. The delivery increments required by FR-027 cut across phases; see Implementation Strategy.

**Legacy source**: `$env:FIS_LOCAL_DIR` (the fis-contracts-routing checkout). Read with `git -C $env:FIS_LOCAL_DIR show docker-stack:<path>`.

- Collection: `postman/collections/Contracts Routing · TMIS e2e/` (each `*.request.yaml` holds a `prepare({ n, set, headers, expect })` call; the `lib` and `baseRequest` are in `.resources/definition.yaml`).
- TMIS mock: `postman/mocks/tmis/default.js`. Each case's replies are the `add('<ticket>', <ac>, <n>, …)` line for the VIN `T<ticket><ac:2><n:2>00000000`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1–US5 from spec.md

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Settings, ignore rules, and the legacy inventory every later task relies on

- [x] T001 Add `SIM_FAULT_PORT` (default `8443`, with a comment that it must not be shared with the legacy Postman mock) to `.env.example`, and expose `settings.simulator.faultBaseUrl` (`https://host.docker.internal:<port>`) and `settings.simulator.faultProbeUrl` (`https://127.0.0.1:<port>`) through `config/environments/local.ts`, `config/index.ts`, and `config/validate.ts` (contracts/simulator-replies.md "New setting")
- [x] T002 [P] Add `.parity/` to `.gitignore` and `.prettierignore`
- [x] T003 [P] Generate `tests/cross-product/cr-cancellation/legacy-requests.txt`: the 169 legacy request names (file names without `.request.yaml`) from the XR-5197…XR-5201 folders of the docker-stack collection, one per line, sorted. Record the source commit (`6bd4c64`) in a header comment line starting with `#`.
- [x] T004 [P] Create `tests/cross-product/cr-cancellation/known-gaps.ts` with the literal `KnownGapId → description` map from contracts/reporting-and-parity.md ("Known gap registry")

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Simulator capabilities, case model, runner, contract assertions, and prerequisites that every suite depends on

**⚠️ CRITICAL**: No suite work can begin until this phase is complete

### Simulator and gateway

- [x] T005 Extend `simulator/gateway.cjs` per contracts/simulator-replies.md "Gateway":
    - raise the upstream timeout to 60 s;
    - destroy the client socket on an upstream `X-Pwt-Fault: drop` response;
    - add `x-pwt-authorization-present: true|false` to forwarded provider requests, never the value;
    - never forward `X-Pwt-*` response headers;
    - add a second HTTPS listener: `POST /tmis-token-fault` → 401 body, everything else → 501, no admin or `__pwt` routes;
    - report `faultListener` and `maxDelayMs` from `GET /__pwt/capabilities`.
- [x] T006 Publish the fault listener in `simulator/compose.yaml` on `${SIM_HTTPS_BIND:-0.0.0.0}:${SIM_FAULT_PORT:-8443}`, and make `scripts/sim-compose.mjs up` fail with a message naming the port (and the legacy Postman mock) when it is already taken (depends on T001, T005)
- [x] T007 [P] Cover T005 in `tests/_platform/simulator-gateway.spec.ts` with the in-process gateway: a 15 s delayed upstream reply passes; drop closes the socket; the auth-presence marker is forwarded; `X-Pwt-*` headers are stripped; the fault listener answers 401/501 and refuses admin routes
- [x] T008 Replace the reply model in `simulator/tmis/replies.ts` with the `TmisReply` union:
    - kinds and `delayMs` bounds: data-model.md `TmisReply.kind`, `TmisReply.delayMs`;
    - the `exact()` number marker;
    - the full named vocabulary from data-model.md §4 (`agreement`, `cancellation`, `found`, `noAgreements`, `notFound`, `searchFailed`, `quote`, `refund`, `zeroRefund`, `quoteFailed`, `cancelAccepted`, `cancelRejected`, `mixedProducts`, `httpError`, `raw`, `jsonNull`, `dropped`, `slow`). Use the repository's synthetic values (research R3) and every key of the legacy `default.js` shapes.
- [x] T009 Implement `ScenarioSpec`, `happyPath()`, and the merge to `TmisScenario` in `simulator/tmis/scenarios.ts`:
    - fields per data-model.md `ScenarioSpec.search.firstPass`, `ScenarioSpec.search.secondPass` (`'same'`), `ScenarioSpec.quote` and `ScenarioSpec.cancel` (`'none'`);
    - keep `emptySearch()` for the live-route probe (depends on T008).
- [x] T010 Translate `TmisReply` to WireMock responses in `simulator/provider-simulator.ts` per contracts/simulator-replies.md "TmisReply → WireMock response":
    - serialised `body` with `exact()` markers written verbatim;
    - `body: "null"`;
    - raw text and content type;
    - `fixedDelayMilliseconds`;
    - the `X-Pwt-Fault: drop` header.
      Register search pass `'Y'` for `'same'`. Reject a reply whose `delayMs` exceeds the gateway's reported `maxDelayMs` (data-model.md `TmisReply.delayMs`) with `blocked by prerequisite P5: delay above gateway maxDelayMs`; treat a missing `maxDelayMs` as delays being unsupported (data-model.md §3). Add `RecordedCall.authorizationPresent` derived from the gateway marker (data-model.md `RecordedCall.authorizationPresent`) (depends on T008, T009).
- [x] T011 [P] Update `tests/_platform/simulator-adapter.spec.ts` and `tests/_platform/simulator-scenarios.spec.ts`:
    - each `TmisReply` kind maps to the expected mapping;
    - `exact('25.0')` survives;
    - `happyPath()` merge and `'same'`/`'none'` semantics;
    - every named reply carries the legacy ER key set.
      (depends on T010)

### Contracts Routing contract and logs

- [x] T012 [P] Extend `products/contracts-routing/api/cancellations.types.ts` with the Contracts Routing error body (`title`, `status`, `errors: Record<string, string[]>`) and `LocalLogEntry` (`cancellation_request` and `uap_call` fields per research R8), and type `getLocalLogs()` in `products/contracts-routing/api/local-admin.requests.ts` to return `LocalLogEntry[]`
- [x] T013 Create `products/contracts-routing/api/cancellations.contract.ts`, ported from the legacy `lib` (research R11), and re-export it from `products/contracts-routing/api/index.ts` (depends on T012). It provides:
    - `assertCancellationResponseContract(body)`: the required keys and types of `RESPONSE_SCHEMA`, money pattern, date pattern, `mappedStatus` enum;
    - `assertOutcomeConsistency(body)`: the `OUTCOME_REASONS` table;
    - `assertCancellationError(body, { status, title, errors })`: `TITLES`, field by field.

### Case model and runner

- [x] T014 Create `tests/cross-product/cr-cancellation/case-table.ts` (depends on T004, T009):
    - `CancellationCase` type with every field of data-model.md `CancellationCase.id`, `.title`, `.purpose`, `.ac`, `.legacy`, `.request` (with `DROP`), `.hook` (`LocalHook`), `.tmis` (`'not-reached'`), `.expect`, `.requires`, `.knownGap`, `.auth`, `.rewritten`;
    - `ExpectedOutcome` type with every field of data-model.md `ExpectedOutcome.status`, `.outcome`, `.reasonCode`, `.cancelCallStatus`, `.retryable`, `.message`, `.payee`, `.contract`, `.quote`, `.refNumber`, `.title`, `.errors`, `.calls`, `.order`, `.passes`, `.quotedAgreement`, `.quoteBody`, `.cancelBody`, `.headers`, `.logs`, `.maxMs`;
    - constants `TODAY`, `CORRELATION`, `UNCONFIGURED_LENDER = '99999999999999999'` (documented as matching no record), `MAZDA_PROVIDER = '14439473524072747789'`;
    - load-time validation from data-model.md §1: unique IDs, `hook`/`'not-reached'` exclusive.
- [x] T015 Implement `defineCaseTests(sections, rows, suiteTags)` in `tests/cross-product/cr-cancellation/case-table.ts` per contracts/case-table.md (depends on T014). It must:
    - emit numbered `describe` blocks with flow tags plus `suiteTags`, and tests titled `<id> — <title>` with `@<purpose>`, `@ac-<nn>`, and `@auth`;
    - apply `requireRealAuth('contracts-routing.api')` for `auth`;
    - for `hook`, add `'P8'` to `requires` and the tag `@hook` (data-model.md `CancellationCase.hook`);
    - for any `dropped()` reply in `tmis`, add the tag `@transport-fault`;
    - for `knownGap`, call `test.fail(true, 'known gap <id>: …')` and add a `known-gap` annotation.
- [x] T016 Extend the runner in `tests/cross-product/cr-cancellation/cancellation-case.ts` to execute one `CancellationCase` through the lifecycle in data-model.md §8 (depends on T010, T013, T015, T018, T019, T020):
    - flow preflight, live-route probe, then `requires` checks;
    - register the merged scenario, or nothing for `'not-reached'`;
    - attach `tmis-scenario.json`;
    - apply `request` changes and `DROP` to `cancellationRequest(vin)`, and send with the case's correlation ID;
    - assert the exact status with `assertStatus` (data-model.md `ExpectedOutcome.status`), the response or error contract, outcome consistency, and the echoed correlation ID;
    - assert every present body field: `outcome`, `reasonCode`, `cancelCallStatus`, `retryable`, `message`, `payee` against `calculatedPayee`, `contract`, `quote`, `refNumber`, `title`, `errors` (data-model.md `ExpectedOutcome.outcome`, `.reasonCode`, `.cancelCallStatus`, `.retryable`, `.message`, `.payee`, `.contract`, `.quote`, `.refNumber`, `.title`, `.errors`);
    - assert every present interaction field: `calls`, `order`, `passes`, `quotedAgreement`, `quoteBody`/`cancelBody` with `TODAY`, `headers` with `CORRELATION`, `logs`, `maxMs` (data-model.md `ExpectedOutcome.calls`, `.order`, `.passes`, `.quotedAgreement`, `.quoteBody`, `.cancelBody`, `.headers`, `.logs`, `.maxMs`);
    - run the in-case hook guard (contracts/prerequisites.md);
    - release the VIN.
      Keep `skipStubMode`.
- [x] T017 Extend `tests/_platform/tags-and-plans.spec.ts` to discover case-table rows per contracts/case-table.md "Platform check extension": read the sibling `<suite>.cases.ts` AST for literal `id`, `title`, `purpose`, `auth`, `suiteTags`, and `sections`; fail with `case table rows must use literals` otherwise; add fixture-text unit cases like the existing ones (depends on T015)

### Fixtures and attachments

- [x] T018 Extend `fixtures/flow.fixture.ts` (depends on T010):
    - a `hookCorrelationId(hook)` helper returning `<hook-prefix>-<correlationId>` (FR-015, data-model.md `CancellationCase.hook`);
    - `tmisScenario` accepts a pre-merged `TmisScenario` and attaches `tmis-scenario.json` (redacted) for every case, pass or fail (FR-008);
    - keep the existing `provider-calls.json` attachment.

### Prerequisites P7–P9

- [x] T019 Add P7–P9 to `relationships/map.ts`: extend `PrerequisiteId`, add `Flow.casePrerequisites`, declare `['P7','P8','P9']` for `cr-cancellation`, and give each its surfaces and description per contracts/prerequisites.md "Map changes". Regenerate `relationships/README.md` with `npm run relationships:doc`.
- [x] T020 Implement P7, P8 (a)–(e), and P9 in `shared/preflight/prerequisites.ts` per contracts/prerequisites.md "Checks" (data-model.md `CancellationCase.requires`) (depends on T001, T010, T019). Use the existing typed clients (`getLocalConfig`, `getProviders`, `getProviderEndpoints({ proxyCode: 'TMISFAULT' })`, `getIntegrators`) and the declared identities. P9 runs its two parallel delayed probes with fresh VINs and releases them. Cache results per worker and expose `requireCasePrerequisite(id)` that calls `markBlocked` with the contract's reason.
- [x] T021 Implement the P8 (f) hook probe in `shared/preflight/prerequisites.ts` (depends on T016, T020): fresh VIN, `happyPath()`, correlation `token-fault-search-pwt-<runId>-p8`; expect `retry_later / PROVIDER_TOKEN_FAILURE` and zero recorded searches.
- [x] T022 [P] Cover P7–P9 decision logic in `tests/_platform/prerequisites.spec.ts` with stubbed clients and simulator: present, missing, wrong TMISFAULT origin, fault listener not 401, hook probe diverted, timeout probes default vs raised (depends on T020)

### Reporting

- [x] T023 Add the `knownGap` classification to `shared/reporting/summary-reporter.ts` per contracts/reporting-and-parity.md "Summary reporter":
    - new column and header;
    - a per-gap list;
    - `not a full pass: <n> known gap(s)`;
    - a passing `test.fail` row is reported as failed with the "no longer reproduces" message.
- [x] T024 [P] Cover T023 in `tests/_platform/reporter.spec.ts`: an expected failure with `known-gap` counts as known gap, not pass; an unexpectedly passing known gap counts as failed; skips and known gaps print "not a full pass" (depends on T023)

### Traceability

- [x] T025 Create `tests/cross-product/cr-cancellation/traceability.md`: one `## XR-519x` section per ticket, with columns per data-model.md `TraceabilityEntry` (Status values: `migrated`, `migrated (rewritten)`, `known gap`, `skipped (bypass)`, `excluded`; an `excluded` row requires a Note). Add `tests/_platform/traceability.spec.ts`. In this phase, every name in `legacy-requests.txt` must appear at most once. The check must also confirm that every `legacy` value in every `*.cases.ts` appears with the matching case ID, and that it is complete for every ticket whose suite exists. Add an `## Out of scope (Not a Postman check)` section (data-model.md §9) from the collection's `.resources/definition.yaml`: XR-5197 AC02 (unit tests), AC03 (audit log), AC04 (Swagger publication); XR-5198 AC02 (configured tolerances), AC14; XR-5199 AC02 (configured minimum), AC11; XR-5200 AC13; XR-5201 AC09, AC10–11 (DEV latency), AC13 (caller rule), AC14. Also list XR-5197 AC13 (covered by the response contract on every 200) and XR-5200 AC03 (covered inside the AC02 rows). (depends on T003, T017)

**Checkpoint**: `npx tsc --noEmit` and `npm run test:platform` pass. Suites can now be written.

---

## Phase 3: User Story 1 — Read a case and see its provider replies in one place (Priority: P1) 🎯 MVP

**Goal**: Cases declare their TMIS replies inline via named builders. Reports show the registered replies and the recorded calls. This is proved on the smoke suite and on XR-5200 (FR-027 increment 1).

**Independent Test**: Pick ten XR-5200 or smoke cases (include a non-JSON reply and a mixed-products reply). A reviewer states each case's replies from the case row plus at most one named-default lookup, and confirms them against `tmis-scenario.json` in the HTML report (SC-004).

- [x] T026 [US1] Re-express the pilot as the smoke suite in `tests/cross-product/cr-cancellation/cr-cancellation.spec.ts`, `cr-cancellation.cases.ts`, and `cr-cancellation.plan.md`. Keep TC-1.1…TC-1.4 with the same intent, `@smoke` on TC-1.1, written with the vocabulary and `defineCaseTests`. Delete the obsolete pilot builders (`activeWithRefund`, `notActive`, `refundBelowMinimum`, `providerError`) from `simulator/tmis/scenarios.ts`.
- [x] T027 [US1] Write `tests/cross-product/cr-cancellation/xr-5200-cancel.plan.md`: numbered sections AC01…AC12, one `### TC-n.m — title` per legacy XR-5200 request. Each case gives its preconditions, provider replies, request changes, expected outcome and calls, and cleanup. Note every expectation rewritten for TMCC-FIS lender data (research R3).
- [x] T028 [US1] Write `tests/cross-product/cr-cancellation/xr-5200-cancel.cases.ts` with every row-shaped XR-5200 case (data-model.md `CancellationCase.*`; `suiteTags: ['@xr-5200']`). Replies come from the legacy `add('5200', …)` lines; expectations come from each request's `prepare()`. Rewrite payee, contact name, and lender expectations for lender `28894464156139754`, or set `request.lenderId: UNCONFIGURED_LENDER` with a `rewritten` note. Rows:
    - AC08 n13 (9 s cancel delay) is bespoke (T029);
    - AC04 lender-without-address is not a row; record it as `excluded` in traceability (contracts/prerequisites.md "Excluded environment limitations");
    - the token-fault-cancel and uap-reject-cancel rows set `hook` (the generator adds P8);
    - the UAP_ERROR row sets `knownGap: 'uap-error-reserved'`;
    - the contact-name header row sets `knownGap: 'uap-header-fix'`, but only if it still fails on the current stack.
      (depends on T027)
- [x] T029 [US1] Write `tests/cross-product/cr-cancellation/xr-5200-cancel.spec.ts`: `defineCaseTests` for the table, plus literal bespoke cases, each in a separate `test.describe('<n>. <title> — bespoke')` that reuses its AC's section number (contracts/case-table.md rule 5). These are AC08 n13 (cancel answers after the 7 s cancel timeout → `CANCEL_RESULT_UNKNOWN`, tagged `@timing`) and AC10 unknown-logs-the-error-entry (asserts the `cancellation_request` log entry via `ExpectedOutcome.logs`, FR-024). (depends on T028)
- [x] T030 [US1] Fill the XR-5200 section of `tests/cross-product/cr-cancellation/traceability.md` (39 rows) (depends on T028, T029)
- [x] T031 [US1] Run quickstart §4 for `@xr-5200` and the smoke suite against `fis-local`. Fix row data until there are no unexpected failures. Re-check each known gap: drop any that no longer reproduces from `known-gaps.ts` and the rows. Record pass, fail, skip, blocked, and known-gap counts in the change description. (depends on T030)
- [ ] T032 [US1] Run the SC-004 reviewer check: a reviewer new to the suite picks 10 random XR-5200 or smoke cases (including one non-JSON reply and one mixed-products reply) and, for each, states the complete provider replies from `tests/cross-product/cr-cancellation/xr-5200-cancel.cases.ts` (or `cr-cancellation.cases.ts`) plus at most one lookup in `simulator/tmis/replies.ts`, then confirms against `tmis-scenario.json` in the HTML report. Record each case's stated replies, correctness, and time (target < 2 min per case) in the increment-1 change description. (depends on T031)

**Checkpoint**: Increment 1 mergeable. The XR-5200 and smoke cases are readable, and the report shows the replies and calls.

---

## Phase 4: User Story 2 — Behavioural parity with the legacy suite (Priority: P1)

**Goal**: Every remaining ticket is migrated with traceability, and parity is demonstrated by one recorded comparison run. Ticket order follows FR-027: XR-5198 → XR-5199 → XR-5201 (non-time cases) → XR-5197.

**Independent Test**: The traceability check passes for all 169 legacy requests (SC-001), and `parity/comparison.md` shows agree/explained rows only (SC-003).

### XR-5198 search (increment 2)

- [x] T033 [P] [US2] Write `tests/cross-product/cr-cancellation/xr-5198-search.plan.md` (AC01…AC13; note pass handling and name tie-breaks rewritten to "PWT Sample" variants)
- [x] T034 [US2] Write `tests/cross-product/cr-cancellation/xr-5198-search.cases.ts` (`suiteTags: ['@xr-5198']`) for all 45 XR-5198 requests, with replies from the `add('5198', …)` lines (depends on T033). Rows:
    - per-pass replies use `ScenarioSpec.search.secondPass` (data-model.md), and `both(...)` maps to `'same'`;
    - AC09 transport error uses `dropped()`;
    - AC03 voided-comes-last sets `hook: 'voided-search'`, and keeps agreement `V00000002` for the second agreement (`rewritten` note: hook keys on it);
    - AC10 token failure sets `hook: 'token-fault-search'`;
    - AC10 UAP-made error sets `knownGap: 'uap-error-reserved'`;
    - AC13 header assertions set `knownGap: 'uap-header-fix'` if still failing;
    - AC09 fault-code is not a row (excluded, research R13).
- [x] T035 [US2] Write `tests/cross-product/cr-cancellation/xr-5198-search.spec.ts` (`defineCaseTests` only), fill the XR-5198 traceability section (including the excluded fault-code row), and run quickstart §4 for `@xr-5198`, recording counts (depends on T034)

### XR-5199 quote (increment 3)

- [x] T036 [P] [US2] Write `tests/cross-product/cr-cancellation/xr-5199-quote.plan.md` (AC01…AC10; T002 rows state prerequisite P7)
- [x] T037 [US2] Write `tests/cross-product/cr-cancellation/xr-5199-quote.cases.ts` (`suiteTags: ['@xr-5199']`) for all 39 XR-5199 requests, with replies from the `add('5199', …)` lines; amounts use `refund(exact('0.50'))` and similar (depends on T036). Rows:
    - T002 rows set `request.providerId: MAZDA_PROVIDER` and `requires: ['P7']`;
    - the token-failure row sets `hook: 'token-fault-quote'`;
    - quote closed uses `dropped()`;
    - AC08 non-JSON uses `raw('<html>not json</html>')` with `knownGap: 'uap-error-reserved'` when UAP_ERROR is expected.
- [x] T038 [US2] Write `tests/cross-product/cr-cancellation/xr-5199-quote.spec.ts`, fill the XR-5199 traceability section, and run quickstart §4 for `@xr-5199`, recording counts (depends on T037)

### XR-5201 orchestration, non-time cases (increment 4, with Phase 5)

- [x] T039 [P] [US2] Write `tests/cross-product/cr-cancellation/xr-5201-orchestration.plan.md`: AC01–AC05 and AC12 sections, plus section `## 6. Time budget` holding the AC06–AC08 cases as `TC-6.1`–`TC-6.3` (written in T045; contracts/case-table.md rule 5). AC04 rows note known gap `resolution-text`. The AC12 case notes that metrics are not migrated (contracts/prerequisites.md "Excluded environment limitations").
- [x] T040 [US2] Write `tests/cross-product/cr-cancellation/xr-5201-orchestration.cases.ts` (`suiteTags: ['@xr-5201']`) for AC01–AC05 (order, stops, objects by outcome, resolutionDescription, correlation). Use `ExpectedOutcome.order` and `ExpectedOutcome.headers` with `CORRELATION` (data-model.md). Mark AC04 rows that still fail with `knownGap: 'resolution-text'`. (depends on T039)
- [x] T041 [US2] Write `tests/cross-product/cr-cancellation/xr-5201-orchestration.spec.ts` with `defineCaseTests` and the literal bespoke case AC12 response-is-logged, in a separate `describe` reusing section 12's number: `cancellation_request` and one `uap_call` per operation with duration and result (FR-024). No metrics case; note "metrics part not migrated" on the AC12 traceability row. (depends on T040)

### XR-5197 request contract (increment 5)

- [x] T042 [P] [US2] Write `tests/cross-product/cr-cancellation/xr-5197-contract.plan.md` (AC01, AC05–AC12; AC01 cases marked skipped on bypass surfaces per Constitution II)
- [x] T043 [US2] Write `tests/cross-product/cr-cancellation/xr-5197-contract.cases.ts` and `xr-5197-contract.spec.ts` (`suiteTags: ['@xr-5197']`) for all 28 XR-5197 requests (depends on T042):
    - the 16 validation rows use `tmis: 'not-reached'` and `ExpectedOutcome.title`/`.errors` with the published messages (data-model.md `CancellationCase.tmis`, `ExpectedOutcome.errors`);
    - the 2 AC01 missing-token and token-without-scope rows use `auth` (data-model.md `CancellationCase.auth`) and also `tmis: 'not-reached'`, so they assert no provider call when real auth is available;
    - on an environment with real sign-in, the token-without-scope row gets its scopeless identity through `requireIdentity(<id>, { authCase: true })`, so a missing identity is reported blocked (Constitution, "Missing identities"); state this in `xr-5197-contract.plan.md`. Locally both auth rows are skipped by `requireRealAuth`;
    - the unconfigured-lender row uses its own unconfigured ID `20000000000000011`, and the unknown-provider row uses `20000000000000009`, both documented as matching no record;
    - the remaining rows use `happyPath()` variants.
      Fill the XR-5197 traceability section and run quickstart §4 for `@xr-5197`.

### Parity tooling

- [x] T044 [US2] Create `scripts/parity-compare.mjs` per contracts/reporting-and-parity.md "Parity comparison". It reads `.parity/legacy.xml`, `.parity/migrated.xml`, and `tests/cross-product/cr-cancellation/traceability.md`; maps verdicts (data-model.md `ComparisonRecord` verdict columns); and writes `specs/002-cancellation-e2e-migration/parity/comparison.md` with build identifiers. It exits 1 on a `differ` without a legacy-defect note. Add a platform test for its pure join/verdict functions in `tests/_platform/parity-compare.spec.ts`.

**Checkpoint**: All five ticket suites run, and the traceability check reports 169/169.

---

## Phase 5: User Story 3 — Timing and transport-fault behaviours (Priority: P2)

**Goal**: The time-budget cases and the fault and hook cases are reliable (SC-006), and their prerequisites block honestly.

**Independent Test**: `npx playwright test --project=cross-product --grep "@time-budget|@timing|@transport-fault|@hook" --repeat-each=5` gives the same verdicts on all runs. With `SIM_FAULT_PORT=18443`, the five hook cases report `blocked by prerequisite P8`.

- [x] T045 [US3] Add the XR-5201 time-budget cases to `tests/cross-product/cr-cancellation/xr-5201-orchestration.spec.ts` as literal tests in one `test.describe.serial('6. Time budget')` tagged `@time-budget`, each `requires: ['P9']` (contracts/case-table.md rule 5) (depends on T041, T020):
    - TC-6.1 (`@ac-06`): search `slow(10000, …)` + quote `slow(11000, …)` → `TIMEOUT`, `maxMs: 29000`;
    - TC-6.2 (`@ac-07`): pass 1 `slow(5000, noAgreements())`, pass 2 `slow(15000, found(…))` → `TIMEOUT`, passes `['', 'Y']`;
    - TC-6.3 (`@ac-08`): cancel `slow(9000, cancelAccepted())` → `CANCEL_RESULT_UNKNOWN`, `cancelCallStatus: 'unknown'`.
      Delays follow data-model.md `TmisReply.delayMs`. Fill the XR-5201 traceability section.
- [x] T046 [US3] Against `fis-local`, run `npx playwright test --project=cross-product --grep "@time-budget|@timing|@transport-fault|@hook" --repeat-each=5` and confirm identical verdicts on all five repetitions (SC-006); fix flakiness at the root cause (no retries or timeouts raised) (depends on T045)
- [x] T047 [US3] Verify P8 and P9 blocking end to end for the hook rows and `tests/cross-product/cr-cancellation/xr-5201-orchestration.spec.ts` (depends on T045):
    - run with `$env:SIM_FAULT_PORT='18443'`: the 5 hook cases are blocked by P8 and the rest are unchanged;
    - document how to reproduce the P9 block (stack started with default timeouts) in `tests/cross-product/cr-cancellation/xr-5201-orchestration.plan.md` preconditions.

**Checkpoint**: Increment 4 mergeable (T039–T041 + T045–T047).

---

## Phase 6: User Story 4 — Honest reporting of non-runnable and known-gap cases (Priority: P2)

**Goal**: The run summary lists every blocked, skipped, and known-gap case with its reason. Nothing among them counts as a pass (SC-007). Excluded legacy checks are listed with their reason in the traceability table.

**Independent Test**: A full flow run prints the `known gap` column and the reasons. Its skip and known-gap lists match the traceability statuses one to one, and blocked is 0 with P7–P9 present.

- [x] T048 [US4] Add platform checks in `tests/_platform/traceability.spec.ts` (depends on T025):
    - every case-table row with `knownGap` or `auth` has the matching traceability status (`known gap`, `skipped (bypass)`), and every `knownGap` ID exists in `known-gaps.ts` (data-model.md `CancellationCase.knownGap`, `CancellationCase.auth`, `TraceabilityEntry.Status`);
    - every `excluded` traceability row has a non-empty Note;
    - every row of the `Out of scope (Not a Postman check)` section has a ticket, an AC, and a non-empty reason;
    - SC-002: executable cases ÷ (legacy ticket requests − `excluded` rows) ≥ 95%, printing the ratio.
- [x] T049 [US4] Run the full flow (`--grep "@flow:cr-cancellation"`) and compare the summary's blocked, skipped, and known-gap lists with `traceability.md`. Fix mismatches in the rows or the reporter, and confirm "not a full pass" is printed. (depends on T031, T035, T038, T043, T045)

---

## Phase 7: User Story 5 — Verify the simulated provider against the provider's contract (Priority: P3)

**Goal**: The 13 legacy mock-contract checks run against the simulator alone (FR-004).

**Independent Test**: `npx playwright test --project=provider-simulator` passes with only the simulator running.

- [x] T050 [US5] Create `tests/_setup/tmis-simulator-contract.setup.ts` per contracts/simulator-replies.md "Self-checks" (the live part): unscripted VIN → 501 `not scripted`; wrong client credentials → no token; each reply kind (search found, VPP0016, empty, cancelled agreement, quote error, cancel accepted, cancel rejected, mixed products) round-trips through the gateway with the ER key set; drop closes the connection; the fault listener answers 401. Each check registers and releases its own fresh VIN.
- [x] T051 [US5] Add `**/_setup/tmis-simulator-contract.setup.ts` to the `provider-simulator` project's `testMatch` in `config/selection.ts`, and update `tests/_platform/project-generation.spec.ts` accordingly (depends on T050)
- [x] T052 [US5] Record the 13 mock-contract and 3 smoke legacy requests in a `## Simulator and smoke checks` section of `tests/cross-product/cr-cancellation/traceability.md`. Map each to its check in `tmis-simulator-contract.setup.ts` or to the existing `tests/_setup/` preflight (FR-004). (depends on T050)

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, full validation, and the parity run (FR-027 increment 6)

- [x] T053 [P] Update `AGENTS.md`:
    - the case-table convention and `defineCaseTests`;
    - the reply vocabulary location;
    - `SIM_FAULT_PORT` and the 8443 conflict with the legacy Postman mock;
    - the local stack hooks and P7–P9;
    - the `known gap` summary column;
    - the parity procedure pointer.
      Keep it consistent with the constitution.
- [x] T054 [P] Update `fixtures/README.md` and `simulator/` documentation comments in `simulator/gateway.cjs` header for the fault listener and `X-Pwt-Fault` marker
- [x] T055 Run the full `specs/002-cancellation-e2e-migration/quickstart.md` §2–§4: `npx tsc --noEmit`, `npm run test:platform`, `--project=provider-simulator`, and the full flow. Confirm wall-clock ≤ 10 min (SC-008), and run two concurrent full flow runs with 0 cross-run failures (SC-009). (depends on T049, T051)
- [x] T056 Perform the parity comparison run per quickstart §5 and commit `specs/002-cancellation-e2e-migration/parity/comparison.md`. Add a legacy-defect note to the traceability row of every `differ`. (depends on T044, T055)
- [x] T057 Run `npx prettier --check` on every changed file, and re-run `npm run relationships:doc` to confirm `relationships/README.md` is in sync (Constitution quality gates 2 and 5)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: depends on Setup and blocks every story. Internal order:
    - T005 → T006/T007;
    - T008 → T009 → T010 → T011;
    - T012 → T013;
    - T014 → T015 → T017;
    - T010 → T018;
    - T019 → T020 → T021 (T021 also needs T016);
    - T016 needs T010, T013, T015, T018, T019, T020;
    - T023 → T024;
    - T025 needs T003, T017.
- **US1 (Phase 3)**: after Foundational.
- **US2 (Phase 4)**: after Foundational. Ticket sub-phases are independent of each other and of US1 at code level. FR-027 merges them in order 5200 → 5198 → 5199 → 5201 → 5197.
- **US3 (Phase 5)**: T045 needs T041 (XR-5201 spec file) and T020 (P9).
- **US4 (Phase 6)**: T048 after T025; T049 after all suites exist.
- **US5 (Phase 7)**: after Foundational (T005, T010) only. It can run in parallel with every other story.
- **Polish (Phase 8)**: after all stories. T056 needs T044 and T055.

### User Story Dependencies

- **US1 (P1)**: Foundational only.
- **US2 (P1)**: Foundational only. Reuses no US1 files except the shared `traceability.md` (separate sections).
- **US3 (P2)**: needs US2's XR-5201 spec (T041).
- **US4 (P2)**: validation spans all suites, and its check (T048) can land early.
- **US5 (P3)**: Foundational only.

### Within Each Ticket

Plan → case table → spec → traceability section → live run.

---

## Parallel Opportunities

- Phase 1: T002, T003, T004 in parallel after T001.
- Phase 2:
    - T005 (gateway) ∥ T008 (replies) ∥ T012 (CR types) ∥ T014 (case types) ∥ T019 (map) ∥ T023 (reporter);
    - T007, T011, T022, T024 are platform checks in separate files.
- Phase 4: the four ticket plans (T033, T036, T039, T042) can be written in parallel. Each ticket's case table and spec are independent files.
- US5 (T050–T052) runs alongside US1–US4.

## Parallel Example: User Story 2

```text
Task: "Write xr-5198-search.plan.md"          (T033)
Task: "Write xr-5199-quote.plan.md"           (T036)
Task: "Write xr-5201-orchestration.plan.md"   (T039)
Task: "Write xr-5197-contract.plan.md"        (T042)
# then, per ticket: cases.ts → spec.ts → traceability → run
```

## Parallel Example: Foundational

```text
Task: "Extend simulator/gateway.cjs"                           (T005)
Task: "Replace the reply model in simulator/tmis/replies.ts"   (T008)
Task: "Extend cancellations.types.ts"                          (T012)
Task: "Create case-table.ts types"                             (T014)
Task: "Add P7–P9 to relationships/map.ts"                      (T019)
Task: "Add knownGap to summary-reporter.ts"                    (T023)
```

---

## Implementation Strategy

### MVP (Increment 1 = User Story 1)

Phases 1–2, then Phase 3 (T001–T032). Stop and validate with quickstart §2 and §4 for `@xr-5200` and the smoke suite, plus the SC-004 reviewer check (T032). Merge.

### Incremental Delivery (FR-027)

| Increment              | Tasks                | Validate                                                           |
| ---------------------- | -------------------- | ------------------------------------------------------------------ |
| 1 Foundation + XR-5200 | T001–T032            | quickstart §2, §4 (`@xr-5200`, smoke); SC-004 reviewer check       |
| 2 XR-5198              | T033–T035            | §4 `@xr-5198`                                                      |
| 3 XR-5199              | T036–T038            | §4 `@xr-5199`                                                      |
| 4 XR-5201              | T039–T041, T045–T047 | §4 `@xr-5201`, `@time-budget\|@timing\|@transport-fault\|@hook` ×5 |
| 5 XR-5197              | T042–T043, T048      | §4 `@xr-5197`, traceability 169/169, SC-002 ≥ 95%                  |
| 6 Self-checks + parity | T044, T049–T057      | quickstart §3, §5; full run ≤ 10 min                               |

Each increment must leave every merged case passing, skipped on a bypass surface, or expected-failing with its reason (blocked only when a P7–P9 prerequisite is genuinely missing), and must update its ticket's traceability section (FR-027).

---

## Notes

- Rows use literals only (T017 enforces this). Replies are written with named builders; never reference another row's replies.
- Never reset the simulator. Never change UAP/CR configuration. Stop the legacy Postman mock before `npm run sim:up`.
- A known gap that no longer reproduces fails the run with "no longer reproduces": remove the `knownGap` and update traceability.
- Commit per task or logical group with Conventional Commit messages.

---

## Phase 9: Convergence

**Purpose**: Remaining work found by `/speckit-converge` against the spec, plan, tasks, and constitution.

- [x] T058 CRITICAL: Replace the `setTimeout` retry loops in `tests/cross-product/cr-cancellation/cancellation-case.ts` (`waitForCalls`, `assertLogs`) and in the `beforeAll` simulator health wait of `tests/_setup/tmis-simulator-contract.setup.ts` with bounded `expect.poll`/`toPass`, keeping the same deadlines and the evidence attachments, per Constitution III and plan: no fixed sleeps (contradicts)
- [x] T059 In the runner's response assertions, assert that `X-Correlation-ID` equals the sent correlation ID on every response status that echoes it (CR echoes it on 400 and 404; verified live), not only on 200, and update the XR-5197 plan assertions if affected, per FR-015 (partial)
- [x] T060 Review the `setTimeout`/`setInterval` polling in `shared/http/serial-slot.ts` against Constitution III: replace it with a non-timer wait, or record in `research.md` R14 and `AGENTS.md` why a cross-process queue used by preflight outside the test runner is infrastructure rather than a test sleep, per Constitution III and SC-009 (unrequested)
