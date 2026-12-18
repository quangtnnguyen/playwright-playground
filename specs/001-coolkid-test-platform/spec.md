# Feature Specification: CoolKid Multi-Product API & UI Test Platform

**Feature Branch**: `001-coolkid-test-platform`

**Created**: 2026-12-17

**Status**: Incomplete

**Input**: User description: "I want to restructure the current project. The new purpose is to expand beyond UAP Proxy testing to include all projects within the Fandisentinel\CoolKid directory. The new structure should encompass both API testing and UI testing. These projects are interconnected; for example, contracts-routing can call uap-proxy, so the new project must effectively manage these relationships. Research existing open-source projects on GitHub for planning and implementation. Compare their approaches, architecture, licenses, and trade-offs. Choose the most suitable solution for the current project instead of reinventing the wheel."

**Supporting research**: [research.md](./research.md) covers the product landscape survey and the open-source comparison.

## Clarifications

### Session 2026-12-17

- Q: Which UI surfaces are in scope for the first release? → A: The Express Recoveries modern web application and the UAP Standard Proxy configuration administration UI. The Express Recoveries legacy web pages come in a later release.
- Q: Is the Express Recoveries → Contracts Routing flow in scope for the first release? → A: Declare it in the relationship map with status "planned", and implement flows once Express Recoveries integrates.
- Q: For products with no tests yet, how much coverage must the first release deliver beyond the restructure and migration? → A: A smoke suite for each in-scope surface plus one live cross-product flow (Contracts Routing → UAP proxy → provider). Full regression suites for each product follow as separate features.
- Q: Where must the suite run in the first release? → A: On engineers' machines and in an automated pipeline that runs the smoke subset against dev on demand and nightly. _(Superseded by the next two answers: dev is out of scope, and the pipeline is deferred.)_
- Q: How should test data created in Express Recoveries (and other products) be isolated and cleaned up? → A: The first release targets only the local environment `fis-local`, where all CoolKid services run inside one local Docker container. Dev (and uat) come in a later release. For cleanup, the suite tracks what it creates and generates a database cleanup script for each product's data store, which an engineer runs after a run. This is the approach the proxy uses today, and the same approach applies when dev is added. _(The description of `fis-local` is corrected by a later answer.)_
- Q: With dev deferred and all testing against `fis-local`, what should the automated pipeline do in the first release? → A: Defer the pipeline until dev is added. The first release stays pipeline-ready: non-interactive, configured through environment variables, machine-readable results, and per-product reporting of blocked or skipped tests.
- Q: Should the suite start, reset, or seed `fis-local` itself, or assume it is already running? → A: Assume `fis-local` is running and verify readiness with preflight. This repository provides a repeatable "seed prerequisites" step that creates test users, lenders, and integration prerequisites through the products' APIs where possible and documents any manual steps.
- Q: Where do the test identities for `fis-local` come from (machine clients for each product and UI sign-in users)? → A: Use each product's local sign-in bypass where one exists, such as the UAP UI's bypass. Tests that verify sign-in or authorization run only on surfaces where real sign-in is enabled. Surfaces without a bypass use the existing identity-provider credentials supplied in the local settings file; this repository does not create identity-provider clients or users.
- Q: In `fis-local`, what does UAP forward the flow's provider calls to, and where do test contracts come from? → A: A provider simulator with synthetic contracts that can be controlled per test, with Contracts Routing running in full flow mode. The simulator replaces the hard-to-maintain Postman-based simulator. It is owned by this repository and defined in the same form as the tests, because the browser-level response mocking built into the test runner cannot intercept calls between servers.
- Q: What should happen to the UAP admin UI's existing real-mode browser tests in the proxy repository? → A: Keep both suites unchanged and accept the overlap. Neither suite depends on the other.
- Q: `fis-local` turned out to be a Docker Compose project (defined on the `docker-stack` branch of `fis-contracts-routing`) that runs only Transformer, the UAP configuration API, the UAP proxy runtime, Contracts Routing, and their data stores. Express Recoveries and the UAP configuration UI are not part of it. How should the local environment include them? → A: Defer the Express Recoveries API and UI smoke suites and the UAP configuration UI smoke suite until those surfaces join `fis-local`. The first release still builds the UI layer of the structure. _(This corrects the earlier description of `fis-local` as one container running all CoolKid services.)_
- Q: Where should this repository's provider simulator listen? → A: On its own port, separate from the Postman-based simulator's port. The "seed prerequisites" step points UAP's provider endpoints at it and can restore the previous addresses.
- Q: Where should each suite's test plan live? → A: Next to its spec file, as `tests/<product>/<layer>/<suite>.plan.md`.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Product-organized suites with lossless migration (Priority: P1)

A QA engineer opens the test repository and finds tests organized first by CoolKid product (Express Recoveries, UAP Standard Proxy, Transformer, Contracts Routing) and then by layer (API, UI). Separately, there is a dedicated area for flows that span products. The engineer can run exactly one product and layer, such as "Transformer API only." All existing UAP proxy tests have moved into this structure. They keep their case identifiers and test plans, and they produce the same results as before.

**Why this priority**: The structure is the foundation for every other story. Migrating without loss protects the coverage that already exists, and that coverage is the suite's only proven value today.

**Independent Test**: Restructure the repository and migrate the four existing suites. Run the "UAP Standard Proxy API" selection against the same environment as before. Then compare the case IDs and outcomes with a run made before the migration.

**Acceptance Scenarios**:

1. **Given** the existing UAP proxy test suites, **When** the restructure is complete, **Then** every existing test case exists under its owning product with the same case identifier and test plan, and it gives the same pass, fail, or skip outcome against the same environment.
2. **Given** a contributor who wants only one product's API tests, **When** they select that product and the API layer, **Then** only that product's API tests run, and no other product's tests or any browser-based tests run.
3. **Given** a product that has no tests yet (for example, Contracts Routing), **When** a contributor adds its first API test by following the contributor guide, **Then** the test runs without changes to any other product's tests.

---

### User Story 2 - One-switch environment selection with per-product identities (Priority: P1)

A QA engineer selects a target environment once, and every product resolves its own addresses for that environment. In the first release this is the local environment `fis-local`; dev and uat are added later without restructuring. Each product authenticates with its own credentials and permissions. When credentials are missing, dependent tests report a clear skip or, for real-auth authorization cases, a blocker; other products still run. A configuration mistake stops the run before any test executes.

**Why this priority**: The four products use different addresses, identity providers, and permissions. Without per-product configuration, the suite either cannot run or silently runs less than intended. That defect already exists today, where tests skip without credentials.

**Independent Test**:

1. Run the migrated suites against `fis-local` by changing only the environment selection.
2. Redirect one product with an address override.
3. Remove one product's credentials, then confirm the per-product skip reporting.

**Acceptance Scenarios**:

1. **Given** the environment "local" (`fis-local`) is selected, **When** the suite runs, **Then** every selected product uses its `fis-local` addresses with no per-product manual edits.
2. **Given** a contributor running UAP Standard Proxy outside `fis-local` (for example, from an IDE for debugging) while the other products stay in `fis-local`, **When** they override only that product's address, **Then** only that product is redirected.
3. **Given** the credentials for one product are absent, **When** the suite runs, **Then** dependent authenticated tests are reported as skipped with a reason naming the product and identity, except real-auth authorization cases, which are reported as blocked. The run summary shows the counts for each product.
4. **Given** a selected product is missing a required setting, **When** a run starts, **Then** the run stops before executing any test and names the missing setting and product.
5. **Given** an environment that does not allow data-changing tests (production by default), **When** a run would include data-changing tests, **Then** the run is refused.

---

### User Story 3 - UI tests for products with web interfaces (Priority: P2)

A QA engineer writes browser-based tests for the CoolKid web interfaces. Each test starts already signed in as the role it needs, such as lender staff, an internal admin, or a proxy configuration admin. Tests arrange their data through the product's API instead of clicking through set-up screens, and they clean up afterward. When a UI test fails, the report shows what the screen looked like and which step failed.

**Why this priority**: UI coverage is the main new capability the user requested. It depends on the structure (Story 1) and per-product identities (Story 2). Neither UI surface runs in `fis-local` yet, so the first release delivers the UI layer and its conventions. This story's acceptance runs when the first UI surface joins the local environment (FR-014).

**Independent Test**: For one UI product, run its UI suite with at least two roles. Confirm that sign-in happens once per role per run, that data is seeded and cleaned through the API, and that a deliberately failing step produces visual evidence in the report.

**Acceptance Scenarios**:

1. **Given** valid test users for two roles of a UI product, **When** the UI suite runs, **Then** each role signs in once per run, and every test for that role starts already signed in.
2. **Given** a UI test that needs existing data (for example, a provider record in the proxy admin UI), **When** the test runs, **Then** the data is created through the product's API before the test, removed or tracked for cleanup after it, and unique to this run.
3. **Given** a UI test fails, **When** the engineer opens the report, **Then** it includes a screenshot and a step-by-step trace of the failing test.
4. **Given** an API-only selection, **When** the suite runs, **Then** no browser is started.
5. **Given** a UI page changes its layout, **When** tests are updated, **Then** the change is made in one shared page model for that product, not in each test.

---

### User Story 4 - Cross-product end-to-end flows (Priority: P2)

A QA engineer verifies a business flow that crosses products. For example, a cancellation request enters Contracts Routing, which calls UAP Standard Proxy to search, quote, and cancel. The proxy forwards each call to the provider and transforms payloads through the Transformer when configured. If the flow fails, the report states which product or prerequisite caused the failure, and it includes one correlation identifier the engineer can use to trace the request in each product's logs.

**Why this priority**: The products are interconnected, and defects at their boundaries are invisible to single-product suites. This is the "manage these relationships" requirement in the request.

**Independent Test**: Run the cancellation flow against an environment where all involved products are healthy and configured, and confirm it passes end to end. Then point one involved product at an unavailable address and confirm the flow is reported as blocked by that product, not as a generic assertion failure.

**Acceptance Scenarios**:

1. **Given** all products in a flow are reachable and their prerequisites exist, **When** the flow runs, **Then** it verifies the final outcome at the entry product. It also verifies the intermediate outcome at each downstream hop that exposes observable state, including the requests the provider simulator received.
2. **Given** one product in a flow is unreachable or unhealthy, **When** the flow is selected, **Then** a preflight check reports the flow as blocked and names that product, and no flow steps are executed.
3. **Given** a flow depends on configuration that tests cannot create themselves, **When** that configuration is missing in the target environment, **Then** the preflight check names the missing prerequisite and the environment. One example is the provider integration in Contracts Routing that must match a UAP integrator.
4. **Given** a flow fails at any step, **When** the engineer reads the failure, **Then** it shows the failing hop (caller → callee) and the correlation identifier used for the whole flow.
5. **Given** a product is deployed in a mode where the flow cannot complete in a given environment (for example, Contracts Routing returning its stub response), **When** the flow runs, **Then** it is reported as skipped with that reason, not as passed or failed.

---

### User Story 5 - Relationship-aware ("impacted by") test selection (Priority: P3)

A release owner preparing to ship a change to one product asks the suite to run everything that change could affect. The suite reads a declared map of product relationships. It then runs that product's tests, the tests of every product that depends on it directly or transitively, and every cross-product flow that involves it.

**Why this priority**: This turns the relationship map into release confidence. It is valuable after Stories 1–4 provide the suites to select from.

**Independent Test**: With the map declaring "Contracts Routing → UAP Standard Proxy → Transformer", request "impacted by Transformer" and confirm the selection contains the Transformer, UAP Standard Proxy, and Contracts Routing suites plus all flows that include Transformer. Confirm that it excludes unrelated products.

**Acceptance Scenarios**:

1. **Given** the relationship map, **When** a release owner requests tests impacted by a product, **Then** the selection includes that product's suites, the suites of all products that depend on it transitively through active relationships, and all cross-product flows that involve it. It includes nothing else.
2. **Given** a new relationship is added to the map, **When** the next impact selection runs, **Then** the new relationship is reflected without changes to any test.
3. **Given** a reader with no code knowledge, **When** they read the relationship map, **Then** they can see for each relationship the caller, callee, purpose, interface used, status (active or planned), and the flows that cover it.
4. **Given** a planned relationship touches the selected product (for example, Express Recoveries → Contracts Routing), **When** an impact selection runs, **Then** the planned relationship is listed as "not yet covered" and adds no tests to the selection.

---

### User Story 6 - Consolidated reporting, smoke subset, and data hygiene across products (Priority: P3)

A team lead runs a fast smoke check across all products after refreshing the `fis-local` stack (and, once shared environments are added, after a deployment) and reviews one report. The report groups results by product, layer, and flow and shows pass, fail, and skip counts for each group. Test data created by any product's tests is tracked and cleaned up without collisions between products, environments, or concurrent runs.

**Why this priority**: These improve day-to-day operation and keep environments free of leftover test data. They build on the earlier stories but are not required for initial value.

**Independent Test**: Run the smoke subset across all products against `fis-local` and check the duration and report grouping. Then run two suites concurrently and confirm that their cleanup records are kept separate and are complete.

**Acceptance Scenarios**:

1. **Given** a completed run, **When** the report is opened, **Then** results are grouped by product, layer (API, UI, cross-product), and flow, with pass, fail, and skip counts for each group.
2. **Given** the smoke subset is selected, **When** it runs against `fis-local`, **Then** it covers every product's critical paths and finishes within the agreed time budget (see SC-008).
3. **Given** two runs execute at the same time, **When** both finish, **Then** each run's created-resource records and cleanup artifacts are complete and do not overwrite or mix with the other run's records.
4. **Given** tests created resources in several products, **When** the run ends, **Then** each resource is either removed by the suite or listed in a cleanup artifact for its product and environment.

---

### Edge Cases

- **Products with no UI** (Transformer, Contracts Routing): selecting the UI layer for them yields "no tests selected", not an error.
- **Identifier collisions**: data from different products and from concurrent runs must not share names. Unique identifiers are derived from the run and the product, and keep the lengths the existing suites use.
- **Different identity providers**: the products use different identity providers or tenants and different permission sets. One product's credentials are never reused for another product unless the relationship map explicitly declares it.
- **Login varies by lender**: Express Recoveries login differs by lender (local credentials, third-party sign-in, single sign-on). Each UI test user is bound to a lender whose login method the suite supports.
- **Session expiry**: if a machine token expires during a long UI or flow run, it is refreshed transparently without failing the test. If a saved UI sign-in session is rejected as expired, the suite signs that role in again once and continues the test (see SC-007).
- **Unreachable product**: a product may be unreachable from the test runner. Locally, this happens when its service inside `fis-local` is not running. In later shared environments, it also happens when the runner lacks access to the private Contracts Routing endpoint. Preflight reports "unreachable" for that product, and other products still run.
- **Stub or degraded mode**: a product may run in a stub or degraded mode in some environments (for example, Contracts Routing's stub response). Affected flows are reported as skipped with the reason.
- **Duplicate cancellation**: protection against duplicate cancellations is not yet guaranteed in Contracts Routing, so flow tests must never repeat a cancellation on the same contract. Each run uses fresh synthetic contracts.
- **Migration-owned configuration**: some configuration is owned by one product's migration process, such as Contracts Routing's provider and integration configuration. Tests must not modify it. They only verify that it exists.
- **Environment-specific features**: a product version or feature may differ between environments. Tests can be marked as not applicable to specific environments, with a reason, instead of failing.
- **Overlap with product-repository tests**: the UAP proxy admin UI has its own mocked and real-mode UI tests in its repository. This suite's UAP UI tests may cover the same journeys. Both suites are kept and maintained independently, and neither depends on the other's tests, data, or results (see Assumptions).

## Requirements _(mandatory)_

### Functional Requirements

#### Structure and organization

- **FR-001**: The repository MUST organize tests by product (Express Recoveries, UAP Standard Proxy, Transformer, Contracts Routing) and within each product by layer (API, UI). Flows that span products MUST live in a separate area.
- **FR-002**: Adding a product MUST require only registering it (name, surfaces, environments, identities, relationships) and adding its tests. Existing product suites MUST NOT require changes.
- **FR-003**: All existing UAP Standard Proxy test cases (four suites) MUST be migrated with unchanged case identifiers, test plans, and behavior. Their outcomes against the same environment MUST match the outcomes before migration. The repository has no Transformer test cases yet, only a Transformer typed client, which moves with its product. One exception: the three `TC-1.3` cases (403 when the token lacks `write:configs`) were always skipped before, because only an all-permissions client existed. They now run with the read-only identity `uap-config-reader`, and are blocked as a missing prerequisite when it is not configured on a real-auth surface (constitution, Security).
- **FR-004**: Cross-product capabilities MUST be shared, not duplicated per product. These include environment configuration, identity handling, assertions, resource tracking, and reporting. Product-specific capabilities MUST live with their product, including API clients, UI page models, and test-data builders.
- **FR-005**: Every test MUST be classifiable by product, layer (API, UI, cross-product), and purpose (smoke, regression). Contributors MUST be able to run any combination of these, such as "UI for Express Recoveries", "all smoke", "API across all products", or "cross-product only".

#### Environments and configuration

- **FR-006**: Contributors MUST be able to choose the target environment with a single setting, and every selected product's addresses MUST be resolved from it. The first release MUST support the local environment `fis-local`, a local Docker Compose stack that runs Transformer, the UAP configuration API, the UAP proxy runtime, Contracts Routing, and their data stores. Surfaces that are not in `fis-local` (the Express Recoveries API and web applications, and the UAP configuration UI) MUST be declared but marked as not available in the local environment. Their tests are then reported as not applicable, not as failures. Adding dev and uat later, or adding a surface to `fis-local`, MUST require only adding environment settings, without restructuring tests.
- **FR-007**: Contributors MUST be able to override the address of an individual product surface without affecting other products.
- **FR-008**: Before executing any test, the suite MUST validate the required settings of each selected product and stop with a message that names any missing setting. Products that are not selected MUST NOT require settings.
- **FR-009**: The suite MUST refuse to run data-changing tests against any environment not explicitly allowed for them. Production is disallowed by default.
- **FR-009a**: The suite MUST NOT start, stop, rebuild, or reset `fis-local`. It MUST assume the stack is already running and verify readiness through preflight (FR-023, FR-037).
- **FR-009b**: The repository MUST provide a "seed prerequisites" step that is separate from test runs and safe to rerun.
    - It creates or verifies product-side test data and cross-product flow prerequisites: UAP integrators matching the configured machine clients, and the flow's provider endpoints pointed at the provider simulator (FR-025a). When Express Recoveries joins the local environment, the step also creates its test lenders and their local-credential users. It uses the products' APIs where they allow it. It does not create identity-provider clients or users.
    - It documents any remaining manual steps, such as configuration owned by a product's migration process (FR-029).
    - Running it again MUST NOT create duplicates, and it MUST report each prerequisite as created, already present, or requiring manual action.

#### Identities and access

- **FR-010**: Each product surface MUST have independently configured machine credentials with the permissions it needs, such as the Transformer's read and write permissions or Contracts Routing's cancellation permission. Credentials MUST NOT be shared implicitly across products.
- **FR-011**: UI tests MUST support role-based test users per product and MUST sign in once per role per run, reusing that session across tests. Examples are Express Recoveries lender staff and administrator, and the UAP Standard Proxy configuration administrator. On a surface that runs with a sign-in bypass in the target environment, UI tests MUST use the bypass instead of signing in.
- **FR-012**: When the identity for a product or role is absent, dependent tests MUST be skipped with a reason that names the product and role, except real-auth authentication and authorization cases, which MUST be reported as blocked rather than skipped. The run summary MUST report skip counts for each product.
- **FR-012a**: The authentication mode of each surface (real or bypass) MUST be declared per environment. Bypass mode MUST be permitted only in the local environment; if it is declared for any other environment, the run MUST be refused.
    - Tests that verify authentication or authorization MUST be skipped with the reason "real sign-in disabled" on surfaces running in bypass mode. This includes sign-in, role restrictions, and unauthenticated or unauthorized rejections.
    - The run summary MUST list every surface that ran in bypass mode.
- **FR-013**: Credentials, tokens, and saved sign-in sessions MUST NOT be committed, logged, or included in reports or artifacts.

#### UI testing

- **FR-014**: The UI layer MUST support these UI surfaces: the Express Recoveries modern web application and the UAP Standard Proxy configuration administration UI. Neither runs in `fis-local` today (both are declared unavailable there, as FR-006 requires), so the first release delivers the UI layer of the structure (projects, role sessions, page models, sign-in bypass handling) and no UI smoke suites. The UI smoke suites for those surfaces MUST be added when each surface joins the local environment, without restructuring. The Express Recoveries legacy web pages are out of scope for the first release, and the structure MUST allow adding them later as another UI surface of Express Recoveries.
- **FR-015**: UI tests MUST interact with each screen through a reusable page model per product, so a UI change requires updating one place.
- **FR-016**: UI tests MUST arrange and clean up their data through the product's API whenever the UI is not the behavior under test.
- **FR-017**: A failing UI test MUST attach a screenshot and a step trace to the report.
- **FR-018**: API-only selections MUST NOT require or start a browser.
- **FR-019**: UI tests MUST run against the real running product services (in `fis-local` for the first release). Mocking the product under test is not permitted in this repository. Only external dependencies outside CoolKid, such as the cancellation provider, may be simulated (FR-025a).

#### Product relationships and cross-product flows

- **FR-020**: The repository MUST maintain one human-readable product relationship map. For each dependency, it MUST record the caller, callee, purpose, interface used, status (active or planned), the environments where it applies, and the cross-product flows that cover it.
- **FR-021**: The initial relationship map MUST declare at least these relationships:
    - (a) Contracts Routing → UAP Standard Proxy runtime, for contract search, cancellation quote, and cancellation.
    - (b) UAP Standard Proxy runtime → Transformer, for payload transformation.
    - (c) UAP Standard Proxy configuration UI → UAP Standard Proxy configuration API and Transformer.
    - (d) Express Recoveries → Contracts Routing (cancellation requests), declared with status **planned**. Contracts Routing documents Express Recoveries as a caller, but that integration is not yet visible in Express Recoveries. No flow tests are required for it in the first release. When the integration exists, it changes to active and gains covering flows.
- **FR-021a**: Planned relationships MUST be visible in the map. They MUST be excluded from preflight checks, flow selection, and impact selection. Impact selection output MUST list every planned relationship that touches the selected product as an informational "not yet covered" item.
- **FR-022**: Contributors MUST be able to select tests impacted by a product, as derived from the active relationships in the relationship map. The selection includes that product's suites, the suites of all products that depend on it transitively, and all cross-product flows involving it.
- **FR-023**: Before executing steps, each cross-product flow MUST run a preflight check. It MUST verify that every involved product is reachable and healthy and that each declared prerequisite exists in the target environment. A preflight failure MUST be reported as "blocked by" the named product or prerequisite, not as an assertion failure.
- **FR-024**: Each cross-product flow MUST carry one correlation identifier through all hops and include it, with the failing hop (caller → callee), in any failure report.
- **FR-025**: Prerequisites that tests cannot create themselves MUST be documented per environment alongside the relationship map and verified by preflight. One example is the Contracts Routing provider integration that must match a UAP integrator.
- **FR-025a**: In `fis-local`, cross-product flows MUST reach a provider simulator owned by this repository instead of a real provider.
    - Each test MUST be able to define the simulator's search, quote, and cancel responses. This includes:
        - an Active contract with a refund of at least 1.00;
        - a contract that is not Active;
        - a refund below 1.00;
        - provider errors.
    - The simulator MUST record every request it receives, so tests can verify what the UAP proxy forwarded at that hop.
    - Simulator behavior MUST be defined in the same form and location as the tests, so contributors can read and maintain it alongside them. It MUST NOT depend on an external collection tool.
    - Contracts MUST be synthetic and unique per test, so flows can be rerun with no manual data reset.
    - The "seed prerequisites" step (FR-009b) MUST point the UAP provider endpoints used by the flow at the simulator. The simulator listens on its own port, separate from the Postman-based simulator's port, and the step MUST be able to restore the previous endpoint addresses.

#### Test data and cleanup

- **FR-026**: Every run MUST use unique, synthetic test data. Real personal or customer data MUST NOT be used in tests, fixtures, logs, or reports.
- **FR-027**: Every resource a test creates MUST be recorded with its product, environment, resource type, identifier, and creating test. It MUST have a cleanup path: removal through the product's API within the suite, a generated database cleanup script for that product's data store, or both. Engineers run the generated scripts after a run. The same mechanism MUST apply unchanged when shared environments are added.
- **FR-028**: Created-resource records and cleanup artifacts MUST be partitioned by product, environment, and run. They MUST NOT collide across products, concurrent runs, or parallel shards.
- **FR-029**: Tests MUST NOT modify configuration that another process owns, such as configuration owned by a product's migration process. They MAY only verify it.

#### Reporting, documentation, and governance

- **FR-030**: Each run MUST produce one consolidated report that groups results by product, layer, and flow and shows pass, fail, and skip counts for each group.
- **FR-031**: Every suite (API, UI, and cross-product) MUST have a matching test plan with stable case identifiers, kept in sync with its tests. The plan lives next to its spec file as `<suite>.plan.md`.
- **FR-032**: The contributor guide MUST explain how to:
    - add a product;
    - add an API test, UI test, or cross-product flow;
    - select runs (including the impact selection);
    - configure environments and identities.

    Outdated documentation that contradicts the new structure MUST be replaced.

- **FR-033**: The project's governing principles MUST be amended before any UI or cross-product test is merged. The amendment must permit UI testing and cross-product prerequisites, and it must generalize the single-product rules to all products.

#### First-release coverage

- **FR-034**: Beyond the migrated suites, the first release MUST deliver:
    - (a) A smoke suite with its own test plan for every in-scope surface that runs in `fis-local`: the UAP configuration API, the UAP proxy runtime, the Transformer API, and the Contracts Routing API.
        - Each API smoke suite MUST cover availability, one authenticated happy path, and one unauthenticated or unauthorized rejection. On bypass surfaces, the rejection case is skipped (FR-012a).
        - Smoke suites for the Express Recoveries business API, the Express Recoveries modern web application, and the UAP configuration UI are deferred until those surfaces join the local environment (FR-006, FR-014). Each UI smoke suite MUST then cover sign-in and one critical journey for each covered role, with the sign-in case skipped on bypass surfaces (FR-012a).
    - (b) One active cross-product flow: a cancellation request through Contracts Routing → UAP proxy runtime → provider simulator (FR-025a). It MUST include preflight, correlation identifier propagation, and per-hop failure reporting (FR-023, FR-024). Its successful-cancellation case belongs to the smoke subset, so smoke covers the main cross-product path; its other scenarios are regression cases.

    Full regression suites for the newly covered products are out of scope for this feature and follow as separate features.

#### Execution

- **FR-035**: The suite MUST run non-interactively. All settings and identities MUST come from environment variables or a secret store, and every run MUST produce machine-readable results alongside the human-readable report.
- **FR-036**: A non-interactive run MUST exit with a failure status when any test fails. Its summary MUST visibly flag every product whose tests were skipped or blocked. An automated pipeline is out of scope for the first release; it will be added together with the dev environment and MUST require no changes to tests.
- **FR-037**: When the runner cannot reach a product endpoint, that product's tests and flows MUST be reported as blocked by preflight, and the other products MUST still run. This applies FR-023's "blocked by" reporting to single-product suites.

### Key Entities

- **Product**: A CoolKid system under test (Express Recoveries, UAP Standard Proxy, Transformer, Contracts Routing). It has a name, owning team, surfaces, supported environments, data-storage cleanup strategy, and identity providers.
- **Product Surface**: An entry point of a product that tests exercise, such as a configuration API, proxy runtime, business API, or web UI. It has a type (API or UI), an address per environment, an authentication mode per environment (real or bypass), and a health indicator.
- **Environment**: A named target. The first release has `fis-local`; dev and uat come later, and production is restricted. It maps each surface to an address and states whether data-changing tests are allowed.
- **Test Identity**: A machine credential or role-based user for a product surface in an environment. It has a product, role or permissions, environment, and for UI users a lender or tenant binding. It is never stored in the repository.
- **Product Relationship**: A directed dependency from a caller product or surface to a callee. It has a purpose, interface, applicable environments, and covering flows.
- **Cross-Product Flow**: A business scenario spanning two or more products. It has ordered hops, prerequisites, a correlation identifier, and expected outcomes at each observable hop.
- **Environment Prerequisite**: Configuration in a product that tests rely on but must not create, such as a provider integration or an integrator. It has an owning product, environment, and verification method.
- **Test Plan / Test Case**: A human-reviewable description of the cases in a suite. Each case has a stable identifier (TC-x.y), preconditions, steps, expected results, and cleanup.
- **Tracked Resource**: A resource created during a run. It has a product, environment, run, type, identifier, creating test, and cleanup method.
- **Provider Simulator**: A stand-in, owned by this repository, for an external provider (TMIS) in `fis-local`. It has per-test response definitions for search, quote, and cancel; synthetic contracts unique to each test; and a record of the requests it received.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: After the restructure, 100% of the existing test cases keep their identifiers and plans and give identical outcomes against the same environment as before, except the three authorization cases described in FR-003.
- **SC-002**: Contributors can run any single product and layer selection, the smoke subset, the cross-product subset, or an impact selection with one command. Each selection contains 0 tests from outside its scope, verified by listing the selected tests.
- **SC-003**: Switching all products to another environment requires changing exactly 1 setting and 0 test or helper files.
- **SC-004**: A contributor new to the repository can add and run a new passing API test for any covered product, following only the contributor guide, within 2 hours.
- **SC-005**: Adding a fifth product requires 0 changes to existing products' tests.
- **SC-006**: For 100% of cross-product flow runs blocked by an unavailable or misconfigured product or prerequisite, the report names the blocking product or prerequisite.
- **SC-007**: In UI runs, each role signs in at most once per run, plus at most one re-sign-in when its saved session expires during the run.
- **SC-008**: The smoke subset across all products completes against `fis-local` in under 10 minutes.
- **SC-009**: Secret scans of the repository, reports, and run artifacts find 0 credentials, tokens, or saved sessions.
- **SC-010**: With two concurrent runs, 100% of created resources appear in exactly one run's cleanup records, with 0 lost or mixed records.
- **SC-011**: An impact selection for any product includes 100% of the suites and flows that the map's active relationships link to it, verified for every product in the map. It includes 0 suites reached only through planned relationships.
- **SC-012**: Every run summary reports skip counts for each product, so a run with skipped tests is never shown as a full pass.
- **SC-013**: At first release, all 4 in-scope surfaces that run in `fis-local` have a smoke suite that passes against `fis-local`. The Contracts Routing → UAP proxy → provider simulator flow passes end to end against `fis-local`.
- **SC-014**: A single command with no prompts runs the full suite against `fis-local` and produces both the consolidated report and machine-readable results. Its exit status is non-zero in 100% of runs that have a failing test.
- **SC-015**: Running the "seed prerequisites" step twice in a row against a freshly started `fis-local` creates 0 duplicates. After the documented manual steps are done, the cross-product flow preflight passes with 0 missing prerequisites.
- **SC-016**: Every run summary lists 100% of the surfaces that ran in bypass mode. 0 authentication or authorization tests are reported as passed on those surfaces.
- **SC-017**: The cross-product cancellation flow passes in 10 consecutive runs against `fis-local` with 0 manual data resets between runs. A contributor can add a new provider response scenario by editing only test-side definitions.

## Assumptions

- **Product landscape** (surveyed 2026-12-17; details in [research.md](./research.md)):

    | Product            | API surfaces                                                           | UI surfaces                                                              | Known relationships                                                                                    |
    | ------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
    | Express Recoveries | Business API                                                           | Modern web application (first release); legacy web pages (later release) | Planned caller of Contracts Routing (documented, not yet visible in its code)                          |
    | UAP Standard Proxy | Configuration API; proxy runtime                                       | Configuration administration UI                                          | Runtime calls Transformer; UI calls the configuration API and Transformer; called by Contracts Routing |
    | Transformer        | Transformer configuration and evaluation API                           | None                                                                     | Called by the UAP proxy runtime and the configuration UI                                               |
    | Contracts Routing  | Cancellation API (private network when deployed; local in `fis-local`) | None                                                                     | Calls the UAP proxy runtime (search, quote, cancel), which reaches the cancellation provider           |

- **Single repository**: this repository is restructured in place as one test project owned by one QA team. It is not split into several repositories or independently versioned packages. The research recommends revisiting this only if separate teams need independent ownership.
- **Division of tests**: product repositories keep their own unit, integration, contract, and UI tests, including the UAP configuration UI's mocked and real-mode browser tests. This repository owns tests against real running services and cross-product flows. Overlap with the product repositories' real-mode UI tests is accepted; neither suite is migrated or retired by this feature.
- **Environments**: the first release targets only `fis-local`, the local Docker Compose stack defined on the `docker-stack` branch of `fis-contracts-routing`. It runs Transformer, the UAP configuration API, the UAP proxy runtime, Contracts Routing, MongoDB, and DynamoDB. The Express Recoveries API and web applications and the UAP configuration UI are not in it. Their suites are added when they join. Dev and uat are out of scope for the first release and will be added later. Production is excluded from data-changing tests, and read-only production smoke checks are out of scope. Per-product overrides let an engineer point one product outside `fis-local`, for example to a service run from an IDE.
- **External provider**: in `fis-local`, cross-product flows reach the provider simulator owned by this repository (FR-025a). It replaces the Postman-based simulator for this suite. Real non-production provider sandboxes are considered only when shared environments are added.
- **Contracts Routing modes**: `fis-local` runs Contracts Routing in full flow mode. In any environment where it runs in stub mode, cross-product flows are reported as skipped with that reason.
- **Test users and identities**: in `fis-local`, the following apply:
    - Contracts Routing runs with its local stage, which accepts any bearer token, so it is a bypass surface.
    - The UAP configuration API, the UAP proxy runtime, and Transformer validate real tokens from the Auth0 dev tenant. They use the existing machine clients with the right scopes. The proxy runtime uses the client of the Contracts Routing integrator. Their credentials are supplied in the local, uncommitted settings file. This repository does not create identity-provider clients or users.
    - When they join the local environment: UI surfaces with a sign-in bypass (the UAP configuration UI) use the bypass; Express Recoveries UI tests sign in with local-credential users that the "seed prerequisites" step (FR-009b) creates under dedicated test lenders; and the Express Recoveries API uses an AWS Cognito machine client.

    In later shared environments, product teams provision the identities and real sign-in applies, and credentials move to a secret store. Third-party and enterprise single-sign-on lenders of Express Recoveries are out of scope.

- **Network access**: in `fis-local`, every product, including Contracts Routing, is reachable from the engineer's machine. The UAP proxy inside `fis-local` can reach the provider simulator, which runs alongside the tests on the engineer's machine. Private-network access to the deployed Contracts Routing endpoint matters only once shared environments and the pipeline are added.
- **UI roles and browsers**: when the UI surfaces join the local environment, UI smoke covers three roles: Express Recoveries lender staff, Express Recoveries administrator, and UAP configuration administrator (through the sign-in bypass). Other roles come with later regression features. UI tests run on one desktop Chromium-based browser at a standard desktop viewport. Cross-browser and mobile coverage are out of scope for the first release.
- **Contract testing**: consumer-driven contract testing between product codebases is a complementary practice outside this repository's scope, as recommended in the research. It may be introduced later in the product repositories.
- **Governance**: amending the project constitution is a prerequisite tracked by FR-033. The current constitution conflicts with this spec in three ways: Principle I forbids UI tests; the rules assume a single product with one credential set; and the rule that unauthenticated rejection cases "MUST NOT be skipped" conflicts with skipping them on bypass surfaces (FR-012a).
- **Behavior and plans**: existing conventions (unique per-run data, explicit cleanup, exact status and error-contract assertions, plan-first test cases) remain in force and extend to all products. Test plans move from `specs/` to sit next to their spec files (FR-031), so `specs/` holds only feature specifications.
