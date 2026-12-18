<!--
Sync Impact Report
Version: 2.0.0 -> 3.0.0
Modified: III. Isolation & Data Hygiene on Shared Environments;
IV. Typed, Reusable Product Layers; Security & Environment Constraints.
Added sections: none.
Removed sections: none.
Follow-up: update AGENTS.md in the same change before merge; review this amendment and
the feature plan's local MongoDB exception and Constitution Check. Declare the migrated
proxy-routing identity exception for its surface and reconcile these suites and their plans
(T131): tests/uap-standard-proxy/api/config-management/providers/delete-provider.spec.ts
and tests/uap-standard-proxy/api/config-management/api-configs/delete-provider-api-endpoint.spec.ts.
Complete safe origin restoration and the other outstanding convergence tasks; no existing
test spec is exempt from its contract or live-validation requirements.
Remove this report before committing the amendment.
-->

# CoolKid Test Platform Constitution

## Core Principles

### I. Live Services, Organized by Product and Layer

- Tests MUST be organized first by CoolKid product and then by layer:
    - `tests/<product>/api/` for API tests;
    - `tests/<product>/ui/` for UI tests;
    - `tests/cross-product/<flow>/` for flows that span products.

    Infrastructure tests live in `tests/_setup/`, `tests/_seed/`, and `tests/_platform/`.

- API tests MUST exercise HTTP surfaces through Playwright's `APIRequestContext`. UI tests MUST
  drive a real browser, and only against UI surfaces that are registered and available in the
  selected environment.
- Every CoolKid product under test MUST run as a real service in the target environment. A
  CoolKid product MUST NOT be mocked or stubbed, at either the network level or the browser level:
  `page.route` and `context.route` MUST NOT fake a CoolKid product's responses.
- Only external dependencies outside CoolKid MAY be simulated, such as the TMIS cancellation
  provider. Simulation MUST use the simulator owned by this repository (`simulator/`). Simulator
  behavior MUST be defined in TypeScript next to the tests that use it, not in an external
  collection tool.
- Products, surfaces, environments, identities, and cleanup strategies MUST be registered in
  `products/registry.ts` and `config/environments/<env>.ts`. Adding a product or surface MUST
  require only registering it and adding its tests. It MUST NOT require changes to other
  products' tests.
- Surface addresses, route prefixes, identities, and data-change policy MUST be resolved through
  `config/`. Specs, fixtures, page models, and clients MUST NOT hardcode hosts or read
  `process.env` directly.
- The suite MUST NOT start, stop, rebuild, or reset product environments (for example
  `fis-local`). It MAY start only the simulator it owns.

Rationale: The suite exists to verify real CoolKid behavior, including the boundaries between
products. Product-first organization keeps ownership clear as products are added. Simulating only
what lies outside CoolKid keeps the integration defects visible that single-product and mocked
suites miss.

### II. Plan-First, Traceable Test Cases (NON-NEGOTIABLE)

- Every `<suite>.spec.ts` under `tests/<product>/` or `tests/cross-product/` MUST have a test plan
  next to it, named `<suite>.plan.md` with the same base name. Infrastructure projects
  (`tests/_setup/`, `tests/_seed/`, `tests/_platform/`) are exempt. Their behavior MUST be
  specified in the owning feature's contracts.
- Every test case MUST carry a stable `TC-x.y` identifier. Test titles MUST begin with that
  identifier, and the `describe` grouping MUST mirror the numbered sections of the plan.
- Each plan case MUST state its preconditions, steps, expected status or UI state, expected body
  or screen assertions, and cleanup when the case creates resources. Cases that verify
  authentication or authorization MUST be marked as skipped on bypass surfaces.
- Every test MUST carry these tags:
    - its product (`@<product>`; cross-product tests carry every involved product);
    - its layer (`@api`, `@ui`, or `@cross-product`);
    - its purpose (`@smoke` or `@regression`);
    - for flows, `@flow:<id>`;
    - for cases that verify authentication or authorization, `@auth`.
- A change that adds, removes, or alters a test case MUST update the plan and the spec in the same
  change. A plan and a spec that disagree are a defect.

Rationale: The plans are the human-reviewable contract for what each product must do. Keeping
them next to the code and traceable by ID and tag lets reviewers verify coverage without reading
test code, lets selection work by product, layer, and purpose, and lets `/speckit-analyze` detect
drift.

### III. Isolation & Data Hygiene on Shared Environments

- Test data identifiers MUST be unique per run and per product: `uid(product)` for names and
  codes, and `syntheticVin()` for provider contracts. Concurrent runs, retries, and reruns MUST
  never collide. Real personal or customer data MUST NOT be used in tests, fixtures, logs, or
  reports.
- Tests MUST NOT depend on pre-existing data, with one exception: **environment prerequisites**
  declared in `relationships/map.ts`, which preflight verifies before use. The only permitted fixed
  values are those prerequisites and well-formed identifiers documented as matching no record (for
  example `NONEXISTENT_ID`).
- Tests MUST NOT create or modify configuration owned by another process, such as configuration
  written by a product's migrations or onboarding. They MAY only verify it. Prerequisites that
  this repository may create or change are handled only by the separate, rerunnable seed step
  (`npm run seed`), never by test runs. The local-only TMIS repoint exception in Principle IV
  applies only to the explicitly selected prerequisite endpoints.
- Every successful creation MUST be recorded with `trackResource()`, including creations made
  through typed clients and raw creates made by the request under test. Every created resource
  MUST have a cleanup path:
    - an in-suite API delete through a typed `delete*` helper, which records it as cleaned; it is
      guarded by an existence check and runs in reverse dependency order;
    - the per-run, per-product cleanup script that `global-teardown.ts` generates for resources still
      needing cleanup, including soft-deleted ones;
    - the scoped seed-restore operation in Principle IV for retained seed-owned integrators;
    - or a combination of these paths.
- Created-resource records and generated artifacts MUST be partitioned by environment, product,
  and run. They MUST NOT be merged across runs.
- Spec files MUST be independent of each other and of execution order. Cases that share seeded
  state MUST live in a `test.describe.serial` block that seeds through `beforeAll` with
  worker-scoped fixtures. UI tests MUST arrange and clean up their data through the product's API,
  unless the UI is the behavior under test.
- Tests sharing the provider simulator MUST register only their own stubs, keyed by their own
  unique identifiers. They MUST read and remove only their own journal entries. They MUST NOT call
  any global reset of the simulator.
- Tests MUST NOT use fixed sleeps (`waitForTimeout`, `setTimeout`). Eventual consistency MUST be
  handled with bounded `expect.poll` or `toPass`, or with auto-retrying web-first assertions in UI
  tests.

Rationale: Environments and the simulator are shared, persistent, and used by concurrent runs.
Unique data, explicit prerequisites, complete tracking, and partitioned cleanup keep the suite
parallel-safe, and keep environments free of orphaned records. They also avoid contaminating
configuration that other teams own.

### IV. Typed, Reusable Product Layers

- Specs MUST import `test` and `expect` from `@fixtures`, and MUST use the path aliases:
  `@fixtures`, `@config`, `@shared/*`, `@products/*`, `@simulator/*`, and `@relationships/*`.
  Relative imports from specs into these folders MUST NOT be used.
- Shared infrastructure MUST live in `shared/`: identity and token handling, HTTP contexts,
  assertions, IDs, preflight, tracking, cleanup writers, and reporting. Product-specific code MUST
  live with its product:
    - typed clients in `products/<product>/api/`;
    - page models in `products/<product>/pages/`;
    - data builders in `products/<product>/data/`;
    - cleanup strategy in `products/<product>/cleanup.ts`.

    Shared code MUST NOT be duplicated per product.

- Setup, seeding, and cleanup calls MUST use the typed clients. Each endpoint MUST get a typed
  client (`*.requests.ts` plus `*.types.ts`, re-exported from the product's `api/index.ts`) before
  specs depend on it, except for the following local seed operations:
    - Seed restore MAY remove only API-identified, seed-owned UAP integrators whose IDs, seed-name
      prefix, and configured client ID all match. This exception exists because the configuration
      API has no integrator DELETE endpoint.
    - The separate seed step MAY repoint only API-identified, active endpoints exclusively assigned
      to TMIS when the API cannot provide the required atomic guard. It MUST back up the target
      database first and guard each update against changed ownership and previous values.
    - Both operations MUST verify the `fis-local` MongoDB target, remain restricted to `local`,
      verify their results, and refuse uncertain targets or ownership. They MUST NOT be used by
      ordinary test runs or generalized to shared or production environments.
    - Repointing MUST preserve each endpoint's actual prior origins for safe restoration. When
      those origins cannot be established, restoration MUST stop without guessing and require
      recovery from a verified backup.
- Typed `create*`, `get*`, and `update*` helpers MUST throw on non-2xx responses, stating the
  operation name and status. Typed mutating helpers MUST refuse to run in environments that do not
  allow data changes.
- Raw `request.get`, `post`, `put`, and `delete` calls are permitted only for the request under
  test, so that the test can assert its exact status and body. Their URLs MUST be built from the
  surface binding (base URL and route prefix) provided by `config/`.
- UI tests MUST interact with screens only through the product's page models. A change to a
  screen's layout MUST require changes in one page model, not in individual tests. Locators MUST
  prefer role, label, or `data-testid` over layout-dependent CSS or XPath.
- When a UI page model detects an expired session, it MUST use the guarded session recovery and
  resume safely. A role MAY be signed in again at most once per run; state-changing actions MUST
  NOT be automatically replayed.

Rationale: One typed layer per product removes duplicated request and selector code, keeps
payload shapes in sync with each product, and makes setup failures immediately diagnosable.
Keeping it with the product makes ownership obvious as the platform grows.

### V. Precise, Contract-Level Assertions

- Every API test MUST assert an exact HTTP status with `assertStatus` (or `assertOk` for 2xx
  reads). A set of acceptable statuses (for example `[401, 403]`) is permitted only when the plan
  documents why the contract allows both.
- Error responses MUST be asserted against the documented error contract of the surface. For the
  .NET services this is `ApiErrorBody` (`shared/api-error-body.ts`): `title`, `status`, `type`
  (an RFC 9110 reference), `detail`, and whether `errors` is `null` or a populated array, as the
  plan specifies. Other products' error shapes MUST be typed in the product's client types and
  asserted field by field.
- Empty-body contracts (for example `200` with an empty body, or `404` with no body) MUST be
  asserted explicitly, not ignored.
- Side effects MUST be verified with follow-up calls, not inferred from a mutation's status code
  alone. Examples are exclusion from list endpoints, downstream validation, and routing behavior.
- UI tests MUST use auto-retrying web-first assertions (`expect(locator)…`) on visible state.
  A failing UI test MUST attach a screenshot and a trace to the report.
- Cross-product flows MUST assert the final outcome at the entry product. They MUST also assert
  the intermediate outcome at every downstream hop that exposes observable state, including the
  requests the provider simulator received.

Rationale: Status-only or screen-presence-only assertions let contract regressions ship unnoticed.
The consumers of these products, including other CoolKid products, depend on the full response
contract and on the behavior at each hop.

### VI. Declared Relationships & Honest Reporting

- Dependencies between products MUST be declared in `relationships/map.ts`, the single source of
  truth. Each relationship records its caller, callee, purpose, interface, status (`active` or
  `planned`), the environments where it applies, and its covering flows. `relationships/README.md`
  MUST be regenerated from that map in the same change.
- Impact selection and flow eligibility MUST use only active relationships that apply in the
  selected environment. Planned relationships MUST add no tests, and MUST be reported as
  "not yet covered" when they touch a selection.
- Every cross-product flow MUST be backed by active relationships. Before sending business
  requests, it MUST run a preflight over the involved surfaces, its declared prerequisites, and
  the live route. It MUST carry one correlation identifier through every hop. On failure it MUST
  name the failing hop (caller → callee) and that identifier.
- Every non-test skip MUST go through a helper that records the reason category before skipping:
    - `requireIdentity()` for a missing identity;
    - `requireRealAuth()` for a bypass surface;
    - `markBlocked()` for an unreachable product, a missing prerequisite, or a down simulator;
    - `skipStubMode()` for a product running in stub mode.

    A blocked product or flow MUST be reported as blocked, naming its cause, never as an assertion
    failure. Other products MUST still run.

- Every run summary MUST report pass, fail, skip, blocked, and not-run counts per product, layer,
  and flow. It MUST list bypass surfaces, unavailable surfaces, and planned relationships that are
  not yet covered. A run with failed, blocked, or not-run tests MUST exit non-zero. A run with
  skips MUST NOT be presented as a full pass.

Rationale: The products are interconnected, and defects at their boundaries are invisible to
single-product suites. A declared map makes those boundaries reviewable and drives selection.
Honest, categorized reporting ensures that a green-looking run always means what it says.

## Security & Environment Constraints

- **Identities**:
    - Machine authentication MUST use OAuth2 client credentials per declared identity, through
      `shared/auth/token-manager.ts` (cached per identity per worker). UI roles MUST use their
      declared sign-in method or the local bypass where applicable.
    - Authenticated requests MUST use an identity declared for the surface. Alternative identities
      for authorization cases or migration-parity cases MUST be explicitly declared for that
      surface in the identity registry and explained in the relevant test plan. The migrated UAP
      proxy-routing cases' config-admin identity is a parity exception pending that declaration.
      Credentials MUST NOT be shared across products unless the registry explicitly declares a
      fallback. No surface or product may reuse credentials implicitly.
    - Static or hand-pasted bearer tokens MUST NOT be committed or hardcoded. The only exception is
      the non-credential placeholder sent to bypass surfaces.
- **Missing identities**: tests that need an identity MUST guard with `requireIdentity(<id>)`.
  Ordinary dependent tests MUST be skipped with a reason naming the product and identity. A
  real-auth authentication or authorization case MUST instead be reported as blocked, naming the
  missing identity, and the run MUST exit non-zero. The summary MUST count each outcome correctly.
- **Auth and authorization cases**:
    - On surfaces with real sign-in, unauthenticated and unauthorized negative cases (401/403,
      sign-in, role restriction) MUST run when their prerequisites are available, and MUST NOT be
      skipped. A missing required identity is a blocker, not a pass or an allowed skip.
    - They MAY be skipped only through `requireRealAuth(<surface>)` on surfaces declared `bypass` in
      the selected environment, with the reason "real sign-in disabled".
    - Bypass MUST be declared only for the `local` environment. A bypass declaration in any other
      environment MUST cause the run to be refused.
- **Secrets**:
    - Credentials MUST come from a gitignored `.env`, process environment variables, or a secret
      store. They MUST NOT be committed.
    - Tokens, client secrets, saved sign-in sessions (`.auth/`), and simulator keystores
      (`simulator/certs/`) MUST NOT be committed or logged. They MUST NOT appear in reports,
      attachments, cleanup scripts, or seed output.
- **New variables**: every new environment variable MUST be added to `.env.example` with a comment,
  and exposed through `config/`, in the same change. Settings that have been replaced MUST be
  refused with a message naming the replacement. They MUST NOT be silently reinterpreted.
- **Data-changing tests**:
    - They MUST run only in environments that declare `allowsDataChanges: true`. Production MUST
      never allow them.
    - In the `local` environment, every surface address MUST be on the loopback interface.
    - Cleanup scripts MUST take their database, collection prefix, and connection hint from the
      environment map. They MUST NOT require manual prefix edits.
- **Stack**:
    - TypeScript (`strict: true`) on Node.js with `@playwright/test` ≥ 1.64.
    - New dependencies (npm packages or Docker images) MUST be justified in the feature plan.
      Docker images MUST be pinned to explicit versions.
    - Runtime test dependencies beyond the current devDependencies SHOULD be avoided.

## Development Workflow & Quality Gates

- Feature work SHOULD follow the Spec Kit flow: `/speckit-specify` → `/speckit-plan` →
  `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement`. The plan's Constitution Check MUST
  evaluate Principles I–VI and the constraints above.
- Before a change is merged, all of the following gates MUST pass:
    1. `npx tsc --noEmit` reports no errors.
    2. `npx prettier --check <changed files>` reports no differences (4-space indent, no
       semicolons, single quotes, es5 trailing commas per `.prettierrc`).
    3. `npm run test:platform` passes. It covers the offline self-checks of selection, environment
       rules, the relationship map, tracking, tags, and project generation.
    4. Every new or modified spec runs green against its target environment (`fis-local` in the
       first release) with its required identities present. The skip, blocked, and not-run counts
       MUST be stated. A run with skipped authenticated or flow tests MUST NOT be reported as
       passing.
    5. Every affected `<suite>.plan.md` is in sync with its spec (Principle II), and
       `relationships/README.md` is in sync with `relationships/map.ts` (Principle VI).
- Flaky tests MUST be fixed at the root cause. The CI retry (`retries: 1`) and `maxFailures: 5`
  settings MUST NOT be raised to mask instability.
- Commit messages SHOULD follow Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`,
  `chore:`, `test:`).
- `AGENTS.md` is the runtime development guide. Where `README.md` conflicts with the code or
  `AGENTS.md`, the code and `AGENTS.md` are authoritative.

## Governance

- This constitution supersedes all other practice documents (`AGENTS.md`, `README.md`, folder
  READMEs, agent prompts). When they conflict, the other document MUST be updated to conform.
- Amendments MUST be made through `/speckit-constitution`, recorded in a change that edits
  `.specify/memory/constitution.md`, and reviewed before merge. Amendments that change conventions
  MUST update `AGENTS.md` in the same change, and MUST list any existing specs that require
  migration.
- Versioning follows semantic versioning:
    - MAJOR: a principle or governance rule is removed or redefined in a backward-incompatible way.
    - MINOR: a principle or section is added, or guidance is materially expanded.
    - PATCH: clarifications, wording, or typo fixes with no change in meaning.
- Compliance review:
    - Every `/speckit-plan` MUST pass its Constitution Check.
    - `/speckit-analyze` treats any conflict with a MUST rule as CRITICAL.
    - Reviewers MUST verify the quality gates above.
    - Any justified deviation MUST be recorded in the plan's Complexity Tracking table, together with
      the simpler alternative that was rejected and why.

**Version**: 3.0.0 | **Ratified**: 2026-12-17 | **Last Amended**: 2026-12-18
