# Contract: TMIS Provider Simulator

**Consumers**: the UAP proxy runtime in `fis-local` (as TMIS), cross-product flow tests and the proxy-runtime and Contracts Routing smoke tests (through the TypeScript adapter), and the seed step. **Requirements**: FR-025a, SC-017, research D9 and R4–R5.

## Deployment

`simulator/compose.yaml` (compose project `coolkid-sim`, independent of `fis-local`):

| Item                   | Value                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| Images                 | `wiremock/wiremock:3.13.3` and `node:24.21.0-alpine` (gateway)                                   |
| HTTP (admin + stubs)   | gateway `8081` → host `127.0.0.1:9080` (`SIM_ADMIN_URL`); WireMock remains internal              |
| HTTPS (what UAP calls) | gateway `8443` → host `${SIM_HTTPS_BIND}:${SIM_HTTPS_PORT}` (default `0.0.0.0:9443`)             |
| TLS                    | Gateway reads `/certs/tmis-sim.p12` with `SIM_KEYSTORE_PASSWORD`; `./certs` is mounted read-only |
| WireMock flags         | `--disable-banner --max-request-journal-entries 10000`                                           |
| Readiness              | `GET ${SIM_ADMIN_URL}/__admin/health` → 200 through the gateway                                  |

**Certificate**: `npm run sim:certs` (`scripts/sim-certs.mjs`, Node built-ins only):

1. Reads `${FIS_LOCAL_DIR}/.certs/localhost.pem` and the `tlsKeyPem` value in `${FIS_LOCAL_DIR}/.certs/tmis-mock-tls.environment.yaml` (a single line with escaped `\n`, written by `make-mock-tls-env.sh`).
2. Writes the key to a `0600` temporary file.
3. Runs `docker run --rm alpine/openssl:3.5.10 pkcs12 -export ... -passout env:SIM_KEYSTORE_PASSWORD` (image pinned, constitution Stack) to produce `simulator/certs/tmis-sim.p12`.
4. Deletes the temporary key.

It never prints the key, and it keeps an existing keystore unless `--renew` is passed. `simulator/certs/` is gitignored. UAP already trusts `localhost.pem`, whose SAN includes `host.docker.internal`, through `fis-local`'s CA bundle, so `fis-local` needs no change.

## Lifecycle (shared, long-lived, never owned by a run)

- **Manual**: `npm run sim:up` (`docker compose -f simulator/compose.yaml up -d --wait`) and `npm run sim:down`. This is the recommended way for long sessions and concurrent runs.
- **Bounded bootstrap**: the `provider-simulator` setup project (dependency-only) checks `/__admin/health`.
    - If unhealthy and `SIM_AUTOSTART` is `true`, it runs `docker compose -f simulator/compose.yaml up -d --wait --wait-timeout 90` once, then checks again. If that start is needed and `SIM_KEYSTORE_PASSWORD` is unset, it fails with `blocked by provider-simulator: SIM_KEYSTORE_PASSWORD not set (needed to start the simulator)` instead. A run whose simulator is already healthy never needs the password.
    - When healthy, it upserts the default stubs.
    - An already-running legacy WireMock without the secure gateway is refused without sending credentials or restarting it. When no other runs use the legacy `coolkid-sim-wiremock-1` container, stop that specific container before running `npm run sim:up`; the new Compose services do not own it.
    - On failure, the setup test fails with `blocked by provider-simulator: <reason>` (Docker not running, keystore missing, port in use). Only the projects that depend on it (`cross-product`) are blocked; every other project still runs (FR-037).
- The container is detached and owned by the Docker engine, so no run ever stops it. Playwright `webServer` is deliberately **not** used: a `webServer` start-up failure aborts the whole run before test discovery, and killing a foreground `docker compose up` on Windows does not stop the container cleanly.

## TMIS routes served to UAP (HTTPS)

| Route               | Match                                                                                                      | Reply                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /tmis-token`  | form or JSON body contains `client_id=${TMIS_SIM_CLIENT_ID}` and `client_secret=${TMIS_SIM_CLIENT_SECRET}` | `200 {"token_type":"Bearer","expires_in":3600,"access_token":"mock-tmis-token","scope":"API_Accesstoken"}` (default stubs, fixed IDs) |
| `POST /tmis-search` | `$.vin == <vin>` **and** `$.coreSystems == ""` (first pass) or `"Y"` (second pass)                         | per scenario                                                                                                                          |
| `POST /tmis-quote`  | `$.vin == <vin>`                                                                                           | per scenario                                                                                                                          |
| `POST /tmis-cancel` | `$.vin == <vin>`                                                                                           | per scenario                                                                                                                          |
| anything else       | —                                                                                                          | `501 {"error":"not scripted"}` (default stub, priority 100)                                                                           |

The gateway validates credentials in memory and returns the fixed mock token because UAP caches it for 30 minutes. WireMock records only the token request's format and a 204 audit response; credential values and the token never enter its mappings or journal. Business requests with sensitive bodies are rejected, sensitive headers are stripped, and HTTPS rejects admin routes. Scenario stubs use priority 1.

**Reply shapes (TMIS, before UAP transforms them)**:

- **search**: `{ "success": true, "agreementsSearchResponses": [ { "agreement": { "number", "productType", "status", "retailPrice", "effectiveDate", "expirationDate", "cancellationDetails"? }, "plan": { "term" }, "dealer": { "number" }, "customer": { "name" } } ], "errors": [] }`
- **quote**: `{ "success": true, "agreementCancelQuoteResponses": [ { "source", "totalCustomerRefund", "customerRefundAmount", "cancelFee", "refundPercentage", "dealerProfitRefundAmount", "adminPortionAmount", "zeroRefundReason" } ], "errors": [] }`
- **cancel**: `{ "success": true, "errors": [], "coreProductsResponse": { "status": "Success", "refNumber", "errors": [] } }`
- **error**: an HTTP status from {400, 401, 408, 429, 500, 503} with `{ "success": false, "agreementsSearchResponses": [], "errors": [ { "code", "message" } ] }`

Source: `fis-contracts-routing/specs/003-tmis-e2e-postman/contracts/tmis-mock.md`.

## TypeScript adapter (`simulator/provider-simulator.ts`)

```ts
interface ProviderSimulator {
    health(): Promise<boolean> // GET /__admin/health
    ensureDefaults(): Promise<void> // POST /__admin/mappings/import { duplicatePolicy: 'OVERWRITE' }, fixed ids
    register(scenario: TmisScenario): Promise<RegisteredScenario> // one stub per operation/pass; returns mapping ids
    calls(vin: string): Promise<RecordedCall[]> // POST /__admin/requests/find with $.vin pattern, oldest first
    release(registered: RegisteredScenario): Promise<void> // DELETE each mapping id + POST /__admin/requests/remove ($.vin pattern)
}

interface TmisScenario {
    vin: string // syntheticVin(); unique per test attempt
    search: { firstPass: TmisReply; secondPass?: TmisReply }
    quote?: TmisReply
    cancel?: TmisReply
}
type TmisReply = { status: number; body: unknown }
```

- Single-pattern stubs use wiremock-captain's request and response models, then a checked admin POST. Captain's `register()` does not expose `response.ok`, so the adapter sends the generated mapping itself. Multi-pattern stubs (search: VIN **and** `coreSystems`) and journal operations also use checked admin REST calls.
- **Forbidden on the shared server**: `clearAll()`, `clearAllExceptDefault()`, `DELETE /__admin/mappings`, `DELETE /__admin/requests`, `POST /__admin/reset`. A `platform` self-check scans the source for them.
- Canned builders (`simulator/tmis/scenarios.ts`) for the four spec-mandated cases:

    | Builder                                   | Search                                                                        | Quote                         | Cancel    | Expected Contracts Routing result                                           |
    | ----------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------- | --------- | --------------------------------------------------------------------------- |
    | `activeWithRefund(vin, { refund = 100 })` | Active `VSA` agreement matching the request (sale date, retail, name)         | `totalCustomerRefund: refund` | `Success` | `cancelled` / `CANCEL_CASE_CREATED` / `sent_succeeded` / `retryable: false` |
    | `notActive(vin, { status = 'Expired' })`  | agreement with that status and an expiration date after the cancellation date | normal quote                  | —         | `not_cancelled` / `STATUS_NOT_ACTIVE` / `not_sent` / `false`                |
    | `refundBelowMinimum(vin)`                 | Active                                                                        | `totalCustomerRefund: 0.99`   | —         | `not_cancelled` / `REFUND_BELOW_MINIMUM` / `not_sent` / `false`             |
    | `providerError(vin, { status = 503 })`    | HTTP 503 with an error body                                                   | —                             | —         | `retry_later` / `PROVIDER_TEMPORARY_ERROR` / `not_sent` / `true`            |
    | `emptySearch(vin)` (probe)                | `success: true`, no agreements, on both passes                                | —                             | —         | used only by the live-route probe                                           |

    Contributors add a scenario by composing `replies.ts` builders in their test file. No simulator files change (SC-017).

`Cancelled` is not used for the `STATUS_NOT_ACTIVE` case: the live Contracts Routing configuration skips the quote for that status and returns `ALREADY_CANCELLED`. An unexpired `Expired` agreement reaches the post-quote status gate.

## Fixtures (`fixtures/flow.fixture.ts`)

- `tmisSimulator`: a worker-scoped `ProviderSimulator`.
- `requireSimulator()`: a test helper. If the simulator is not healthy, it calls `markBlocked('blocked by provider-simulator: not running (npm run sim:up)')`. If it is healthy, it upserts the default stubs (idempotent, fixed IDs). It never starts the simulator. The proxy-runtime and Contracts Routing smoke happy paths use it together with `liveRouteProbe()`; those tests have no project dependency on `provider-simulator`.
- `tmisScenario(builder)`: test-scoped. It registers the scenario before use and releases it at teardown, even when the test fails. Before releasing, it attaches `calls(vin)` to the report.
- `liveRouteProbe()`: worker-scoped and run once per worker. It verifies that the **running** proxy routes TMIS to this simulator:
    1. Register `emptySearch(probeVin)`.
    2. Call the proxy runtime's TMIS search route with the integrator identity.
    3. Expect exactly one `search` call for `probeVin` in the journal.

    If the journal stays empty, it reports `blocked by prerequisite P4: uap-proxy is not routing TMIS to <SIM_PROVIDER_BASE_URL> (run npm run seed, then docker compose restart uap-proxy)`.

## Isolation rules

- VINs are unique per attempt (run ID, worker index, counter), so retries never see an earlier attempt's stubs or journal entries.
- A test reads and removes only the journal entries for its own VIN.
- The default stubs are upserted with fixed IDs and contain no credentials. A run whose configured mock credentials differ from the gateway is refused before changing mappings.
