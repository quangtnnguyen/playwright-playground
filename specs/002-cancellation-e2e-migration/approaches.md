# Migration Approaches: Cancellation e2e (Postman → Playwright)

**Feature**: [spec.md](./spec.md) · **Created**: 2026-12-18 · **Status**: A+B hybrid chosen 2026-12-18 (FR-021)

This document answers the request for at least three migration approaches, with details on requests, responses, where the simulated provider replies ("mocks") live, and how they are set up. It is deliberately technical; the spec stays implementation-free.

## 1. What we are migrating from

Source: `fis-contracts-routing`, branch `docker-stack` (`6bd4c64`), folder `postman/`.

| Legacy artefact                             | Role                                                                                                                                                  |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `collections/Contracts Routing · TMIS e2e/` | 185 `*.request.yaml` files (XR-5197…XR-5201, `mock contract`, `smoke`)                                                                                |
| `…/.resources/definition.yaml`              | `baseRequest` (synthetic body), `lib` (≈ all assertion logic: `prepare()`, outcome table, response JSON schema, problem+json checks, call-log checks) |
| `mocks/tmis/default.js`                     | Single 30 KB Postman mock script: TMIS reply shapes, the `CASES` table keyed by VIN, HTTPS 8443 + HTTP 8444, and `/__calls` control routes            |

How a legacy case works:

```yaml
# XR-5198-AC06-search-vpp0016-runs-a-second-pass-with-y.request.yaml
prepare({ n: 2, expect: { status: 200, passes: ['', 'Y'], quoteOn: 'V00000001', calls: { quote: 1 } } });
```

```js
// mocks/tmis/default.js, ~200 lines below the shape helpers
add('5198', 6, 2, happy({ search: { '': notFound(), Y: found(agreement()) } }))
```

The VIN `T5198060200000000` is derived from the request _name_ plus `n`. To learn what TMIS answered, the reader must (1) compute the VIN, (2) find the `add(...)` line, (3) expand `happy`, `notFound`, `found`, and `agreement` (≈ 120 lines of defaults) in their head. That is the readability drawback to eliminate.

## 2. What already exists in this repository (shared by every approach)

| Piece                                                                                                                    | Path                                                                                                 | Status                                         |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| WireMock 3.13.3 + auth gateway (Compose)                                                                                 | `simulator/compose.yaml`, `simulator/gateway.cjs`                                                    | Running; handles `/tmis-token` centrally       |
| Per-VIN stub registration, journal read/remove, rollback on partial failure                                              | `simulator/provider-simulator.ts` (`register()`, `RecordedCall`)                                     | Done; search passes matched on `$.coreSystems` |
| Typed scenario + reply builders                                                                                          | `simulator/tmis/scenarios.ts`, `simulator/tmis/replies.ts`                                           | 5 builders, minimal reply shapes               |
| Flow fixtures: `tmisScenario`, `tmisSimulator`, `correlationId`, `flowPreflight`, `liveRouteProbe`, `attachFlowEvidence` | `fixtures/`, `tests/cross-product/cr-cancellation/cancellation-case.ts`                              | Done                                           |
| Pilot suite (4 cases)                                                                                                    | `tests/cross-product/cr-cancellation/cr-cancellation.spec.ts` + `.plan.md`                           | Done                                           |
| Request builder, typed client                                                                                            | `products/contracts-routing/data/cancellation-request.builder.ts`, `products/contracts-routing/api/` | Done                                           |

Constitution constraints that shape every option (v3.0.0, Principle I/III): only TMIS may be simulated; simulation MUST use `simulator/` and be **defined in TypeScript next to the tests, not in an external collection tool**; stubs keyed by each test's own `syntheticVin()`; no global reset; plan-first `TC-x.y` cases.

### Common simulator work (required whatever approach is picked)

1. **Reply model** — extend `TmisReply` from `{status, body}` to:
    ```ts
    type TmisReply =
        | { status: number; body?: object | null; delayMs?: number } // JSON (null → literal "null")
        | { status: number; rawBody: string; delayMs?: number } // "", "<html>not json</html>"
        | { fault: 'CONNECTION_RESET_BY_PEER' | 'EMPTY_RESPONSE' } // legacy destroy()
    ```
    mapped to WireMock `jsonBody` / `body` / `fixedDelayMilliseconds` / `fault`.
2. **Exact number text** (`refundPercentage: 25.0`, `0.50`) — emit such bodies as a pre-serialised `body` string instead of `jsonBody` (WireMock otherwise re-serialises).
3. **Gateway timeout** — `gateway.cjs:76` aborts upstream calls after 10 s; legacy XR-5201 AC06–AC08 need 11–15 s replies. Raise to ≥ 25 s (or make delays happen in the gateway), else those cases must be reported blocked.
4. **Full TMIS shapes** — port `agreement()`, `cancellation()`, `quote()`, `product()` from `default.js` into `simulator/tmis/replies.ts` with every key ER reads (current replies are minimal).
5. **Recorded-call assertions** — add helpers over `RecordedCall[]`: `callCounts`, `callOrder`, `searchPasses`, `quotedAgreement`, `forwardedHeaders`, `cancelBody`.
6. **Per-case token failure and injected faults** — the legacy cases use local-stack hooks: a correlation-ID prefix (for example `token-fault-cancel-…`) makes the local Contracts Routing wrapper route the call to the `TMISFAULT` provider, whose token request always fails. The migrated cases use the same hooks with a unique suffix, after verifying the `TMISFAULT` provider and hook support as prerequisites (spec FR-025); the simulator must make `TMISFAULT`'s token URL fail.

## 3. The approaches

All four use the same **request** path: `cancellationRequest(vin)` from the product builder plus per-case changes, sent by `postCancellation()` through `surfaceContext('contracts-routing.api', { correlationId })`, and the same **assertion** library (outcome table, response schema, problem+json) ported from `lib` into `shared/assertions` / the suite helper. They differ in how **TMIS replies** are authored, where they live, and how they are registered.

### Approach A — Typed scenario builders, inline in each test

Each test spells out its TMIS scenario with named, typed builders. The reply is visible at the call site.

**Where mocks live**

- Reply shapes and named defaults: `simulator/tmis/replies.ts` (`agreement()`, `quote()`, `cancelAccepted()`, `notFound()`, `httpError()`, `slow()`, `dropped()`…).
- Scenario composition: in the spec, per test.
- Suites: `tests/cross-product/cr-cancellation/xr-5198-search.spec.ts` (+ `.plan.md`), one per ticket; validation-only XR-5197 cases go to `tests/contracts-routing/api/cancellations-validation.spec.ts`.

**Request / response / expectation (XR-5198 AC06 #2)**

```ts
test(
    'TC-6.2 — VPP0016 on the first pass runs a second pass with Y',
    { tag: ['@regression', '@xr-5198', '@ac-06'] },
    async ({ runCancellationCase }) => {
        await runCancellationCase({
            request: {}, // base request unchanged
            tmis: {
                search: {
                    firstPass: notFound(), // 200 {errors:[{code:'VPP0016',…}]}
                    secondPass: found(agreement()), // Active PWT00001, retail 1000.00
                },
                quote: standardQuote(), // refund 250.00, fee 25.00
                cancel: cancelAccepted(),
            },
            expect: {
                status: 200,
                passes: ['', 'Y'],
                quotedAgreement: 'PWT00001',
                calls: { quote: 1 },
            },
        })
    }
)
```

**Mock setup**

1. `runCancellationCase` gets a fresh `syntheticVin()` and `correlationId`.
2. `tmisScenario(vin => scenario)` → `ProviderSimulator.register()` creates one WireMock mapping per operation/pass, matched on `$.vin` (+ `$.coreSystems` for passes), via `POST /__admin/mappings`.
3. The request is sent; recorded calls are read with `POST /__admin/requests/find` filtered by VIN.
4. Fixture teardown deletes only that VIN's mapping IDs and journal entries. Registered replies and calls are attached to the report (FR-008).

| Pros                                                                                            | Cons                                                         |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Reply is visible exactly where the test is; IDE go-to-definition reaches any default in one hop | 169 hand-written test bodies; repetition across similar rows |
| Fully typed: invalid reply shapes fail `tsc`                                                    | Reviewers read code, not tables                              |
| Extends the pilot directly; zero new dependencies; fully constitution-compliant                 | Plan and spec can drift unless reviewed together             |

Effort: **M–L**. Readability: **high**.

### Approach B — Declarative per-ticket case tables (data-driven)

Each ticket becomes a TypeScript table of plain objects. One small spec loops over the table and generates a test per row. Replies are still typed builders, but now they line up visually by column.

**Where mocks live**

- Reply shapes/defaults: `simulator/tmis/replies.ts` (same as A).
- Case tables: `tests/cross-product/cr-cancellation/cases/xr-5198.cases.ts` (beside the spec, per the constitution).
- Generator spec: `tests/cross-product/cr-cancellation/cr-cancellation.spec.ts` imports all tables.

**Request / response / expectation**

```ts
// cases/xr-5198.cases.ts
export const xr5198: CancellationCase[] = [
    {
        id: 'TC-6.1',
        ac: 'AC06',
        title: 'Agreement found on the first pass: no second pass',
        tmis: { search: { firstPass: found(agreement()) } },
        expect: { passes: [''], quotedAgreement: 'PWT00001' },
    },
    {
        id: 'TC-6.2',
        ac: 'AC06',
        title: 'VPP0016 on the first pass runs a second pass with Y',
        tmis: {
            search: { firstPass: notFound(), secondPass: found(agreement()) },
        },
        expect: {
            passes: ['', 'Y'],
            quotedAgreement: 'PWT00001',
            calls: { quote: 1 },
        },
    },
    {
        id: 'TC-9.1',
        ac: 'AC09',
        title: 'Search HTTP 408 is a provider timeout',
        legacy: 'XR-5198-AC09-search-http-408-is-provider-timeout',
        tmis: {
            search: { firstPass: httpError(408, 'Synthetic request timeout') },
            quote: none,
            cancel: none,
        },
        expect: {
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            calls: { search: 1 },
            noQuote: true,
        },
    },
    {
        id: 'TC-1.4',
        ac: 'AC01',
        title: 'A null retailCost on the request skips the price check',
        legacy: 'XR-5198-AC01-search-null-retail-cost-on-the-contract-is-skipped',
        request: { retailCost: null },
        tmis: {
            search: { firstPass: found(agreement({ retailPrice: 5000.0 })) },
        },
        expect: { quotedAgreement: 'PWT00001', calls: { quote: 1 } },
    },
]
```

Omitted `quote`/`cancel` default to `happyPath()` explicitly named in the type docs; `legacy` holds the Postman request name for the traceability table.

```ts
// spec
for (const c of xr5198)
    test(
        `${c.id} — ${c.title}`,
        { tag: tagsFor(c) },
        ({ runCancellationCase }) => runCancellationCase(c)
    )
```

**Mock setup**: identical to A (per-VIN register → send → read journal → per-VIN teardown). Optionally a `npm run plan:render` script regenerates the `.plan.md` case list and the traceability table from the tables, so plan and tests cannot drift.

| Pros                                                                                      | Cons                                                                                                                                |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Closest to how the tickets read: one row = one acceptance example; reviewers scan columns | Generated tests make per-case debugging and `test.fail`/`fixme` annotations slightly indirect (needs a `status: 'known-gap'` field) |
| Least code per case (~5 lines); fastest to migrate 169 rows                               | Exotic cases (time budget, local log, injected fault) don't fit a row and need bespoke tests                                        |
| Traceability and plan can be generated from data                                          | Generated plan needs a constitution check (plans are meant to be human-authored contracts)                                          |

Effort: **M**. Readability: **high** for typical rows, **medium** for bespoke ones.

### Approach C — Reply fixture files (JSON/YAML per case)

Each case's TMIS replies are stored as literal response files, the WireMock-native way. Readers see the exact bytes TMIS returns.

**Where mocks live**

```
simulator/tmis/fixtures/
  _shared/agreement-active.json, quote-standard.json, cancel-accepted.json
  xr-5198/ac06-02-vpp0016-second-pass/
     search.pass-1.json      {"status":200,"body":{"errors":[{"code":"VPP0016","message":"Agreement not found."}]}}
     search.pass-2.json      {"status":200,"$ref":"../../_shared/agreement-active.json"}
     case.json               {"request":{},"expect":{"passes":["","Y"],"quotedAgreement":"PWT00001"}}
```

**Request / response**: the spec loads `case.json`, builds the request with `cancellationRequest(vin)` + `request` overrides; a typed loader validates fixture files against a JSON Schema of `TmisReply` and substitutes `{{vin}}`, `{{agreement}}`, `{{cancelDate}}` placeholders.

**Mock setup**: the loader reads the files, renders placeholders with the fresh VIN, then registers them exactly as in A. (Alternative: WireMock `__files` + `bodyFileName` mounted read-only into the container — rejected because files then live outside the per-test registration and cannot carry per-run VINs without response templating.)

| Pros                                                                       | Cons                                                                                                                                                             |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact literal reply bodies; byte-precise numbers (`25.0`) are natural      | **Conflicts with the constitution**: simulator behaviour must be defined in TypeScript next to the tests → needs an amendment or a Complexity Tracking deviation |
| Non-developers can read and edit replies; diffs show reply changes clearly | ~400 small files; heavy duplication or `$ref` indirection (which reintroduces lookup)                                                                            |
| Fixtures reusable by other tools                                           | Typos only caught at runtime by schema validation, not `tsc`                                                                                                     |

Effort: **M–L**. Readability: **high** for bodies, **low** for "what differs from default".

### Approach D — Mechanical port + generated reply catalog

Port the legacy `CASES` table and `lib` almost line-for-line into TypeScript, keep the case-by-number structure, and solve readability _after the fact_ by generating a human-readable catalog and per-test report attachments.

**Where mocks live**

- `simulator/tmis/legacy-cases.ts`: `add('5198', 6, 2, happy({ search: { '': notFound(), Y: found(agreement()) } }))` keyed by `(ticket, ac, n)` instead of a VIN; the case's fresh VIN is mapped at registration.
- `tests/cross-product/cr-cancellation/legacy/xr-5198.spec.ts`: `case_(6, 2, { expect: … })`.
- Generated: `specs/002-…/reply-catalog.md` (and an HTML attachment per test) showing each case's fully-expanded replies.

**Mock setup**: same per-VIN registration; the catalog generator (`npm run tmis:catalog`) expands every case to literal JSON.

| Pros                                                                  | Cons                                                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Fastest route to parity; easy side-by-side diff with the Postman mock | The test still does not show its replies; readability depends on a generated artefact that can go stale |
| Low risk of semantic drift during migration                           | Preserves the legacy indirection the user wants removed; weakest on FR-005/FR-006                       |
| Good as a temporary bridge while A/B is built                         | Two structures to maintain if used as a bridge                                                          |

Effort: **S–M**. Readability: **medium** (only via catalog).

### Rejected: Playwright request interception (`page.route` / `context.route`)

TMIS is called by the UAP proxy **server-to-server** inside Docker; Playwright can only intercept traffic from its own browser/context, so it cannot see these calls. The constitution also forbids faking responses with `route`. Not viable.

## 4. Comparison

| Criterion                                 | A Inline builders | B Case tables               | C Fixture files      | D Port + catalog  |
| ----------------------------------------- | ----------------- | --------------------------- | -------------------- | ----------------- |
| Reply visible in the test                 | Yes               | Yes (row)                   | Yes (sibling files)  | No (catalog only) |
| One-hop to any default                    | Yes (go-to-def)   | Yes                         | Via `$ref`           | Via catalog       |
| Type safety of replies                    | Compile time      | Compile time                | Runtime schema       | Compile time      |
| Constitution fit                          | Full              | Full (check generated plan) | **Deviation needed** | Full              |
| Lines per typical case                    | ~15               | ~5                          | ~3 files             | ~3                |
| Bespoke cases (time budget, logs, faults) | Natural           | Need escape hatch           | Awkward              | Natural           |
| Migration effort                          | M–L               | M                           | M–L                  | S–M               |
| Long-term maintenance                     | Good              | Best                        | Medium               | Poor              |

## 5. Recommendation

**A + B hybrid**: case tables (B) for the ~150 row-shaped cases, inline builders (A) for bespoke cases (XR-5201 time budget, injected/local-log, auth). Both share one typed reply vocabulary in `simulator/tmis/replies.ts`, the same `runCancellationCase` runner, and per-test report attachments of registered replies and recorded calls (borrowed from D). Optionally use D's mechanical port only as a scratch parity oracle during migration, never committed as the suite.

## 6. Mapping of legacy features to Playwright

| Legacy (Postman)                                                      | Playwright equivalent                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `baseRequest` collection variable                                     | `cancellationRequest(vin)` builder with the repository's existing synthetic data; data-dependent legacy expectations are rewritten (spec FR-022) |
| `prepare({ set, drop })`                                              | `request: { … }` overrides; `DROP` sentinel → omit key                                                                                           |
| VIN = ticket+AC+n                                                     | `syntheticVin()` per test (FR-007)                                                                                                               |
| `GET/DELETE /__calls?vin=`                                            | `tmisSimulator.calls(vin)` / per-VIN journal removal (exists)                                                                                    |
| Collection post-response checks (schema, outcome table, problem+json) | Shared assertions run by `runCancellationCase` on every response                                                                                 |
| `runEnvGated=false`                                                   | `markBlocked()` / `requireRealAuth()` with capability flags; counted in the run summary                                                          |
| Known gaps                                                            | `test.fail()` with the gap named in the annotation (flags when fixed)                                                                            |
| `-i XR-5198`                                                          | `--grep @xr-5198`                                                                                                                                |
| `mock contract` folder                                                | `tests/_platform/tmis-simulator-contract.spec.ts` (offline self-checks)                                                                          |
| `smoke` folder                                                        | Existing `tests/_setup/` preflights                                                                                                              |
