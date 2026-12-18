# Contract: Simulator Replies and Gateway Behaviour

Covers FR-005–FR-009, FR-014, FR-016; research R2, R4, R5.

## Registration (per case VIN)

`ProviderSimulator.register(scenario)` creates one WireMock mapping per registered reply, priority 10, matched on:

| Operation     | `urlPath`      | Body match                                |
| ------------- | -------------- | ----------------------------------------- |
| search pass 1 | `/tmis-search` | `$.vin == VIN` and `$.coreSystems == ''`  |
| search pass 2 | `/tmis-search` | `$.vin == VIN` and `$.coreSystems == 'Y'` |
| quote         | `/tmis-quote`  | `$.vin == VIN`                            |
| cancel        | `/tmis-cancel` | `$.vin == VIN`                            |

Partial-failure rollback, per-VIN release, and journal removal stay as today. No global reset.

## TmisReply → WireMock response

| Reply                    | WireMock `response`                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `json`                   | `status`, `body: <serialised JSON with exact() markers written verbatim>`, header `Content-Type: application/json`, `fixedDelayMilliseconds?` |
| `json` with `body: null` | `body: "null"`                                                                                                                                |
| `raw`                    | `status`, `body: text`, `Content-Type: contentType`, `fixedDelayMilliseconds?`                                                                |
| `drop`                   | `status: 200`, header `X-Pwt-Fault: drop`                                                                                                     |

## Gateway (`simulator/gateway.cjs`)

| Behaviour                                                              | Before                     | After                                                                                                                                                                                      |
| ---------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Upstream timeout to WireMock                                           | 10 s                       | 60 s                                                                                                                                                                                       |
| Response with `X-Pwt-Fault: drop`                                      | forwarded                  | client socket destroyed, nothing written                                                                                                                                                   |
| Provider request headers to WireMock                                   | sensitive headers stripped | unchanged, plus `x-pwt-authorization-present: true\|false`                                                                                                                                 |
| `X-Pwt-*` response headers                                             | forwarded                  | never forwarded to the caller                                                                                                                                                              |
| Fault listener (`SIM_FAULT_PORT`, default 8443, bind `SIM_HTTPS_BIND`) | —                          | same TLS identity; `POST /tmis-token-fault` → `401 {"errors":[{"code":"401","message":"Token Authentication Failure"}]}`; any other path → `501 {"error":"not scripted"}`; no admin routes |
| `GET /__pwt/capabilities`                                              | `{ gateway }`              | `{ gateway, faultListener: true, maxDelayMs: 55000 }`                                                                                                                                      |

The fault listener and the legacy Postman mock both bind 8443 and MUST NOT run together; `npm run sim:up` fails with a clear message naming the port when it is taken.

## New setting

`SIM_FAULT_PORT` — host port of the fault listener (default `8443`). Added to `.env.example` with a comment and exposed as `settings.simulator.faultBaseUrl` (`https://host.docker.internal:<port>`, the origin the stack uses) and `settings.simulator.faultProbeUrl` (`https://127.0.0.1:<port>`, loopback for the runner).

## Attachments (FR-008)

Every case attaches, pass or fail:

- `tmis-scenario.json` — the merged `TmisScenario` as registered (per operation and pass, with status, body or text, delay, fault).
- `provider-calls.json` — recorded calls for the VIN (existing), redacted.
- `cr-logs.json` — only on failure or for log cases.

## Self-checks

- Offline (`tests/_platform/`, `npm run test:platform`): every named reply carries the ER key set of the legacy shapes; `exact()` survives serialisation; reply → mapping translation; gateway drop, timeout, header marker, fault listener (in-process gateway, as in `simulator-gateway.spec.ts`).
- Live simulator contract (migrated "mock contract" folder): `tests/_setup/tmis-simulator-contract.setup.ts`, added to the `provider-simulator` project's `testMatch` in `config/selection.ts`, so it runs before every flow run and alone with `npx playwright test --project=provider-simulator`. Checks: unscripted VIN → 501 `not scripted`; wrong token credentials → no token; each reply kind round-trips through the gateway; fault listener answers 401. Needs only the simulator (FR-004, User Story 5).
