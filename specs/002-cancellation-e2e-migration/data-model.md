# Data Model: Cancellation Service End-to-End Test Migration

**Feature**: [spec.md](./spec.md) · **Research**: [research.md](./research.md)

All entities are TypeScript types in this repository. None is persisted, except the committed traceability and comparison documents.

## 1. CancellationCase (one row of a case table)

File: `tests/cross-product/cr-cancellation/<suite>.cases.ts`. Type: `tests/cross-product/cr-cancellation/case-table.ts`.

| Field        | Type                                       | Rule                                                                                                    |
| ------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `id`         | `` `TC-${number}.${number}` `` literal     | Unique within the suite; section number = first number; MUST appear as a heading in `<suite>.plan.md`   |
| `title`      | string literal                             | Test title is `` `${id} — ${title}` ``                                                                  |
| `purpose`    | `'smoke' \| 'regression'`                  | Exactly one, becomes `@smoke`/`@regression`                                                             |
| `ac`         | `` `AC${string}` ``                        | Legacy acceptance criterion; becomes tag `@ac-<nn>`                                                     |
| `legacy`     | string \| string[]                         | Exact legacy request name(s) without `.request.yaml`; drives traceability                               |
| `request?`   | `RequestChanges`                           | Deep partial of `CancellationRequest`; value `DROP` removes the key                                     |
| `hook?`      | `LocalHook`                                | Adds the hook prefix to the correlation ID and the tag `@hook`; the generator adds `'P8'` to `requires` |
| `tmis`       | `ScenarioSpec \| 'not-reached'`            | `'not-reached'`: register nothing, assert zero calls (validation rows)                                  |
| `expect`     | `ExpectedOutcome`                          | See §5                                                                                                  |
| `requires?`  | `('P7' \| 'P8' \| 'P9')[]`                 | Case prerequisites checked before the business request                                                  |
| `knownGap?`  | `KnownGapId`                               | Applies `test.fail` + `known-gap` annotation                                                            |
| `auth?`      | `'missing-token' \| 'token-without-scope'` | Adds `@auth`; `requireRealAuth('contracts-routing.api')`                                                |
| `rewritten?` | string                                     | Why an expectation differs from legacy because of repository data (FR-022)                              |

Validation rules (enforced by `defineCaseTests` at load and by the platform check): IDs unique; `legacy` names unique across all suites; `hook` and `tmis: 'not-reached'` are mutually exclusive; all identifying fields are literals.

Legacy checks the environment can never support (contracts/prerequisites.md "Excluded environment limitations") are not rows; they appear only in the traceability table with status `excluded`.

`LocalHook` = `'token-fault-search' | 'token-fault-quote' | 'token-fault-cancel' | 'uap-reject-cancel' | 'voided-search'`.

## 2. ScenarioSpec and TmisScenario

`ScenarioSpec` (authored) is merged over `happyPath()` to produce `TmisScenario` (registered).

| Field                | Type                  | Default from `happyPath()` |
| -------------------- | --------------------- | -------------------------- |
| `search.firstPass`   | `TmisReply`           | `found(agreement())`       |
| `search.secondPass?` | `TmisReply \| 'same'` | absent (no `Y` mapping)    |
| `quote?`             | `TmisReply \| 'none'` | `quote()`                  |
| `cancel?`            | `TmisReply \| 'none'` | `cancelAccepted()`         |

`'none'` = not registered (an unexpected call hits the fallback `501 not scripted`). `'same'` registers the first-pass reply for pass `Y` too. `vin` is injected by the fixture (fresh `syntheticVin()`).

## 3. TmisReply

```text
TmisReply =
  | { kind: 'json';  status: number; body: object | null; delayMs?: number }   // null → literal "null"
  | { kind: 'raw';   status: number; text: string; contentType: string; delayMs?: number } // "", HTML
  | { kind: 'drop' }                                                             // connection dropped
```

Rules: `delayMs` 0–20 000; registration rejects a `delayMs` above the gateway's reported `maxDelayMs` (`GET /__pwt/capabilities`), and the case is then reported `blocked by prerequisite P5` rather than sent; when the capabilities omit `maxDelayMs` (an older gateway), delays are unsupported and any reply with `delayMs > 0` is reported `blocked by prerequisite P5: gateway does not support delays`; `drop` has no status; JSON bodies may contain `exact('25.0')` markers that are written verbatim (research R4). Registered as WireMock mappings per [contracts/simulator-replies.md](./contracts/simulator-replies.md).

## 4. Named replies (vocabulary)

Defined in `simulator/tmis/replies.ts`; values are the repository's synthetic data.

| Name                                                                                | Produces                                                                                                                                                                            |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agreement(over?)`                                                                  | One agreement: `PWT00001`, VSA, Active, retail 1000.00, effective 2024-01-15, expires 2029-01-15, term 60, dealer `PWT-DEALER`, customer "PWT Sample", tenant T001, full ER key set |
| `cancellation(over?)`                                                               | `cancellationDetails` of a cancelled agreement                                                                                                                                      |
| `found(...agreements)` / `noAgreements()` / `notFound()`                            | Search success / empty / VPP0016 (200, no `success` key)                                                                                                                            |
| `searchFailed(code?, message?, extra?)`                                             | 200 with `success:false`                                                                                                                                                            |
| `quote(over?, errors?)` / `refund(amount)` / `zeroRefund()`                         | Quote replies (refund 250.00, fee 25.00, `refundPercentage: exact('25.0')`)                                                                                                         |
| `quoteFailed(code, message)`                                                        | 200 quote with `success:false`                                                                                                                                                      |
| `cancelAccepted(ref?)` / `cancelRejected(errors?)` / `mixedProducts()`              | Cancel replies (core and SGI)                                                                                                                                                       |
| `httpError(status, message?)`                                                       | Status with TMIS error body                                                                                                                                                         |
| `raw(text, status?, contentType?)` / `jsonNull()` / `dropped()` / `slow(ms, reply)` | Transport and body variants                                                                                                                                                         |
| `happyPath()`                                                                       | Search found → quote 250.00 → cancel accepted                                                                                                                                       |

## 5. ExpectedOutcome

| Field                                                                | Type                                                      | Asserted against                              |
| -------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------- |
| `status`                                                             | number (default 200)                                      | `assertStatus`                                |
| `outcome`, `reasonCode`, `cancelCallStatus`, `retryable`, `message?` | per response contract                                     | response body                                 |
| `payee?`                                                             | `'Customer' \| 'Lender' \| 'Dealer'`                      | `calculatedPayee`                             |
| `contract?`, `quote?`, `refNumber?`                                  | partial objects / string / `null`                         | response body                                 |
| `title?`, `errors?`                                                  | problem title, error field names (+ messages)             | Contracts Routing error body                  |
| `calls?`                                                             | `{ search?, quote?, cancel? }` counts                     | recorded calls for the VIN                    |
| `order?`                                                             | `('search'\|'quote'\|'cancel')[]`                         | recorded call order                           |
| `passes?`                                                            | `('' \| 'Y')[]`                                           | `coreSystems` of recorded searches            |
| `quotedAgreement?`                                                   | string                                                    | quote request `agreementNumber`               |
| `quoteBody?`, `cancelBody?`                                          | deep partial with `TODAY` sentinel                        | recorded request bodies                       |
| `headers?`                                                           | expected forwarded header values (`CORRELATION` sentinel) | recorded headers; authorization presence only |
| `logs?`                                                              | expected `cancellation_request` / `uap_call` entry fields | `getLocalLogs(correlationId)`                 |
| `maxMs?`                                                             | number                                                    | elapsed time of the business request          |

Always asserted (FR-011, FR-015): response contract or error contract; echoed correlation ID; outcome/reason/cancel-call consistency table.

## 6. RecordedCall (existing, extended)

`simulator/provider-simulator.ts` today: `operation`, `body`, `headers`, `loggedAt`, read only for the case's VIN, in journal order. The gateway strips sensitive headers before WireMock, so authorization presence is lost. Extension: the gateway adds `x-pwt-authorization-present: true|false` to each forwarded provider request, and `RecordedCall` gains `authorizationPresent: boolean` derived from it (the value is never recorded). Forwarded headers asserted: `x-brand-id`, `x-tenant-id`, `x-channel-id`, `x-upstream-trace-id`.

## 7. Prerequisites (additions to `relationships/map.ts`)

| ID    | Verifies                                                                                                                | Used by                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| P1–P6 | Existing flow prerequisites                                                                                             | every case (flow preflight) |
| P7    | Mazda provider `14439473524072747789` and its link to lender `28894464156139754` in Contracts Routing config            | T002 rows                   |
| P8    | TMISFAULT provider, endpoints, integrator permission, token URL on the fault listener, listener answers 401, hook probe | hook rows                   |
| P9    | Effective search timeout > 15 s and quote timeout > 11 s (behavioural probe)                                            | time-budget cases           |

P7–P9 are declared as the flow's `casePrerequisites` (not run by the flow preflight); each result is cached per worker. See [contracts/prerequisites.md](./contracts/prerequisites.md).

## 8. Case lifecycle

```text
declared ─▶ guards (auth / knownGap annotation)
        ─▶ flow preflight (P1–P6) + live-route probe ─▶ case prerequisites (P7–P9)
        ─▶ scenario registered for fresh VIN (skipped for 'not-reached')
        ─▶ attach tmis-scenario.json ─▶ business request sent
        ─▶ assertions (contract, outcome, calls, bodies, headers, logs)
        ─▶ hook guard (diverted op seen at simulator ⇒ blocked)
        ─▶ release VIN mappings + journal, attach provider-calls.json (always)
```

Summary classification: `passed | failed | skipped | blocked | notRun | knownGap`.

## 9. TraceabilityEntry and ComparisonRecord

File: `tests/cross-product/cr-cancellation/traceability.md` (one table per ticket), checked by a platform test against the case tables and the legacy request list.

| Column         | Meaning                                                                             |
| -------------- | ----------------------------------------------------------------------------------- |
| Legacy request | Exact legacy name                                                                   |
| Case           | `<suite> TC-x.y`, or `—`                                                            |
| Status         | `migrated` · `migrated (rewritten)` · `known gap` · `skipped (bypass)` · `excluded` |
| Note           | Rewrite reason, gap ID, or exclusion reason (required for `excluded`)               |

`traceability.md` also has a `## Out of scope (Not a Postman check)` table with columns Ticket, AC, and Reason. It lists acceptance criteria, not legacy requests, so it does not count toward SC-001 or SC-002.

`ComparisonRecord` (`specs/002-cancellation-e2e-migration/parity/comparison.md`): legacy request, legacy verdict, case, migrated verdict, `agree | differ (legacy defect: …) | not comparable (reason)`.
