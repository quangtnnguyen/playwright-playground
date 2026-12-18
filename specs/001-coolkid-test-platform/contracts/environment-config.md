# Contract: Environment & Identity Configuration

**Consumers**: contributors (`.env`), future pipeline (environment variables or a secret store), `config/`, `global-setup.ts`. **Requirements**: FR-006–FR-009, FR-010–FR-013, FR-035, SC-003.

All settings come from environment variables. `.env` is loaded quietly through `dotenv` and is gitignored. Every variable below MUST appear in `.env.example` with a comment (Security constraint). Precedence: shell environment → `.env` → environment-file default. Legacy names are accepted **only for credentials** (see below).

## Environment and run identity

| Variable         | Default              | Effect                                                                                                                                                                                                                                                          |
| ---------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_ENV`       | `local`              | Selects `config/environments/<id>.ts`. Only `local` exists in this release. Unknown → run refused before any test: `Unknown TEST_ENV "<v>". Known: local`.                                                                                                      |
| `TEST_RUN_ID`    | **always generated** | `<yyyymmdd-hhmmss>-<6 hex>`, generated when the config first loads in the runner process. It is assigned to `process.env` before workers fork, so workers reuse it on reload. It cannot be supplied externally, which keeps concurrent runs from sharing paths. |
| `TEST_RUN_LABEL` | empty                | Optional free-text label (for example a pipeline build number). It is recorded in the summary and never used in paths.                                                                                                                                          |

## Surface address overrides (FR-007)

| Variable                    | Surface                                                              |
| --------------------------- | -------------------------------------------------------------------- |
| `UAP_CONFIG_API_URL`        | `uap-standard-proxy.config-api` (default `http://localhost:5002`)    |
| `UAP_CONFIG_API_BASE_PATH`  | config API route prefix (default `proxy-configs/v1`)                 |
| `UAP_PROXY_RUNTIME_URL`     | `uap-standard-proxy.proxy-runtime` (default `http://localhost:5176`) |
| `TRANSFORMER_API_URL`       | `transformer.api` (default `http://localhost:5000`)                  |
| `CONTRACTS_ROUTING_API_URL` | `contracts-routing.api` (default `http://localhost:8080`)            |

Rules:

- An override affects only its surface.
- Overriding an unavailable surface does **not** make it available. Availability is part of the environment file, so a surface joins `local` with a reviewed change.
- **`local` is loopback-only**: every resolved surface URL must have host `localhost`, `127.0.0.1`, or `::1`, otherwise the run is refused. This covers services run from an IDE, while a `local` run can never write to a shared deployment (FR-009).
- **Legacy URL keys are not read.** If `BASE_URL`, `PROXY_BASE_URL`, `TRANSFORMER_BASE_URL`, or `CONFIG_API_BASE_PATH` is set, the run is refused with `Legacy setting <KEY> is no longer read; use <NEW_KEY> (see .env.example)`. This prevents an old `.env` written for native ports (where the config API used `:5000`) from silently pointing at the wrong `fis-local` service, because `:5000` is the Transformer there.

## Identity provider and identities (FR-010)

| Variable                                                         | Used by                                                                                                                                             | Legacy alias (credentials only)        |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `AUTH0_TOKEN_URL`                                                | provider `auth0-dev`                                                                                                                                | `AUTH_URL`                             |
| `AUTH0_AUDIENCE`                                                 | provider `auth0-dev`                                                                                                                                | `AUTH_AUDIENCE`                        |
| `UAP_CONFIG_CLIENT_ID`, `UAP_CONFIG_CLIENT_SECRET`               | identity `uap-config-admin` → UAP configuration API (`read:configs`, `write:configs`)                                                               | `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET` |
| `TRANSFORMER_CLIENT_ID`, `TRANSFORMER_CLIENT_SECRET`             | identity `transformer-admin` → Transformer API (`read:configs`, `write:configs`)                                                                    | `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET` |
| `UAP_CONFIG_READER_CLIENT_ID`, `UAP_CONFIG_READER_CLIENT_SECRET` | identity `uap-config-reader` → UAP configuration API (`read:configs` only). The real-auth 403 cases are blocked when this identity is unset.        | —                                      |
| `UAP_INTEGRATOR_CLIENT_ID`, `UAP_INTEGRATOR_CLIENT_SECRET`       | identity `uap-integrator-contracts-routing` → UAP proxy runtime. MUST be the client whose ID equals the `contracts-routing` integrator's `auth0Id`. | —                                      |

The legacy aliases are declared explicitly per identity, so sharing is never implicit. Contracts Routing in `local` is a bypass surface: it needs no identity and sends `Authorization: Bearer local`.

The configuration API declares `uap-config-reader` as an alternative for authorization cases. The proxy runtime declares `uap-config-admin` as an alternative only for the two migrated routing cases that retained that identity for parity; its primary identity remains `uap-integrator-contracts-routing`. Surface contexts reject identities not declared for the surface.

**Token request**: `POST <tokenUrl>`, body `{ client_id, client_secret, audience, grant_type: "client_credentials" }` (JSON for Auth0). An in-memory broker shares tokens across workers within a run, and each worker caches its token per identity and credential configuration. Concurrent acquisitions are coalesced; tokens refresh shortly before expiry. Failed acquisitions are throttled for 30 seconds per identity and configuration. Independent runs do not share tokens. A non-2xx response throws `Token request for <identity> failed (<status>)`, without the response body.

## Simulator and `fis-local` paths (FR-025a)

| Variable                                       | Default                                                                 | Meaning                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SIM_ADMIN_URL`                                | `http://localhost:9080`                                                 | WireMock admin API and HTTP listener, bound to loopback                                                                                                                                                                                                                                         |
| `SIM_HTTPS_PORT`                               | `9443`                                                                  | Published HTTPS port                                                                                                                                                                                                                                                                            |
| `SIM_HTTPS_BIND`                               | `0.0.0.0`                                                               | Host bind for HTTPS. It must be reachable through Docker's host gateway.                                                                                                                                                                                                                        |
| `SIM_PROVIDER_BASE_URL`                        | `https://host.docker.internal:9443`                                     | Simulator origin **as seen from `fis-local`**. It must be HTTPS.                                                                                                                                                                                                                                |
| `SIM_REPOINT_FROM`                             | `https://host.docker.internal:8443`                                     | Origin the seed step moves away from (the Postman mock)                                                                                                                                                                                                                                         |
| `SIM_AUTOSTART`                                | `true`                                                                  | If `true`, the `provider-simulator` setup project may run `docker compose up -d --wait` once (bounded) when the simulator is not healthy                                                                                                                                                        |
| `SIM_KEYSTORE_PASSWORD`                        | none (needed by `sim:certs` and whenever the simulator must be started) | Local-only password of `simulator/certs/tmis-sim.p12`. A run does **not** require it up front: if the `provider-simulator` setup must start the simulator and the password is unset, it reports `blocked by provider-simulator: SIM_KEYSTORE_PASSWORD not set (needed to start the simulator)`. |
| `FIS_LOCAL_DIR`                                | none                                                                    | Root of the `fis-contracts-routing` checkout on the `docker-stack` branch. It is used by `sim:certs` (`<dir>/.certs`) and, when set, lets the seed step run the stack's `mongo-repoint` tool.                                                                                                   |
| `TMIS_SIM_CLIENT_ID`, `TMIS_SIM_CLIENT_SECRET` | `mock-client`, `mock-secret`                                            | The pair the token stub accepts. These are mock values matching UAP's stored TMIS auth fields, not credentials.                                                                                                                                                                                 |

## Seed

| Variable    | Default | Values                                                                      |
| ----------- | ------- | --------------------------------------------------------------------------- |
| `SEED_MODE` | `apply` | `apply` \| `restore` (see [seed-prerequisites.md](./seed-prerequisites.md)) |

## Validation (in `global-setup.ts`, before any test)

**Granularity is the project.** Each generated project declares its required settings:

| Project                          | Requires                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `<product>-api` / `<product>-ui` | the addresses of available surfaces in the selected layers and any selected flow prerequisites                             |
| `cross-product`                  | the addresses of every surface in each eligible flow and its declared prerequisites, plus the `SIM_*` settings             |
| `provider-simulator`             | `SIM_ADMIN_URL`, `SIM_PROVIDER_BASE_URL` (`SIM_KEYSTORE_PASSWORD` is checked only when a start is needed)                  |
| `seed`                           | the configuration API address, the Contracts Routing address, `SIM_ADMIN_URL`, `SIM_PROVIDER_BASE_URL`, `SIM_REPOINT_FROM` |

`global-setup.ts` validates the union of requirements for `config.filteredProjects` and their dependencies. Narrowing further with native `--grep` or a file path keeps the project-level requirement; use `TEST_PRODUCTS` or `--project` to avoid requiring unrelated products.

The run is refused before any test executes on:

1. an unknown `TEST_ENV`;
2. a legacy URL key that is set;
3. a non-loopback surface URL in `local`;
4. `authMode: 'bypass'` declared outside `local`: `Bypass sign-in is only allowed in local: <surface> in <env>`;
5. a missing required setting: `Missing setting for <project> (<product>): <VAR>`;
6. invalid simulator settings, for example `SIM_PROVIDER_BASE_URL` is not HTTPS;
7. an environment with `allowsDataChanges: false` whose selection includes projects without `@read-only` coverage. No such environment exists in this release.

These conditions do **not** refuse the run:

- A missing identity: affected tests are skipped with `missing identity <product>/<identity>: set <VARS>`, except real-auth authentication and authorization cases, which are reported as blocked.
- An unreachable surface: preflight reports the product as blocked (see [run-summary.md](./run-summary.md)).

## Redaction

Values of any variable whose name ends in `_SECRET`, `_PASSWORD`, or `_TOKEN`, along with tokens and keystore contents, MUST NOT appear in logs, reports, attachments, cleanup scripts, or seed output (FR-013, SC-009). Messages name variables, never their values.
