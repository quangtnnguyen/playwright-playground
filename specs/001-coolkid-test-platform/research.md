# Research: CoolKid Multi-Product API & UI Test Platform

**Feature**: [spec.md](./spec.md) | **Date**: 2026-12-17

This document records the pre-specification research the user requested: a survey of the CoolKid products and a comparison of open-source approaches. `/speckit-plan` should extend this file in Phase 0, not replace it.

---

## Part A — CoolKid product landscape

All paths below are relative to `D:\Repos\Fandisentinel\CoolKid\`. Secret values were deliberately not recorded; only variable names are listed.

### A1. Express Recoveries (`express-recoveries`)

- **Purpose**: A platform for lenders to service contracts and run recoveries. It covers contracts, cancellations and refunds, provider quotes, account imports, and communications. Users are lender staff, internal operations and support staff, provider-side users, and admins.
- **Stack**:
    - Legacy custom PHP application (PHP 8.4)
    - Symfony 5.4 REST API
    - Angular 16 single-page application
    - MySQL 8
- **UI**:
    - Local legacy app: `http://localhost:7888` (HTTPS on 4888).
    - Local Angular dev server: `http://localhost:4200`.
    - SPA routes include `/contracts`, `/provider`, `/quote-assignment`, `/dealers`, `/lender`, `/users`, `/cancellation_status`, `/quote-status`, `/daily-account-files`, `/compliance`, `/transmission-status`, `/event-log`, `/quote-files`, `/us-mail`, and `/batch-data-exchange` (`angular/src/app/app-routing.module.ts`).
- **UI auth**: Login depends on the lender's configuration. Options are local credentials, Auth0, or Okta/SAML (`src/Authentication/Model/CCore/LoginModel.php`, `config.php`).
- **API**: Swagger UI is at `/swagger/index.html` and the OpenAPI document at `/openapi`. Gateway specs are in `swagger/api-gateway-swagger.json`. Authentication uses JWT bearer tokens (`api/src/Security/JwtAuthenticator.php`), and the configuration references Cognito and Okta.
- **Relationships**: No direct references to the proxy, Transformer, or Contracts Routing were found in this codebase. Contracts Routing's documentation lists Express Recoveries as a caller.
- **Environments**: dockerdev, dev, test variants, qa-int, uat, prod, and DR. Data is multi-tenant by lender inside one database.
- **Existing tests**: PHPUnit (`test/`, `api/tests`) and Jasmine/Karma for Angular. There is **no browser end-to-end suite**.
- **Local run**: `docker compose -f docker/docker-compose.dev.yml up`.

### A2. UAP Standard Proxy (`fis-common-standard-proxy`)

- **Deployables**:
    - `Standard.Proxy.AWS.ConfigManagementApi`: configuration API built on FastEndpoints and MongoDB, running on Lambda, under `/proxy-configs/v1`.
    - `Standard.Proxy.Api`: proxy runtime built on YARP. It loads its routes from MongoDB.
    - `Standard.Proxy.AppHost`: Aspire host for local runs.
    - `src/proxy-config-ui`: **React + Vite admin UI**, served locally at `http://localhost:5173`.
- **UI workflows**:
    - CRUD for providers, integrators, API configs and versions, provider endpoints, and mappers and snapshots
    - onboarding wizard
    - endpoint validation
    - transformer configuration

    Login uses Auth0 OIDC; setting `VITE_AUTH0_BYPASS=true` skips it for local development.

- **Relationships**: The runtime calls Transformer at `{Transformer:Endpoint}/evaluate/{transformerId}` (`src/Standard.Proxy.Api/Proxy/TransformApiClient.cs`). The UI proxies requests to the configuration API, the runtime, and Transformer (`src/proxy-config-ui/vite.config.ts`).
- **API auth**: JWT bearer tokens with `Authorization:Authority` / `Authorization:Audience`; scopes are checked against the `scope` claim.
- **Existing tests**: xUnit for both .NET hosts, Vitest for the UI, and **Playwright E2E in `src/proxy-config-ui/e2e`**. These E2E tests run in a mocked mode (no backend) and a real mode (Auth0 machine-to-machine).
- **Local ports**: the configuration API uses 5002/5003 and the UI uses 5173. The existing test repository defaults to 5000/5001.

### A3. Transformer (`fis-common-transformer`)

- **Purpose**: UAP's shared transformation layer. It stores named transformer configurations, which are steps written in JQ, and evaluates payloads into normalized JSON or XML.
- **Deployables**: `Transformer.AWS.Api` (Lambda; current) and `Transformer.Api` (Azure Functions; deprecated), both built on `Transformer.Core`. `Transformer.AppHost` is the Aspire host.
- **API** (`/transformers/v1`):
    - CRUD under `/configs`
    - `POST /evaluate/{transformerId}`
    - `POST /xml/parse`

    Scopes are `read:configs` and `write:configs`. Swagger is available only in Development.

- **UI**: none.
- **Data**: MongoDB database `fis-config` with prefix `xtrans` in dev (for example, the `xtranstransformers` collection).
- **Existing tests**: xUnit (`src/Transformer.AWS.Api.Tests`, `src/Transformer.Tests`).

### A4. Contracts Routing (`fis-contracts-routing`)

- **Purpose**: Provider Cancellation Service. It accepts cancellation requests for product contracts and routes them to a provider; TMIS is the only provider so far.
- **Deployables**: a private API Gateway REST API, a cancellation Lambda, a migrations Lambda, and a DynamoDB configuration table. The migrations Lambda is the only writer of configuration.
- **Stack**: Python 3.14, Lambda Powertools, Pydantic 2; pytest with moto.
- **API**: `POST /v1/product-contracts/cancellations`. It requires OAuth2 client-credentials with the `write:contracts:cancel` scope and the header `X-Api-Provider: TMIS`. A correlation ID is echoed back or generated. The contract is `docs/design-openapi/contract-cancellations-routing.yaml`.
- **UI**: none. The local log viewer is developer tooling only.
- **Relationships**:
    - Calls UAP synchronously: token → `/v1/search` → `/v1/cancel/quotes` → `/v1/cancel`. A case is cancelled only if the contract is Active and the refund is at least 1.00.
    - Relevant variable names: `UAP_CLIENT_ID`, `UAP_CLIENT_SECRET`, `UAP_TOKEN_URL`, `UAP_AUDIENCE`, `CR_UAP_BASE_URL`, `CR_UAP_*_PATH`, `CR_UAP_PROXY_CODE`.
    - In the UAP dev overlay (`.env.docker.uap-dev`), the client must match the `auth0Id` of the UAP dev integrator.
    - Express Recoveries and Citadel are documented callers (`docs/design/target-architecture.md`, `docs/design/uap-client.md`).
- **Modes and environments**:
    - The service is currently in stub mode, and production is blocked.
    - Deployment targets are a legacy sandbox in us-east-1 and LZA dev in us-east-2 and us-west-2.
    - The local server is `uv run python scripts/local/server.py` at `127.0.0.1:8080`, backed by moto DynamoDB.
    - `sim.ndjson` is a recording from a local UAP/TMIS simulator on port 5180.
- **Test data caveats**: duplicate-cancel protection is still an open item, and no PII is allowed in fixtures.

### A5. Relationship map (evidence-backed)

```text
Express Recoveries ──(planned; documented, not yet integrated)──▶ Contracts Routing
Contracts Routing ──search/quote/cancel (sync HTTP)──▶ UAP Proxy runtime ──▶ external provider (TMIS)
UAP Proxy runtime ──evaluate/{transformerId}──▶ Transformer
UAP Config UI ──▶ UAP Config API, UAP Proxy runtime, Transformer
UAP Config API ──(stores config read by)──▶ UAP Proxy runtime
```

---

## Part B — Open-source comparison

Star counts and last-commit dates are approximate as of 2026-12-17.

| #   | Project                                                                                                                                                                                                                                                                                                                                                                                                                                         | Stars / recency    | License                                                       | Multi-app support                            | API + UI                                       | Env config                | Auth / session                                         | Tags / selection               | Fit for us                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------- | ------------------------- | ------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| 1   | [microsoft/playwright](https://github.com/microsoft/playwright) (docs patterns: [projects](https://github.com/microsoft/playwright/blob/main/docs/src/test-projects-js.md), [API testing](https://github.com/microsoft/playwright/blob/main/docs/src/api-testing-js.md), [tags](https://github.com/microsoft/playwright/blob/main/docs/src/test-annotations-js.md), [auth](https://github.com/microsoft/playwright/blob/main/docs/src/auth.md)) | ~102.7k / Dec 2026 | Apache-2.0                                                    | Projects, setup dependencies                 | Both supported natively; API can seed UI       | Via config                | Setup projects plus per-role `storageState`            | `--grep` tags and `--project`  | **Foundation.** We already use it, but it does not prescribe a multi-product layout.              |
| 2   | [microsoft/playwright-examples](https://github.com/microsoft/playwright-examples)                                                                                                                                                                                                                                                                                                                                                               | ~140 / Jun 2024    | MIT (root) vs Apache-2.0 (package metadata), **ambiguous**    | No                                           | Scenario folders                               | Not shown                 | Not shown                                              | No                             | Small patterns only (boxed-step page objects)                                                     |
| 3   | [akshayp7/playwright-typescript-playwright-test](https://github.com/akshayp7/playwright-typescript-playwright-test)                                                                                                                                                                                                                                                                                                                             | ~757 / Oct 2026    | MIT                                                           | No (single app)                              | Separate API and functional folders            | Environment-selected URLs | No `storageState`                                      | Tags, Allure, sharded CI       | Good fixture and page-object injection. Its projects lack `testMatch`, which risks cross-running. |
| 4   | [YehorYehorychev/Playwright-UI-API-Framework](https://github.com/YehorYehorychev/Playwright-UI-API-Framework)                                                                                                                                                                                                                                                                                                                                   | ~63 / Feb 2026     | MIT                                                           | No (single app)                              | `tests/api` and `tests/ui`, pages, components  | Per-environment URLs      | API-based browser login (`storageState` commented out) | Centralized tag constants      | **Best concrete reference** for lightweight shared fixtures and tagging                           |
| 5   | [nrwl/angular-template](https://github.com/nrwl/angular-template) (Nx)                                                                                                                                                                                                                                                                                                                                                                          | ~8 / Nov 2026      | MIT in `package.json`, no root LICENSE                        | Yes (monorepo, dependency graph, "affected") | E2E per app                                    | `BASE_URL`                | Not shown                                              | Nx affected and distributed CI | Too much machinery for one QA-owned repo. Revisit only if team ownership splits.                  |
| 6   | [serenity-js/serenity-js-playwright-test-template](https://github.com/serenity-js/serenity-js-playwright-test-template)                                                                                                                                                                                                                                                                                                                         | ~26 / Dec 2026     | Apache-2.0                                                    | Not shown                                    | Blended API and UI with the Screenplay pattern | Per-scenario `baseURL`    | Not shown                                              | Serenity reports               | Powerful domain language but adds an abstraction layer and a learning cost                        |
| 7   | [checkly/playwright-examples](https://github.com/checkly/playwright-examples)                                                                                                                                                                                                                                                                                                                                                                   | ~126 / Jul 2025    | No root license; packages say ISC, **confirm before copying** | No                                           | Separate examples                              | Not shown                 | Setup project plus `storageState`                      | No                             | Reference for `storageState` setup and API schema validation                                      |

Complementary tools for interconnected services:

- **[Pact](https://docs.pact.io/getting_started/how_pact_works)** (consumer-driven contracts) belongs in the consumer and provider product repositories, for example the Python Contracts Routing as consumer and the .NET UAP proxy as provider. It complements live cross-product flows but does not replace them.
- **[openapi-typescript / openapi-fetch](https://openapi-ts.dev/openapi-fetch/)** can generate typed clients from the OpenAPI documents that exist: the Contracts Routing contract YAML, Express Recoveries `/openapi`, UAP FastEndpoints Swagger, and Transformer Swagger (Development only). `openapi-fetch` uses native fetch instead of `APIRequestContext`, so tracing and auth integration need assessment first. Generated types alone (openapi-typescript) fit with the existing clients.
- **BDD layers** (Cucumber or CodeceptJS) were not evaluated in depth. They add a natural-language layer that the current plan-first `TC-x.y` test plans already cover.

---

## Part C — Decisions

### D1. Repository shape

- **Decision**: Keep **one package** and organize it by product × layer, with a separate cross-product area. Use native test-runner "projects" per product × layer, plus setup projects for auth and cross-product projects. Each project gets a disjoint `testMatch` pattern.
- **Rationale**:
    - One QA-owned repository with one dependency set is simplest.
    - The native projects, setup dependencies, and tags already cover per-product selection, auth setup, and filtering. This avoids reinventing those features (candidates 1 and 4).
    - Disjoint `testMatch` avoids the cross-running pitfall seen in candidate 3.
- **Alternatives considered**:
    - **npm workspaces or Nx monorepo** (candidate 5): rejected for now. They pay off when separate teams own separately versioned packages or when dependency-graph CI is needed. Keep them as an exit path.
    - **Tests inside each product repository**: rejected as the only home for these tests, because cross-product flows have no natural owner there. Product repositories keep their own unit, contract, and mocked tests.
    - **Separate test repository per product**: rejected because it duplicates shared infrastructure and fragments cross-product flows.

### D2. Authoring pattern

- **Decision**: Extend the current pattern. Composable fixtures will inject per-product typed API clients and per-product page objects. Shared UI components go in a shared folder only when they are truly shared.
- **Rationale**: This pattern is proven in candidates 3 and 4 and in the official docs, and the team already uses it. It also keeps the existing `@fixtures` and `@helpers/api-requests` conventions.
- **Alternatives considered**: The Screenplay pattern (Serenity/JS) was rejected because of the abstraction and learning cost; it could be revisited if reporting in business language becomes a goal. BDD layers were rejected as redundant with the `TC-x.y` test plans.

### D3. Selection and the relationship map

- **Decision**:
    - Tags: `@api`, `@ui`, `@cross-product`, `@smoke`, and `@<product>`.
    - Projects: one per product × layer.
    - Relationship map: a small, declarative, version-controlled file listing callers, callees, interfaces, prerequisites, and flows. The "impacted by X" selection is computed from the map when `playwright.config.ts` loads and turned into project and grep filters (see Part D, R3).
- **Rationale**: Nx's "affected" works from source-code dependencies inside a monorepo, but our products live in other repositories. A declarative map is the only accurate source of runtime relationships between them, and it doubles as documentation (FR-020).
- **Alternatives considered**: Nx affected (wrong dependency source); hand-maintained npm scripts per combination (does not scale and drifts out of date).

### D4. Identities and sessions

- **Decision**:
    - Use OAuth2 client-credentials tokens per product surface, each with its own client ID, audience, and scopes, cached per worker.
    - Sign browser users in through setup projects that save `storageState` per role and environment to a gitignored folder.
    - Where tests change shared server state, use a separate test account per worker.
- **Rationale**: The products use different identity providers, audiences, and scopes:
    - Transformer: `read:configs` / `write:configs`
    - Contracts Routing: `write:contracts:cancel`
    - Express Recoveries: Auth0 / Okta / Cognito

    The Playwright auth guide recommends setup projects plus `storageState` ([auth.md](https://github.com/microsoft/playwright/blob/main/docs/src/auth.md)).

- **Alternatives considered**: A single shared token, which is today's model, does not fit multiple audiences. Signing in through the UI in every test is slow and flaky.

### D5. Environment configuration

- **Decision**: Use one `TEST_ENV` selector and a validated per-environment map of product surfaces, with optional per-surface overrides. Validation fails fast for selected products only. The first release defines only `local`, which targets the `fis-local` Docker stack where all CoolKid services run together. Dev and uat entries are added later. The suite never manages the lifecycle of `fis-local`; it checks readiness in preflight, and a separate, safe-to-rerun "seed prerequisites" step creates test users, lenders, and flow prerequisites (spec FR-009a/b, clarified 2026-12-17).
- **Rationale**: Satisfies FR-006–FR-009. Validated configuration is the common thread in candidates 3 and 4.
- **Alternatives considered**: A Playwright project per environment was rejected because it multiplies projects (product × layer × environment). The current flat `.env` with one key per service was rejected because it does not scale.

### D6. Cross-product verification strategy

- **Decision**: Run live cross-product flows in this repository. Each flow has a preflight step that checks health and prerequisites, propagates a correlation ID, and reports failures per hop. Consumer-driven contracts (Pact) are recommended to the product teams separately.
- **Rationale**: Contracts catch schema drift cheaply, but only live flows verify the real routing, configuration, and authorization chain between products.

### D7. Resource tracking and cleanup

- **Decision**: Keep the tracker and teardown workflow, but partition it by product, environment, and run or shard, and record the full test identity. Each product registers a cleanup strategy:
    - Mongo scripts for the proxy and Transformer
    - API or SQL cleanup for Express Recoveries
    - verification only for Contracts Routing configuration owned by migrations
- **Rationale**: The current tracker uses one fixed NDJSON file and groups cleanup output by spec basename. This can collide across products or concurrent runs (`utils/resource-tracker.ts`, `global-teardown.ts`).
- **Clarified 2026-12-17**: The cleanup mechanism for every product, including Express Recoveries (MySQL), is generated database cleanup scripts that an engineer runs after a run, the same approach as the current Mongo scripts. This applies to `fis-local` now and carries over unchanged to dev later.

### D9. Provider simulation for cross-product flows (clarified 2026-12-17; revised during planning)

- **Decision**: Use **[WireMock](https://github.com/wiremock/wiremock) 3.x standalone in Docker** (`wiremock/wiremock:3.13.3`; core Apache-2.0, Docker packaging MIT) as the provider (TMIS) simulator. Tests drive it from TypeScript through **[wiremock-captain](https://github.com/wbd-open-source/wiremock-captain)** (4.1.3, MIT, CommonJS, Node ≥ 22.11). A thin typed adapter calls WireMock's admin REST API directly where Captain has gaps.
    - **One shared, long-lived simulator per machine.** It listens on its own HTTPS port (`9443`, separate from the Postman mock's `8443`; spec clarification) with an HTTP admin port on loopback (`9080`). Many Playwright workers and concurrent runs share it through the admin API.
    - Each test registers its own search, quote, and cancel stubs in TypeScript, matched on that test's unique synthetic VIN with a JSON-path body pattern. It deletes them by mapping ID afterwards. It reads and removes only its own journal entries (`POST /__admin/requests/find` and `/remove` with the VIN pattern). Global resets (`clearAll`, `clearAllExceptDefault`, `DELETE /__admin/requests`) are forbidden because the server is shared.
    - The default stubs (token endpoint and a low-priority `501 not scripted` fallback) are also defined in TypeScript. They are upserted with fixed IDs whenever a flow run starts.
    - HTTPS uses `fis-local`'s existing development certificate (`.certs/localhost.pem`, SAN includes `host.docker.internal`). UAP already trusts it through the stack's CA bundle. WireMock needs a PKCS12 keystore, so a one-time `sim:certs` script extracts the key from `tmis-mock-tls.environment.yaml` and converts it in a throwaway `alpine/openssl:3.5.10` container. No local OpenSSL or Java is needed, and the keystore stays gitignored.
    - Lifecycle: the simulator is a detached, long-lived container that no run owns. `npm run sim:up` starts it. The `provider-simulator` setup project (dependency-only) runs one bounded `docker compose up -d --wait` if it is not healthy and `SIM_AUTOSTART` is on. A failure there blocks only the flow projects. A Playwright `webServer` was rejected after review: its start-up failure aborts the whole run, and killing a foreground `docker compose up` on Windows does not stop the container cleanly (R4).
    - The seed step moves UAP's TMIS provider endpoints from `https://host.docker.internal:8443` to `https://host.docker.internal:9443` using `fis-local`'s own `mongo-repoint` tool. `seed:restore` runs it in reverse (R7).
- **Rationale**:
    - The user wants a simulator that is easier to read and maintain than the current Postman-based one, and asked to consider WireMock + WireMock Captain.
    - Playwright's `page.route` / `context.route` only intercept traffic from the browser under test. They cannot intercept calls between servers inside `fis-local`, so a real mock server is required.
    - Planning research ([Part D, R4](#r4-provider-simulator-wiremock-vs-mockttp)) found that mockttp cannot present the existing leaf certificate unchanged; it treats `certPath`/`keyPath` as a signing CA. Each `getRemote()` client also gets its own session and port, so workers cannot share one fixed-port server without a custom control plane. WireMock's shared admin API and request journal fit many workers, concurrent runs, and a future shared dev environment as-is.
- **Alternatives considered** (checked with `gh api` and source on 2026-12-17):

    | Tool                                              | Stars  | License    | Why not chosen                                                                                                                                                                                                                 |
    | ------------------------------------------------- | ------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
    | [mockttp](https://github.com/httptoolkit/mockttp) | ~892   | Apache-2.0 | TypeScript-native, with in-process callbacks. But it would need a TLS-terminating proxy for the existing leaf certificate and a custom cross-process control API for workers. **Originally chosen; replaced during planning.** |
    | [Mockoon](https://github.com/mockoon/mockoon)     | ~8.5k  | MIT        | Driven by a GUI and JSON files, which repeats the "hard to read and maintain" problem and is weak at per-test control                                                                                                          |
    | [Prism](https://github.com/stoplightio/prism)     | ~5.1k  | Apache-2.0 | Generates mocks from OpenAPI. Needs a provider spec and offers little control over contract state for each test.                                                                                                               |
    | [MSW](https://github.com/mswjs/msw)               | ~18.4k | MIT        | Intercepts only within its own process, so it cannot receive calls from UAP inside Docker                                                                                                                                      |
    | [Smocker](https://github.com/smocker-dev/smocker) | ~1.3k  | MIT        | Go server with YAML mocks; not TypeScript-native                                                                                                                                                                               |
    | Postman mock (current)                            | n/a    | n/a        | Hard to read and maintain (user feedback). It keeps port `8443` for the Contracts Routing team's Postman runs.                                                                                                                 |

### D8. Licensing

- **Decision**: Borrow patterns, not code. If code is copied, use only MIT or Apache-2.0 sources and keep attribution; Apache-2.0 sources also require NOTICE and change notes.
- **Rationale**: Candidates 2, 5, and 7 have ambiguous or missing root licenses, so their code should not be copied without review.

The proposed layout that used to close this part is superseded by the concrete structure in [plan.md](./plan.md#project-structure).

---

## Part D — Planning research (Phase 0 of `/speckit-plan`, 2026-12-17)

These items resolve the unknowns listed in the plan's Technical Context. Sources are the `fis-contracts-routing` branch `origin/docker-stack` (last commit 2026-12-16), the product repositories, and upstream documentation. Secret values were not recorded.

### R1. `fis-local` topology and addresses

- **Decision**: The `local` environment maps these surfaces:

    | Surface                        | Address from the engineer's machine                                       | Health / readiness                                        | Auth in `fis-local`                                                   |
    | ------------------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
    | UAP configuration API          | `http://localhost:5002`, prefix `proxy-configs/v1`                        | `GET /proxy-configs/v1/health` → 200, `Status: "Healthy"` | Real Auth0 JWT; `read:configs` / `write:configs`                      |
    | UAP proxy runtime              | `http://localhost:5176`                                                   | `GET /health` → 200                                       | Real Auth0 JWT; caller identified as an integrator by `auth0Id`       |
    | Transformer API                | `http://localhost:5000`, prefix `transformers/v1`                         | `GET /transformers/v1/health` → 200                       | Real Auth0 JWT; `read:configs` / `write:configs`                      |
    | Contracts Routing API          | `http://localhost:8080`                                                   | `GET /__local/config` → 200 after `cr-migrations`         | `STAGE=local`: any bearer accepted, missing bearer → 401 (**bypass**) |
    | MongoDB (cleanup scripts only) | `mongodb://localhost:27018/?directConnection=true`, database `fis-config` | n/a                                                       | none                                                                  |

- **Evidence**: `compose.yaml` and `docs/local-docker.md` ("What runs where", "Verified on 2026-12-03"). The health endpoints are `HealthCheckEndpoint.cs` in the proxy's config API and runtime and in the transformer's AWS API. `/__local/config` is in `scripts/local/server.py` (`config_summary`: keys and revision only, no values).
- **Facts that shape the design**:
    - `cr-api` defaults to **stub** mode. Flow mode needs `CR_CANCELLATION_MODE=flow` and the contracts-routing integrator's client in `.env.docker`. In stub mode every valid request answers `outcome: error`, `reasonCode: STUB_RESPONSE`, which the flow uses to report "skipped: stub mode".
    - `cr-api` takes one Auth0 token and replays it until it expires, to limit Auth0 quota use.
    - The proxy uses in-memory MassTransit (`docker/appsettings/proxy-api.json`), so it does not see configuration-API changes until `docker compose restart uap-proxy`. The seed step reports this as a manual action after it repoints endpoints.
    - The proxy only calls HTTPS providers and validates TLS. It trusts `.certs/localhost.pem` (SAN: `localhost`, `host.docker.internal`, `127.0.0.1`, `::1`) through `SSL_CERT_FILE`, and reaches host services as `host.docker.internal` (`extra_hosts: host-gateway`).
    - **Known gap**: the proxy image on `docker-stack` lacks fix `a2a9a32c` (header lookup ignoring case), so header-derived TMIS parameters (brand, tenant, channel) can arrive empty. Simulator stubs therefore match on the VIN in the body only, and tests do not assert those headers.
    - The Transformer's collection prefix in `fis-local` is `xtrans` (`docker/appsettings/transformer.json`). UAP collections have no prefix.
- **Alternatives considered**: Including Express Recoveries' own compose stack and the UAP UI's Vite server in `local` was rejected by the user (defer them until they join `fis-local`).

### R2. Surfaces outside `fis-local` (deferred)

- **Decision**: Express Recoveries (business API, modern web app, legacy pages) and the UAP configuration UI are registered with `available: false` for `local`. No projects or tests are generated for unavailable surfaces. The UI-layer machinery (UI projects, role-session setup, bypass handling, page-model fixtures) is built. Platform self-checks validate it against a synthetic environment where those surfaces are available.
- **Findings carried forward for the follow-up features**:
    - **UAP UI**: `VITE_AUTH0_BYPASS=true` signs in a mock "Dev User" (`dev@local`) and sends **no `Authorization` header**. The Vite dev proxy targets are hardcoded to native ports (`https://localhost:5003`, `:5001`, `:44394`); `VITE_API_BASE_URL`, `VITE_TRANSFORMER_BASE_URL`, and `VITE_PROXY_BASE_URL` override them. Bypass mode therefore cannot work against a configuration API that validates real tokens. When the UI joins, either the local configuration API needs a matching bypass, or the UI runs in its real mode (`VITE_AUTH0_E2E` with an injected M2M token, as in its own `e2e/setup/auth.setup.ts`). Stable selectors exist (`data-testid="provider-row"`, `add-provider-btn`, an accessible `Edit {name}` button).
    - **Express Recoveries API**: validates Cognito RS256 JWTs (`api/src/Security/JwtAuthenticator.php`, `COGNITO_ISSUER` JWKS) and derives roles from `scope` (`ERWEBAPI`, `ErExternalApi`). `^/er-api/health` and `/openapi` are public. A missing token returns 401 `{"message":"Authentication Required"}`. No API for creating lenders or users was found, and passwords use bcrypt. Login posts to `/app/authentication/password`. Local ports from `docker/docker-compose.dev.yml`: legacy app 7888/4888, API 8777/4777, Angular 4200, MySQL 3306.

### R3. Selection, validation, and preflight with Playwright 1.66

- **Decision**:
    - `playwright.config.ts` generates projects from the product registry and the selected environment:
        - `<product>-api` and `<product>-ui` (only for available surfaces);
        - `cross-product`;
        - dependency-only setup projects (`default: false`): `<product>-preflight`, `<product>-ui-session`, and `provider-simulator`;
        - `seed` and `platform` (`default: false`).

        Project generation depends only on environment variables, so the runner and every worker that reloads the config resolve the same set. Config loading prints nothing; the summary reporter prints the notices once.

    - The selection variables `TEST_PRODUCTS`, `TEST_LAYERS`, `TEST_PURPOSE`, and `TEST_IMPACTED_BY` are resolved in the config into the project list plus per-project `grep`, so `--list` shows the exact selection (SC-002, SC-011) and the native `--project` and `--grep` flags still work.
    - `globalSetup` reads `config.filteredProjects` (added in v1.64) together with their dependencies, and validates the settings each project declares in `metadata.requires`. It throws before any test runs (FR-008).
        - `filteredProjects` reflects project-name filtering only, not grep or path filters. The validation unit is therefore the **project**: native `--grep` without `--project` or `TEST_PRODUCTS` still validates every product in the remaining projects. This errs on the strict side and is documented.
        - `globalSetup` also refuses an unknown environment, legacy URL keys, non-loopback addresses in `local`, and bypass declared outside `local` (FR-012a).
    - Each `<product>-preflight` setup project checks the health of the product's available surfaces. If it fails, Playwright does not dispatch that product's projects, nor `cross-product` when the product is in an eligible flow. The summary reporter takes an inventory of the tests in `onBegin`, and classifies tests with no result as **blocked** when a named setup failure in their dependency chain explains them. Other products continue (FR-037).
    - Cross-product flows also run in-test checks for prerequisites and the live route (`liveRouteProbe`). Each adds a `blocked` annotation before `test.skip(true, reason)` (FR-023).

- **Rationale**: These are native mechanisms: project dependencies, `filteredProjects`, `testProject.default`, per-project `grep`, `--list`, and `--pass-with-no-tests`. They need no wrapper CLI or extra runtime.
- **Alternatives considered**: A wrapper CLI run with `tsx` (an extra dependency, and raw `npx playwright test` bypasses it). Validation in `globalSetup` only (cannot block a single product). One environment per Playwright project (multiplies projects).

### R4. Provider simulator: WireMock vs mockttp

- **mockttp 4.7.0** (Apache-2.0, CommonJS, Node ≥ 20):
    - `https: { certPath, keyPath }` is treated as a signing CA: it mints new leaf certificates per SNI and does not serve the supplied leaf as it is ([http-combo-server.ts L177–179, L214–254](https://github.com/httptoolkit/mockttp/blob/fca5f1beb9ff7259b6b5e99e8de47a48cc7bd8ca/src/server/http-combo-server.ts#L177-L179)).
    - Each `getRemote().start()` creates its own session and server, so a second client on the same port fails with `EADDRINUSE` ([admin-server.ts L236–248](https://github.com/httptoolkit/mockttp/blob/fca5f1beb9ff7259b6b5e99e8de47a48cc7bd8ca/src/admin/admin-server.ts#L236-L248), [remote-client.spec.ts L592–597](https://github.com/httptoolkit/mockttp/blob/fca5f1beb9ff7259b6b5e99e8de47a48cc7bd8ca/test/integration/remote-client.spec.ts#L592-L597)).
- **WireMock 3.13.3** (`wiremock/wiremock` image):
    - HTTPS needs a PKCS12 or JKS keystore (`--https-port`, `--https-keystore`, `--keystore-type PKCS12`, `--keystore-password`, `--key-manager-password`). HTTP and HTTPS run together.
    - `GET /__admin/health` reports readiness, and `--max-request-journal-entries` caps the journal.
    - Stub priority enables a fallback, and `POST /__admin/requests/find` and `/__admin/requests/remove` filter the journal by request pattern ([CLI options](https://wiremock.org/docs/standalone/java-jar/#command-line-options), [journal](https://wiremock.org/docs/verifying/#removing-items-from-the-journal), [priority](https://wiremock.org/docs/stubbing/#stub-priority)).
    - **Security**: the admin API is also served on the HTTPS listener.
- **wiremock-captain 4.1.3** (MIT, 2025-11-06, CommonJS, Node ≥ 22.11):
    - `new WireMock(baseUrl)`; `register(request, response, { stubPriority, requestBodyFeature: MatchesJsonPath, ... })` returns the mapping ID, and `deleteMapping(id)` removes it.
    - `getRequestsForAPI(method, url)` downloads the whole journal and filters it on the client.
    - **Gaps**: one body pattern per stub; no server-side journal query or removal; no admin auth header; `register()` does not check `response.ok`; `clearAll()` and `clearAllExceptDefault()` wipe shared state ([WireMock.ts](https://github.com/wbd-open-source/wiremock-captain/blob/84ceaf304dec082a1581c24bc703aeb1b95b12b0/src/WireMock.ts#L33-L119)).
- **Decision**: WireMock in Docker plus Captain, behind a `ProviderSimulator` adapter ([contracts/provider-simulator.md](./contracts/provider-simulator.md)):
    - Captain handles registration and deletion.
    - The adapter makes checked admin REST calls for multi-pattern stubs (search matches VIN **and** `coreSystems`), journal find and remove by VIN, and the idempotent import of default stubs (`POST /__admin/mappings/import` with `duplicatePolicy: OVERWRITE`).
    - The adapter never exposes global reset calls.
- **Lifecycle**:
    - The simulator is a detached container owned by the Docker engine, never by a run. `npm run sim:up` / `sim:down` manage it.
    - The dependency-only `provider-simulator` setup project checks health. If the simulator is down and `SIM_AUTOSTART` is on, the project runs one bounded `docker compose up -d --wait --wait-timeout 90`, then upserts the default stubs. If that fails, only the projects that depend on it are blocked.
    - **Rejected: a project-level `webServer`** (available since v1.66). A design review found two problems: a `webServer` start-up failure aborts the whole run before test discovery (contrary to FR-037), and Playwright force-kills a foreground `docker compose up` on Windows without running `compose down`, leaving inconsistent state.
- **TLS material**:
    - `npm run sim:certs` reads `${FIS_LOCAL_DIR}/.certs/localhost.pem` and the `tlsKeyPem` value in `tmis-mock-tls.environment.yaml` (a single-line PEM with escaped `\n`, written by `make-mock-tls-env.sh`).
    - It writes the key to a temporary file and runs `alpine/openssl:3.5.10 pkcs12 -export` in a throwaway container.
    - It produces the gitignored `simulator/certs/tmis-sim.p12`, then deletes the temporary key.
- **Network exposure**: the HTTPS port must be reachable through Docker's host gateway, so it binds all interfaces by default (as the Postman mock does). The admin HTTP port binds to `127.0.0.1`. Admin authentication is required before the simulator is ever deployed to a shared environment.

### R5. TMIS simulator contract (what UAP forwards to the provider)

- **Routes**:
    - `POST /tmis-token`: form-encoded or JSON `client_id=mock-client`, `client_secret=mock-secret` → `200 {"token_type":"Bearer","expires_in":3600,"access_token":"mock-tmis-token","scope":"API_Accesstoken"}`. The live UAP configuration uses JSON.
    - `POST /tmis-search`: matched on `vin` and `coreSystems` (`""` first pass, `"Y"` second pass).
    - `POST /tmis-quote` and `POST /tmis-cancel`: matched on `vin`.
    - Unscripted requests → `501 not scripted`.
- **Sources**: `fis-contracts-routing/specs/003-tmis-e2e-postman/contracts/tmis-mock.md` and `case-catalogue.md`; `postman/mocks/tmis/default.js` (docker-stack).
- **Behaviour that matters**:
    - The UAP proxy caches the provider token for 30 minutes, keyed by the endpoint's auth configuration (`AuthorizationProvider.cs`), so the token stub always returns the same value.
    - TMIS HTTP statuses 400, 401, 408, 429, 500, and 503 pass through UAP (500 on a quote).
    - Contracts Routing matches agreements on:
        - sale date within 14 days;
        - retail price within 75.00;
        - product mapping (TMIS `VSA` → `VSC`, `TWL`/`TWP` → `TW`, `EWU` → `EWT`);
        - customer name as a tiebreak.

        It quotes only Active contracts and cancels only when the refund is at least 1.00.

- **Scenario → expected Contracts Routing answer**:

    | Scenario              | Provider replies                                                                                         | `outcome` / `reasonCode` / `cancelCallStatus` / `retryable`      |
    | --------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
    | Active, refund ≥ 1.00 | search Active `VSA`; quote `totalCustomerRefund: 100.0`; cancel `coreProductsResponse.status: "Success"` | `cancelled` / `CANCEL_CASE_CREATED` / `sent_succeeded` / `false` |
    | Not Active            | search `status: "Expired"` with expiry after cancellation; quote succeeds                                | `not_cancelled` / `STATUS_NOT_ACTIVE` / `not_sent` / `false`     |
    | Refund below 1.00     | search Active; quote `totalCustomerRefund: 0.99`                                                         | `not_cancelled` / `REFUND_BELOW_MINIMUM` / `not_sent` / `false`  |
    | Provider error        | search HTTP 503 with an `errors[]` body                                                                  | `retry_later` / `PROVIDER_TEMPORARY_ERROR` / `not_sent` / `true` |

- **Flow request**: `POST /v1/product-contracts/cancellations` with `X-Api-Provider: TMIS`, `X-Correlation-ID`, and any bearer token. The body uses the migration-seeded `providerId` `14868882622884533813` and `lenderId` `28894464156139754` (`Migration_20261120_SeedTmis`). The VIN only needs `minLength: 1` (OpenAPI), so synthetic unique VINs are valid.

### R6. Identities and tokens in `fis-local`

- **Decision**: One client-credentials token manager, cached per identity and worker and shared across the run, refreshed shortly before expiry. It sends a JSON body to Auth0; a form body for Cognito comes later. The identities are:

    | Identity                           | Provider         | Used on                                                                                                                                                         | Settings                                                                                                                                          |
    | ---------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `uap-config-admin`                 | Auth0 dev tenant | UAP configuration API                                                                                                                                           | `UAP_CONFIG_CLIENT_ID`, `UAP_CONFIG_CLIENT_SECRET` (legacy fallback: `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`)                                      |
    | `transformer-admin`                | Auth0 dev tenant | Transformer API                                                                                                                                                 | `TRANSFORMER_CLIENT_ID`, `TRANSFORMER_CLIENT_SECRET` (legacy fallback: `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`)                                    |
    | `uap-config-reader`                | Auth0 dev tenant | UAP configuration API, `read:configs` only. It lets the three migrated 403 "lacks `write:configs`" cases run instead of being skipped (constitution, Security). | `UAP_CONFIG_READER_CLIENT_ID`, `UAP_CONFIG_READER_CLIENT_SECRET` (no fallback)                                                                    |
    | `uap-integrator-contracts-routing` | Auth0 dev tenant | UAP proxy runtime                                                                                                                                               | `UAP_INTEGRATOR_CLIENT_ID`, `UAP_INTEGRATOR_CLIENT_SECRET`. This must be the client whose ID equals the contracts-routing integrator's `auth0Id`. |
    | (bypass)                           | none             | Contracts Routing API                                                                                                                                           | none; sends `Bearer local`                                                                                                                        |

    The Auth0 provider settings are `AUTH0_TOKEN_URL` and `AUTH0_AUDIENCE`, with legacy fallbacks `AUTH_URL` and `AUTH_AUDIENCE`.

- **Quota-safe update (2026-12-18)**: [Auth0 recommends reusing access tokens until expiry](https://auth0.com/docs/secure/tokens/token-best-practices). [MSAL Node](https://github.com/AzureAD/microsoft-authentication-library-for-js/blob/dev/lib/msal-node/docs/caching.md) ([MIT](https://github.com/AzureAD/microsoft-authentication-library-for-js/blob/dev/LICENSE)) provides in-memory caching and recommends encryption for persisted caches; its persistence extensions add provider-specific dependencies. [openid-client](https://github.com/panva/openid-client/blob/main/docs/functions/clientCredentialsGrant.md) ([MIT](https://github.com/panva/openid-client/blob/main/LICENSE.md)) implements the grant but does not itself solve cross-worker reuse. The chosen native Playwright global-setup broker keeps tokens only in memory for one run, shares them across workers, and throttles failed acquisitions. Independent runs still acquire their own tokens; cross-run persistent caching would require a separately reviewed secure-storage design.

- **Legacy URL keys are refused, not mapped.** An old `.env` written for native ports has `BASE_URL=http://localhost:5000` (the config API natively), but `:5000` is the Transformer in `fis-local`. Silently honoring the key would misroute the migrated suites. `globalSetup` refuses the run and names the replacement key. Credential aliases are kept because they cannot misroute.
- **Rationale**: FR-010 requires per-surface credentials, and legacy credential fallbacks are declared explicitly in the identity registry, so sharing is never implicit. FR-003 parity is measured before and after the migration against **identical targets and identities**: the same `fis-local` addresses, with the URL keys renamed.
- **Known limitation in `fis-local`**: the migrated `delete-provider` section 8 ("Proxy routing rejection") creates routes during the test, but the `fis-local` proxy reloads configuration only on restart. Its 404 can therefore pass for the wrong reason, because the route was never loaded. The migration keeps the case unchanged (FR-003) and flags it in its plan. A positive routing control (or a reload-capable environment) is a follow-up, not part of this feature.

### R7. Environment prerequisites and the seed step

**Implementation finding:** The old simulator origin is also used by three non-TMIS fault endpoints. The broad `mongo-repoint` tool would alter them, so the seed step uses a no-dependencies MongoDB backup followed by an ID-scoped update that requires each selected endpoint to belong exclusively to TMIS. The proxy still requires a manual restart.

| ID  | Prerequisite                                                                                                      | Owner                                         | Verification                                                                                                        | Seed action                                                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Contracts Routing TMIS configuration (provider `14868882622884533813`, lender `28894464156139754`, link)          | `cr-migrations`                               | `GET :8080/__local/config` lists the keys                                                                           | Manual: `docker compose run --rm cr-migrations`                                                                                                                                                                                                                                                            |
| P2  | UAP integrator `contracts-routing` with `auth0Id` = `UAP_INTEGRATOR_CLIENT_ID`, allowed provider `TMIS`           | TMIS onboarding                               | Configuration API integrators list                                                                                  | Create through the configuration API if missing; `seed:restore` deletes only the integrators this step created                                                                                                                                                                                             |
| P3  | UAP provider `TMIS` with search, quote, and cancel endpoints and its transformers and mappers                     | `uap-migrations` + TMIS onboarding collection | Configuration API provider endpoints; transformer configs                                                           | Manual: run the onboarding (documented)                                                                                                                                                                                                                                                                    |
| P4  | TMIS endpoints and token URL point at `https://host.docker.internal:9443`, **and the running proxy routes to it** | this repository                               | Configuration API (URLs only); at test time, `liveRouteProbe()` through the proxy runtime and the simulator journal | Back up using `mongo-backup --no-deps`, record prior origins, and apply guarded updates only to exclusively TMIS endpoints. `seed:restore` restores verified recorded origins; absent or incomplete state requires manual backup review. Then manually restart `uap-proxy`. No `fieldValues` are replayed. |
| P5  | Provider simulator healthy, default stubs present                                                                 | this repository                               | `GET :9080/__admin/health`; mapping IDs                                                                             | `sim:up` or the bounded bootstrap in `provider-simulator`; defaults upserted                                                                                                                                                                                                                               |
| P6  | Contracts Routing in flow mode                                                                                    | `.env.docker`                                 | First flow response is not `STUB_RESPONSE`                                                                          | Manual: set `CR_CANCELLATION_MODE=flow`, restart `cr-api`                                                                                                                                                                                                                                                  |

### R8. Resource tracking and cleanup layout

- **Decision**:
    - `TEST_RUN_ID` is always generated internally while the config first loads in the runner process. It is assigned to `process.env` before workers fork, and reused when a worker reloads the config. It cannot be supplied externally; the optional `TEST_RUN_LABEL` serves external correlation.
    - Every artifact path includes the run ID (`outputDir: test-results/<runId>`, `playwright-report/<runId>`), because Playwright clears `outputDir` when a run starts and concurrent runs would otherwise erase each other's artifacts.
    - Tracked resources are appended to `.test-runs/<runId>/resources.ndjson`. Each line is a small atomic append, so one file per run is safe across workers.
    - `globalTeardown` writes one script per product and environment: `db-cleanup-scripts/<env>/<product>/<yyyy-mm-dd>-<runId>.js` (mongosh). Each script takes its collection prefix and connection hint from the environment map (`local`: UAP prefix `''`, Transformer prefix `xtrans`, `mongodb://localhost:27018/?directConnection=true`).
    - Records are append-only `created` and `cleaned` events carrying product, environment, run, resource type, ID, optional parent, description, label, test title, and creation time. **Every successful creation is recorded**, including resources the suite deletes itself and raw creates done by the request under test (FR-027). Scripts cover only resources still needing cleanup.
- **Rationale**: Runs can no longer collide (FR-028, SC-010), and no hand-edited `COLLECTION_PREFIX` remains.
- **Alternative**: keeping per-spec, per-day merged scripts. Rejected because two concurrent runs could write the same file.

### R9. Test plan location

- **Decision**: `<suite>.plan.md` next to `<suite>.spec.ts` (user answer). The four existing plans move from `specs/` with their content unchanged, and `specs/` keeps only Spec Kit feature folders. Principle II is amended to match.

### R10. Correlation and per-hop failure reporting

- **Decision**:
    - A test-scoped `correlationId` fixture produces `pwt-<runId>-<testIdHash>`. It is sent as `X-Correlation-ID` to Contracts Routing.
    - Contracts Routing echoes `correlationId` and forwards the header to UAP (`src/contracts_routing/uap/client.py` L126, L191). UAP keeps an incoming `X-Correlation-ID` (`CorrelationIdMiddleware.cs`), and YARP forwards request headers.
    - The live simulator journal confirmed `x-upstream-trace-id` carries the ID at the provider hop; the flow asserts that exact header.
    - On failure, the flow attaches:
        - the Contracts Routing response;
        - `GET /__local/logs?correlationId=<id>`;
        - the simulator journal for the VIN.

        It names the failing hop from the `reasonCode` family and the journal (no provider calls → `contracts-routing → uap-standard-proxy`; provider errors → `uap-standard-proxy → tmis-provider`).

### R11. Constitution amendment inputs (blocking, FR-033)

These changes require a MAJOR bump to v2.0.0:

- **Principle I**: allow UI and cross-product tests; allow simulating external dependencies only; move host resolution from `utils/config.ts` to `config/`.
- **Principle II**: plans next to specs (`<suite>.plan.md`).
- **Principle III**: declared environment prerequisites verified by preflight; per-run, per-product cleanup layout.
- **Principle IV**: new aliases (`@config`, `@shared/*`, `@products/*`, `@simulator/*`, `@relationships`); typed clients per product.
- **Security**:
    - per-identity client credentials instead of one token;
    - `requireIdentity()` replaces `hasToken()`;
    - 401/403 cases are skipped only on bypass surfaces in `local`, and the skip count is reported;
    - the `COLLECTION_PREFIX` rule becomes environment-driven;
    - the simulator keystore and saved sessions are gitignored secrets.
- **Gates**: add `npm run test:platform`.

`AGENTS.md` is updated in the same change.

### R12. New dependencies

| Dependency                 | Kind                               | License                  | Justification                                              |
| -------------------------- | ---------------------------------- | ------------------------ | ---------------------------------------------------------- |
| `wiremock-captain` ^4.1.3  | npm devDependency                  | MIT                      | User-requested typed client for the WireMock simulator     |
| `wiremock/wiremock:3.13.3` | Docker image (not npm)             | Apache-2.0 / MIT         | Provider simulator (FR-025a)                               |
| `node:24.21.0-alpine`      | Docker image (not npm), pinned     | MIT and bundled licenses | Credential-filtering simulator gateway (FR-013)            |
| `alpine/openssl:3.5.10`    | Docker image, one-time use, pinned | Apache-2.0 (OpenSSL 3)   | PEM → PKCS12 conversion without installing OpenSSL or Java |

Configuration validation, the relationship map, and impact selection are plain TypeScript, and Node 24 plus Playwright's loader run them.

### R13. Simulator credential boundary

- **[WireMock](https://github.com/wiremock/wiremock)** (Apache-2.0) supports [request filters](https://wiremock.org/docs/extensibility/filtering-requests/), but a custom filter requires maintaining and building a Java extension. Its [request journal](https://wiremock.org/docs/configuration/#request-journal) is required for verification and otherwise records requests.
- **[Node.js](https://github.com/nodejs/node)** ([MIT and bundled licenses](https://github.com/nodejs/node/blob/main/LICENSE)) is already the platform runtime. A small gateway can validate mock token requests in memory, forward sanitized evidence, and keep WireMock's admin API off the public HTTPS listener; it adds one pinned container and an upgrade step for existing simulators.
- **[Caddy](https://github.com/caddyserver/caddy)** (Apache-2.0) provides a maintained reverse proxy, but the JSON/form credential boundary would still require custom request-body handling. The Node gateway avoids a separate plugin build while keeping WireMock and its VIN-scoped journal.

### Resolved unknowns

| Technical Context unknown                                    | Resolution                                                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `fis-local` services, ports, and health                      | R1                                                                                                                    |
| Express Recoveries and UAP UI journeys, identities, and seed | Deferred with the surfaces (R2)                                                                                       |
| How `globalSetup` knows the selection                        | `filteredProjects` (R3)                                                                                               |
| Simulator technology, TLS, and lifecycle                     | WireMock + Captain, PKCS12 from existing certificates, detached container with a bounded setup bootstrap (R4, D9)     |
| TMIS reply shapes and flow request                           | R5                                                                                                                    |
| Identity mapping                                             | R6                                                                                                                    |
| How the seed step writes UAP configuration                   | Integrator through the configuration API; endpoint origin through `fis-local`'s `mongo-repoint` tool, reversible (R7) |
| Cleanup partitioning                                         | R8                                                                                                                    |
| Test plan location                                           | R9                                                                                                                    |
| Correlation header at the provider hop                       | Pinned on the first implementation run (R10); a planned verification task, not a blocker                              |
