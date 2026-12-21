# Feature Specification: Cancellation Service End-to-End Test Migration

**Feature Branch**: `002-cancellation-e2e-migration` (spec directory; no git branch was created by a hook)

**Created**: 2026-12-18

**Status**: Implemented. All tasks in [tasks.md](./tasks.md) are done except T032, the SC-004 reviewer check, which stays open as a pending follow-up: a reviewer new to the suite must read 10 random cases and record the result in the increment-1 change description.

**Input**: User description: "We have a baseline Playwright codebase for cross-service testing. I want to migrate the end-to-end tests for the Cancellation Service from Postman to Playwright. The Postman collection is located in the docker-stack branch of the contracts-routing repo. One drawback of the Postman collection is that I can read the mocked responses easily, and we should address this in the migration. Please provide at least three approaches for migrating the old Postman tests to Playwright, including details on the requests, responses, where the mocks will reside, and how we will set up the mocks."

**Companion document**: [approaches.md](./approaches.md) compares four migration approaches in technical detail (requests, provider replies, where the simulated replies live, and how they are registered), as the user requested. This specification states _what_ the migration must achieve; the chosen approach is recorded in FR-021 and detailed by the plan.

## Background

The legacy suite ("Contracts Routing · TMIS e2e", docker-stack branch) exercises the cancellation request of Contracts Routing end to end: Contracts Routing calls the UAP standard proxy, which transforms and forwards search, quote, and cancel calls to the external provider TMIS. TMIS is simulated. The suite holds 185 requests:

| Group         | Requests | What it covers                                                                       |
| ------------- | -------- | ------------------------------------------------------------------------------------ |
| XR-5197       | 28       | The request contract: validation, authentication, accepted values, payee rules       |
| XR-5198       | 45       | Agreement search: matching, status precedence, name tie-break, second pass, failures |
| XR-5199       | 39       | Quote: rules before and after the quote, amounts, failures by tenant, no retry       |
| XR-5200       | 39       | Cancel: payee selection and details, body sent to the provider, reading the answer   |
| XR-5201       | 18       | Orchestration: call order, stop rules, resolution text, correlation, time budget     |
| mock contract | 13       | Self-checks that the simulated provider answers in the provider's shape              |
| smoke         | 3        | Stack availability checks                                                            |

Of these, 18 are pure validation cases that must never reach the provider, 4 are gated on environment capabilities, 2 need local log access, and 2 need an injected fault in the proxy. Three known product gaps are documented as expected failures.

**The readability problem**: in the legacy suite each test states only a case number and its expectations. Its simulated provider replies live in a separate 30 KB script, selected by a VIN that encodes ticket, criterion, and case number. To understand a single test, a reader must decode the VIN and search the script; replies are built from nested helpers, so the actual reply body is never written out. The migration must remove this indirection.

## Clarifications

### Session 2026-12-18

- Q: The description says the drawback is that "I can read the mocked responses easily". → A: Interpreted as "I _cannot_ read the mocked responses easily", because it is listed as a drawback and the legacy structure confirms it (see Assumptions).
- Q: Which migration approach should the plan adopt? → A: The A+B hybrid: per-ticket case tables for row-shaped cases, individual cases for bespoke ones (FR-021).
- Q: Should the migrated suite use the legacy collection's synthetic test data or the pilot's? → A: Keep the repository's existing (pilot) synthetic data as the default and rewrite each legacy expectation to match it (FR-022).
- Q: How should the second-tenant (T002) cases that need the Mazda provider be handled? → A: The Mazda provider is a declared prerequisite checked before those cases; when it is missing they are reported as blocked (FR-023).
- Q: Should the two legacy local-log cases be migrated as runnable tests? → A: Yes: their log assertions run against Contracts Routing's local logs, filtered by correlation ID; only the metrics assertion stays env-gated and is reported as blocked (FR-024). _(Revised after `/speckit-analyze`: a permanently blocked case would make every full run exit non-zero, contrary to Constitution VI and quality gate 4, so the metrics part is not a case; the legacy request never asserted it, and its traceability row notes this.)_
- Q: How should parity with the Postman suite be demonstrated? → A: One recorded comparison run on the same stack build: the Postman suite against its own mock, then the migrated suite against this repository's simulator; the per-case verdict comparison is committed beside the traceability table (SC-003).
- Q: Should the 18 request-validation cases (16 validation + 2 authentication) run in the cross-product flow or as Contracts Routing–only API tests? → A: In the cross-product flow, with the full stack and simulator, so "provider received no call" is asserted (FR-013).
- Q: Should migrated cases use the local stack's test hooks (correlation-ID prefixes routing to the always-failing TMISFAULT provider or breaking a request before UAP) for token-failure and injected-fault cases? → A: Yes; the TMISFAULT provider and hook support are verified as prerequisites, and those cases are reported as blocked when unavailable (FR-025).
- Q: How should the time-budget cases confirm the stack runs with the raised provider timeouts? → A: Probe the running stack's effective timeouts before those cases and report them as blocked when the timeouts are not raised (FR-026).
- Q: Should the migration be delivered incrementally or as one change? → A: Incrementally: first the shared foundation with XR-5200, then XR-5198, XR-5199, XR-5201, and XR-5197, one independently mergeable increment each; simulator self-checks and the comparison run come last (FR-027).
- Q: What is the maximum acceptable wall-clock time for one full local run of the migrated suite? → A: 10 minutes (SC-008).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Read a case and see its simulated provider replies in one place (Priority: P1)

A test author or reviewer opens any migrated cancellation case and, without leaving that case or decoding identifiers, sees the request sent to Contracts Routing, every reply the simulated provider gives for that case (search per pass, quote, cancel, including status, body, delay, or dropped connection), and the expected outcome.

**Why this priority**: This is the drawback the user explicitly asked the migration to fix. Without it, the migration only moves the problem to a new tool.

**Independent Test**: Pick ten migrated cases at random, including a two-pass search, a delayed reply, and a non-JSON reply. A reviewer unfamiliar with the suite states each case's provider replies correctly using only the case's own definition and the run report.

**Acceptance Scenarios**:

1. **Given** a migrated case that differs from the default happy path only in its quote reply, **When** a reviewer reads the case, **Then** the differing quote reply is visible in the case itself and every reply it does not override is identified by a descriptive name that resolves in one navigation step.
2. **Given** a migrated case that uses two search passes, **When** a reviewer reads it, **Then** the reply for each pass is labelled by pass.
3. **Given** a completed run, **When** a reviewer opens any case's result, failed or passed, **Then** the report shows the exact provider replies that were registered and the calls the provider actually received for that case.
4. **Given** a reviewer reads a case, **When** they look for the identifier that selects the provider replies, **Then** no encoded or hand-computed identifier is needed; each run assigns a fresh synthetic VIN.

---

### User Story 2 - Run the migrated suite with behavioral parity to the legacy suite (Priority: P1)

A test engineer runs the migrated cancellation suite against the local stack with the repository's provider simulator and gets the same verdict for every runnable legacy case as the legacy suite gives, so the legacy suite can be retired.

**Why this priority**: The migration has no value unless it preserves coverage. Parity is the gate for retiring the Postman collection.

**Independent Test**: In one recorded comparison run on a single stack build, run the Postman suite against its own mock, then the migrated suite against this repository's simulator. Every legacy request maps to exactly one migrated case or a documented exclusion, and each mapped pair agrees on pass or fail.

**Acceptance Scenarios**:

1. **Given** the 169 ticket cases (XR-5197 to XR-5201), **When** the migration is complete, **Then** a traceability table maps each legacy request name to one migrated case identifier or records why it is excluded.
2. **Given** a legacy case asserting the outcome, reason code, cancel-call status, and retryable flag, **When** its migrated case runs, **Then** it asserts the same values plus the response contract checks the legacy suite applied to every response.
3. **Given** one of the 16 validation cases, or one of the 2 authentication cases, none of which reach the provider, **When** it runs, **Then** it asserts the documented error and that the provider received no call for its VIN.
4. **Given** a legacy case asserting what reached the provider (call order, counts, search passes, forwarded headers, quote or cancel body), **When** its migrated case runs, **Then** it asserts the same facts against the calls the simulator recorded for its VIN.
5. **Given** the comparison run, **When** results are compared, **Then** every mapped pair has the same verdict, or the difference is explained by a recorded legacy defect, and the per-case comparison is committed beside the traceability table.

---

### User Story 3 - Cover provider behaviors that need timing and transport faults (Priority: P2)

A test engineer runs the cases that depend on slow provider replies (up to 15 seconds), dropped connections, empty bodies, non-JSON bodies, and provider authentication failures, and gets reliable results.

**Why this priority**: These cases verify the time budget and the error mapping, which are the hardest behaviors to check manually. They are a minority of cases but carry high risk.

**Independent Test**: Run only the time-budget and transport-fault cases repeatedly; they give the same verdict on each of five consecutive runs.

**Acceptance Scenarios**:

1. **Given** a case whose search answers after 10 seconds and quote after 11 seconds, **When** it runs, **Then** the simulated provider delays exactly as declared and the case asserts the time-budget outcome.
2. **Given** a case whose provider drops the connection, **When** it runs, **Then** the case asserts the documented transport-error outcome.
3. **Given** a provider token-failure case, **When** it runs, **Then** it is produced per case through the local stack's test hook and asserts the token-failure outcome; **When** the hook or its failing provider is unavailable, **Then** the case is reported as blocked, never silently passed.

---

### User Story 4 - Report non-runnable and known-gap cases honestly (Priority: P2)

A release reviewer reads the run summary and sees which migrated cases were blocked by a missing prerequisite, skipped by design, or expected to fail because of a known product gap, each with its reason. Legacy checks this environment can never support are listed as excluded, with their reason, in the traceability table.

**Why this priority**: The legacy suite tracks env-gated cases and known gaps only in prose. Honest reporting is required by the repository's governance.

**Independent Test**: Run the suite with the default local capabilities and confirm that each skipped and known-gap case appears in the summary under its category with its reason, and that each excluded check appears in the traceability table with its reason.

**Acceptance Scenarios**:

1. **Given** a case whose prerequisite (P7–P9) is unavailable, **When** the suite runs, **Then** the case is reported as blocked with its reason, and is not counted as a pass.
2. **Given** a known-gap case, **When** the product still has the gap, **Then** the case is reported as an expected failure naming the gap; **When** the gap is fixed, **Then** the run flags that the expectation is outdated.
3. **Given** legacy checks marked "Not a Postman check", **When** the traceability table is produced, **Then** each is listed as out of scope with its reason.

---

### User Story 5 - Verify the simulated provider against the provider's contract (Priority: P3)

A maintainer checks the simulated provider's reply shapes independently of the product, so a wrong simulated reply is caught before it causes a misleading product failure.

**Why this priority**: The 13 legacy "mock contract" checks protect the simulator itself. They matter, but only after the product cases exist.

**Independent Test**: Run the simulator self-checks without any CoolKid service running; they pass or fail on the simulator alone.

**Acceptance Scenarios**:

1. **Given** each kind of provider reply used by the suite, **When** the self-checks run, **Then** each reply carries every key the provider's documented reply carries.
2. **Given** a VIN with no registered reply, **When** the provider is called, **Then** it answers "not scripted" and never a provider-like reply.
3. **Given** a token request with wrong client credentials, **When** it reaches the simulated provider, **Then** no token is issued.

### Edge Cases

- A case's VIN collides with another concurrent run's VIN: each case uses a fresh synthetic VIN, so replies and recorded calls never mix.
- The simulator is down or its defaults are missing: affected cases are reported as blocked, not failed.
- Contracts Routing runs in stub mode instead of flow mode: flow cases are skipped with that reason.
- A case's reply registration fails partway: every reply already registered for that VIN is removed before the failure is reported.
- A case fails before cleanup: its replies and recorded calls are still removed for its VIN only; no global reset occurs.
- A provider reply must preserve exact number text (for example `25.0` rather than `25`): the migrated reply preserves the exact text.
- A delayed reply exceeds a timeout in the simulator path itself: the delay must reach the proxy as declared, or the case must be reported as blocked rather than give a false result.
- A cancel reason or tenant-specific case depends on seeded provider configuration (for example the second tenant's Mazda provider): missing configuration is reported as a blocked prerequisite.
- The legacy suite and the migrated suite share the same local stack: the migrated suite never changes the legacy simulator or its state.

## Requirements _(mandatory)_

### Functional Requirements

**Coverage and traceability**

- **FR-001**: The migration MUST cover every legacy request in XR-5197 to XR-5201 with exactly one migrated case, or record its exclusion and reason in a traceability table kept beside the suite's test plan.
- **FR-002**: Each migrated case MUST carry a stable case identifier and tags identifying its legacy ticket and acceptance criterion, so a run can be narrowed to one ticket or one criterion.
- **FR-003**: Each migrated suite MUST have a test plan that states, per case, the preconditions, the provider replies, the request changes, the expected outcome, and cleanup, before or with the case itself.
- **FR-004**: The legacy smoke checks MUST be covered by the repository's existing preflight checks or by migrated smoke cases; the legacy mock-contract checks MUST become simulator self-checks that run without CoolKid services.

**Readable simulated replies (the user's stated drawback)**

- **FR-005**: Each migrated case MUST declare, in its own definition, every provider reply that differs from the suite's named default replies; replies it inherits MUST be referenced by descriptive names, not by numeric or encoded keys.
- **FR-006**: A reader MUST be able to determine any case's complete provider replies (status, body or its absence, delay, and transport fault, per operation and search pass) from the case definition plus at most one named-default lookup.
- **FR-007**: Simulated replies MUST be selected per case by that case's own fresh synthetic VIN; no case may rely on a VIN that encodes its ticket, criterion, or number.
- **FR-008**: The run report for every case MUST include the provider replies registered for it and the calls the simulated provider received for its VIN, with authorization values redacted.
- **FR-009**: Named default replies MUST reproduce the full provider reply structure that the legacy simulated replies carry, including every key the consuming service reads and exact number text where it matters.

**Behavioral parity**

- **FR-010**: Each migrated case MUST assert the same response status, outcome, reason code, cancel-call status, retryable flag, and error details as its legacy counterpart.
- **FR-011**: Every successful cancellation response MUST be checked against the published response contract, and every problem response against the published error contract, as the legacy suite did for every response.
- **FR-012**: Cases MUST assert provider interaction facts from the calls recorded for their own VIN: per-operation call counts, call order, search pass values, the agreement quoted, forwarded tracing and tenant headers, presence (never value) of authorization, and the expected quote or cancel body.
- **FR-013**: Validation cases MUST run in the cross-product cancellation flow, with the same prerequisites as the other cases, and MUST assert that the provider received no call for their VIN.
- **FR-014**: The simulated provider MUST support, per case: separate replies per search pass; reply delays of at least 15 seconds; dropped connections; empty bodies; non-JSON bodies; JSON `null`; and provider HTTP error statuses.
- **FR-015**: Each case MUST send one correlation identifier, unique per attempt, and verify it is echoed by Contracts Routing and forwarded to the provider. Cases that use a local stack test hook MUST form it from the hook's prefix plus a unique suffix.

**Isolation, honesty, and safety**

- **FR-016**: Each case MUST register and remove only its own simulated replies and recorded calls, and MUST NOT reset the shared simulator.
- **FR-017**: Metrics assertions and capabilities that this environment can never provide MUST be recorded in the traceability table with their reason: as an `excluded` row, or as a note on the migrated row when the legacy request asserted only the rest. Injected-fault and prerequisite-dependent cases MUST be reported as blocked, with their reason, when a prerequisite that can be fixed is missing. Known-gap cases MUST be reported as expected failures naming the gap.
- **FR-018**: Only the external provider MAY be simulated; Contracts Routing, the UAP proxy, and Transformer MUST run as real services.
- **FR-019**: All request and reply data MUST be synthetic; no real VIN, name, address, contract number, or credential may appear in cases, replies, plans, or reports.
- **FR-020**: The migration MUST NOT modify the legacy Postman collection, its simulated provider, or the contracts-routing repository.
- **FR-021**: The migration MUST follow the A+B hybrid approach in approaches.md: row-shaped cases are declared in per-ticket case tables, and bespoke cases (time budget, injected faults, local logs, authentication) as individual cases. Both MUST share one named reply vocabulary and attach registered replies and recorded calls to the report.
- **FR-022**: Migrated cases MUST use the repository's existing synthetic base request and default replies (configured lender, its customer, dealer, and agreement values), not the legacy collection's values. Each legacy expectation that depends on a data value MUST be rewritten to the equivalent value for the repository's data. A legacy case that depends on a property of the legacy data (for example an unconfigured lender, which makes the dealer the payee) MUST state that property explicitly as a request change. The traceability entry MUST note every expectation rewritten this way.
- **FR-023**: Cases for the second tenant (T002) MUST declare the Mazda provider configuration as a prerequisite and verify it before sending business requests. When it is missing, those cases MUST be reported as blocked, naming the missing provider; the suite MUST NOT create or change that configuration.
- **FR-024**: The two legacy local-log cases MUST run as executable cases whose log assertions read Contracts Routing's local logs for the case's correlation ID. The metrics ("counted") part of XR-5201 AC12, which the legacy request never asserted, MUST NOT become a case; its traceability row MUST note that metrics are not migrated until they are readable in the environment.
- **FR-025**: Token-failure and injected-fault cases MUST use the local stack's test hooks: correlation-ID prefixes that route a call to the always-failing TMISFAULT provider or break a request before UAP. Before such a case runs, the TMISFAULT provider and the hook support MUST be verified as prerequisites; when either is unavailable, the case MUST be reported as blocked, naming it. The suite MUST NOT create or change the TMISFAULT provider.
- **FR-026**: Before the time-budget cases run, the suite MUST probe the running stack's effective provider timeouts: search above 15 seconds and quote above 11 seconds, the longest delays those cases rely on (the documented configuration is 20 and 12 seconds). When they are not raised, those cases MUST be reported as blocked, naming the timeout; the suite MUST NOT change them.
- **FR-027**: The migration MUST be delivered in independently mergeable increments, in this order: (1) the shared foundation (named reply vocabulary, simulator reply capabilities, report attachments) together with XR-5200; (2) XR-5198; (3) XR-5199; (4) XR-5201; (5) XR-5197; (6) simulator self-checks and the recorded comparison run. Each increment MUST update the traceability table for its ticket and leave every merged case passing, skipped on a bypass surface, or expected-failing with its reason. Cases blocked by a missing prerequisite must be fixable by meeting that prerequisite.

### Key Entities

- **Cancellation case**: One migrated test. Has a case identifier, legacy ticket and criterion, request changes from the base request, provider replies, and expectations.
- **Base request**: The repository's existing synthetic cancellation request that cases modify (provider, configured lender, contract, product, customer, dealer, cancel date, odometer, reason).
- **Provider scenario**: The set of simulated provider replies for one case: search reply per pass, quote reply, cancel reply. Each reply has a status, a body or none, an optional delay, and an optional transport fault.
- **Named default reply**: A reusable, descriptively named provider reply (for example "active agreement found", "standard quote", "cancel accepted") that cases inherit or override.
- **Recorded provider call**: A call the simulated provider received for a VIN: operation, order, forwarded headers, authorization presence, and body.
- **Expected outcome**: Status, outcome, reason code, cancel-call status, retryable flag, error fields, and expected provider interaction facts.
- **Traceability entry**: Maps one legacy request name to one migrated case identifier or an exclusion reason, and notes any expectation rewritten for the repository's data.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: 100% of the 169 legacy ticket requests appear in the traceability table, each mapped to one migrated case or a recorded exclusion.
- **SC-002**: At least 95% of legacy ticket requests that are runnable locally are migrated as executable cases (not exclusions).
- **SC-003**: One recorded comparison run on a single stack build (the Postman suite against its own mock, then the migrated suite against this repository's simulator) shows, for every mapped pair runnable in both, the same verdict or a difference attributed to a recorded legacy defect. The per-case comparison is committed beside the traceability table.
- **SC-004**: A reviewer new to the suite correctly states the complete provider replies of 10 randomly chosen cases in under 2 minutes per case, using only the case definition and the run report (legacy baseline: requires decoding the VIN and searching a separate script).
- **SC-005**: Zero migrated cases depend on an encoded or hand-computed VIN.
- **SC-006**: The time-budget and transport-fault cases give the same verdict on 5 consecutive runs.
- **SC-007**: Every skipped and known-gap case, and every hook-dependent, second-tenant, or time-budget case whose prerequisite is unavailable, appears in the run summary under its category with a reason; none is counted as a pass. Every excluded case appears in the traceability table with its reason.
- **SC-008**: One full local run of the migrated suite, including the time-budget cases, completes in 10 minutes or less.
- **SC-009**: Two concurrent runs of the suite against the same simulator produce no cross-run failures.

## Assumptions

- "I can read the mocked responses easily" is a typo for "cannot": it is described as a drawback, and the legacy replies are indeed hidden behind encoded VINs in a separate script.
- The source of truth is the docker-stack branch's "Contracts Routing · TMIS e2e" collection (folder format) and its TMIS mock; the generated v2.1 export is equivalent and is not migrated separately.
- The "Standard Proxy · TMIS onboarding" collection is out of scope; its prerequisites are covered by the repository's seed and preflight steps, except the Mazda and TMISFAULT providers, which are verified as prerequisites only (FR-023, FR-025).
- Migrated cases run against the existing local stack and the repository's existing provider simulator, which already isolates replies per VIN; the existing four-case cancellation flow is the starting point and its cases are folded into the migrated suite.
- Cases asserting metrics, and cases needing a lender configuration that only a database migration can write, are recorded as excluded until the environment exposes those capabilities. Log content is readable through Contracts Routing's local log access.
- Legacy checks marked "Not a Postman check" (unit tests, audit log, Swagger publication, configured tolerances, latency measurement, caller rules) stay out of scope.
- The raised search and quote timeouts required by the legacy time-budget cases are part of the local stack's configuration, which the suite probes (FR-026) but never changes.
- The legacy suite stays in place until parity is demonstrated; retiring it is a decision for the contracts-routing repository's owners.
- A Playwright-native browser or request interception cannot simulate the provider, because the proxy calls the provider server-to-server; it is also forbidden by the repository constitution.
