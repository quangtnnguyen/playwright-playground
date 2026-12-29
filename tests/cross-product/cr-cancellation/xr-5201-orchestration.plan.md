# XR-5201 — Orchestration

Migrated from the legacy Postman folder XR-5201 (`legacy-requests.txt`). AC01, AC02, AC04, and AC05 are rows in `xr-5201-orchestration.cases.ts`; AC03, the time budget (AC06–AC08), and AC12 are literal tests in `xr-5201-orchestration.spec.ts`. Traceability: `traceability.md` § XR-5201.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- **Time budget (section 6)** needs P9: Contracts Routing's effective search timeout above 15 s and quote timeout above 11 s (the `fis-local` compose sets search 20 s, quote 12 s, cancel 7 s, budget 29 s with a 2 s margin). P9 is probed once per worker with a 15.5 s search and an 11.5 s quote. To reproduce the P9 block, start `fis-local` with the service's default (shorter) UAP timeouts; the cases then report `blocked by prerequisite P9: effective search timeout not above 15 s`.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, VSA, Active, expires 2029-01-15), the quote refunds 250.00, and the cancel is accepted.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract, the outcome table, the echoed correlation ID, and the correlation ID forwarded on every provider call. Reports attach `tmis-scenario.json` and `provider-calls.json`.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Order

### TC-1.1 — Runs search, quote, and cancel in order

**Expected:** `cancelled`, `CANCEL_CASE_CREATED`; the simulator records search, quote, cancel in that order.

## 2. A stop ends the call

### TC-2.1 — Search failure stops before the quote

**Provider replies:** `noAgreements()` on both passes. **Expected:** `search_failed`, `NO_CONTRACT_FOUND`, `not_sent`; contract and quote null; no quote or cancel call.

### TC-2.2 — Decision rule stops before the cancel

**Provider replies:** search agreement Rejected. **Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`, one quote, no cancel.

### TC-2.3 — Retry later stops the call

**Provider replies:** quote `httpError(429, 'Synthetic rate limit')`. **Expected:** `retry_later`, `PROVIDER_RATE_LIMITED`, one quote, no cancel.

## 3. Objects by outcome

### TC-3.1 — Objects match the outcome

Bespoke: one request per outcome kind, each with its own VIN, because the legacy request re-posted earlier cases of other tickets. **Expected:** `contract` and `quote` carry only what was obtained:

| Outcome kind                     | Provider replies                               | Contract | Quote  |
| -------------------------------- | ---------------------------------------------- | -------- | ------ |
| cancelled                        | `happyPath()`                                  | object   | object |
| not_cancelled, already cancelled | search Cancelled with `cancellation()`         | object   | object |
| search_failed                    | `noAgreements()` on both passes                | null     | null   |
| retry_later at the quote         | quote `httpError(500)`                         | object   | null   |
| cancel_failed                    | cancel `httpError(400, 'Synthetic rejection')` | object   | object |
| error at the search              | search `searchFailed('VPP0001', …)`            | null     | null   |
| error at the quote               | quote `quoteFailed('400', …)`                  | object   | null   |

## 4. Resolution description

### TC-4.1 — Expired before the cancel date resolution

**Provider replies:** search agreement Expired, expires 2026-09-30. **Expected:** `EXPIRED_BEFORE_CANCEL_DATE`, no quote; resolution `Contract expired in provider's system on 2026-09-30.`, code `Expired`.

### TC-4.2 — Expired after the cancel date with a zero refund resolution

**Provider replies:** search agreement Expired, expires 2027-01-01; quote `zeroRefund()`. **Expected:** resolution `Contract expired in provider's system on 2027-01-01. Synthetic zero refund reason`, code `expired`.

### TC-4.3 — Expired after the cancel date resolution

**Provider replies:** search agreement Expired, expires 2027-01-01. **Expected:** resolution `Contract expired in provider's system on 2027-01-01.`, code `Expired`.

### TC-4.4 — Expired without an expiry date resolution is the raw status

**Provider replies:** search agreement Expired without `expirationDate`. **Expected:** resolution and code `Expired`.

### TC-4.5 — Not expired with a zero refund resolution

**Provider replies:** quote `zeroRefund()`. **Expected:** resolution `Synthetic zero refund reason`, code `active`.

### TC-4.6 — Other results use the raw status

**Expected:** resolution and code `Active`.

### TC-4.7 — Cancelled uses the raw status

**Provider replies:** search agreement Cancelled with `cancellation()`. **Expected:** resolution and code `Cancelled`.

### TC-4.8 — Other status uses the raw status

**Provider replies:** search agreement `Pending Review`. **Expected:** resolution and code `Pending Review`.

## 5. Correlation ID

### TC-5.1 — Correlation ID reaches UAP and returns

**Expected:** the response echoes the correlation ID, and every provider call carries it as `x-upstream-trace-id`.

## 6. Time budget

Serial, tagged `@time-budget` and `@timing`; each needs P9.

These cases follow the rule on Contracts Routing's `kms-integration` and `docker-stack` branches: a cancel starts only with 5 s of the budget left, a search or quote with 3 s, and each call gets the time left minus the 2 s margin, up to its own timeout. Contracts Routing's `main` still wants a call's full timeout plus the margin (9 s for a cancel), so TC-6.2, TC-6.4, and TC-6.5 fail against a stack built from `main`.

### TC-6.1 — Too little time for the cancel is a timeout

Legacy AC06. **Provider replies:** search `slow(14000, found(agreement()))`, quote `slow(11000, quote())`: about 3.7 s remain, under the 5 s a cancel needs. **Expected:** `error`, `TIMEOUT`, `not_sent`, answered within 29 s, one quote, no cancel.

### TC-6.2 — Slow second search leaves the quote too little time

Legacy AC07. **Provider replies:** search pass 1 `slow(5000, noAgreements())`, pass 2 `slow(15000, found(agreement()))`, quote `slow(11000, quote())`: about 8.8 s remain, so the quote starts and is cut off at about 6.8 s. **Expected:** `retry_later`, `PROVIDER_TIMEOUT`, `not_sent`, within 29 s; passes `''`, `Y`; contract PWT00001 (Active), quote null; one quote call, no cancel.

### TC-6.3 — Time runs out after the cancel started

Legacy AC08. **Provider replies:** cancel `slow(9000, cancelAccepted('430008001'))`, after the 7 s cancel timeout. **Expected:** `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, one cancel call.

### TC-6.4 — Second search is cut off when the budget ends

AC07. **Provider replies:** search pass 1 `slow(10000, noAgreements())`, pass 2 `slow(19000, found(agreement()))`: about 18.8 s remain, so pass 2 is cut off at about 16.8 s, before its own 20 s timeout. **Expected:** `retry_later`, `PROVIDER_TIMEOUT`, `not_sent`, within 29 s; passes `''`, `Y`; contract and quote null; no quote or cancel.

### TC-6.5 — Cancel started late still answers within the budget

AC08. **Provider replies:** search `slow(10000, …)`, quote `slow(11000, …)`, cancel `slow(9000, …)`: about 7.7 s remain, so the cancel starts and is cut off at about 5.7 s. **Expected:** `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, within 29 s, one cancel call. A cancel never gets more than the time left minus the margin, so the answer always arrives before the budget ends.

## 12. Logging

### TC-12.1 — Response is logged

Bespoke. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`; the local log view has exactly one `cancellation_request` entry for the correlation ID with that outcome and reason, and one `uap_call` entry for each of search, quote, and cancel, each with a numeric duration and a result. The metrics part of the legacy check is not migrated (not observable locally).
