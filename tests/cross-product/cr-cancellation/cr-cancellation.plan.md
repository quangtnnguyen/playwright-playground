# Contracts Routing cancellation through the TMIS simulator (smoke suite)

The pilot cases, re-expressed as a case table (`cr-cancellation.cases.ts`). They are not legacy requests; the legacy suites are `xr-519x-*.plan.md`.

## Preconditions

- P1: Contracts Routing has the TMIS provider, lender, and link.
- P2: The UAP integrator for the configured Contracts Routing client allows TMIS.
- P3: TMIS endpoints, their transformers, and integrator mappers exist.
- P4: The configured and running proxy route TMIS to the simulator.
- P5: The simulator is healthy and its default mappings are installed.
- P6: Contracts Routing runs in flow mode, not `STUB_RESPONSE` mode.

Each case uses a fresh synthetic VIN and correlation ID and registers `happyPath()` (`simulator/tmis/scenarios.ts`: search finds `agreement()`, the quote refunds 250.00, the cancel is accepted) with the case's own changes. Every case checks the response contract, the outcome table, the echoed correlation ID, and the correlation ID forwarded to the provider. The report attaches `tmis-scenario.json` and `provider-calls.json`. Unreachable services, missing prerequisites, and a failed live-route probe are reported as blocked; stub mode is reported as a skip.

**Cleanup (every case):** release this VIN's mappings and journal entries.

## 1. Cancellation outcomes

### TC-1.1 — Active agreement is cancelled

**Provider replies:** `happyPath()`.

**Request changes:** none.

**Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, `retryable: false`, reference `PWT-CANCEL`; the contract is agreement PWT00001 (Active), the refund is `250.00`. The simulator records search, quote, and cancel in that order; quote and cancel carry the VIN, agreement PWT00001 (VSA), odometer 40000, and cancel date 2026-10-01.

### TC-1.2 — Non-active agreement is not cancelled

**Provider replies:** search `found(agreement({ status: 'Expired' }))` (expires 2029-01-15, after the cancel date).

**Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`, `not_sent`; contract mapped status Expired, refund `250.00`; search and quote only.

### TC-1.3 — Refund below the minimum is not cancelled

**Provider replies:** quote `refund(exact('0.99'))`.

**Expected:** `not_cancelled`, `REFUND_BELOW_MINIMUM`, `not_sent`; refund `0.99`; search and quote only.

### TC-1.4 — Temporary provider error is retryable

**Provider replies:** search `httpError(503, 'Synthetic service unavailable')`.

**Expected:** `retry_later`, `PROVIDER_TEMPORARY_ERROR`, `not_sent`, `retryable: true`; contract and quote null; search only.
