# Contracts Routing cancellation through the TMIS simulator

## Preconditions

- P1: Contracts Routing has the TMIS provider, lender, and link.
- P2: The UAP integrator for the configured Contracts Routing client allows TMIS.
- P3: TMIS endpoints, their transformers, and integrator mappers exist.
- P4: The configured and running proxy route TMIS to the simulator.
- P5: The simulator is healthy and its default mappings are installed.
- P6: Contracts Routing runs in flow mode, not `STUB_RESPONSE` mode.

Each case uses a fresh synthetic VIN and correlation ID. The simulator fixture removes only that VIN's mappings and journal entries. Unreachable services, missing prerequisites, and a failed live-route probe are reported as blocked; stub mode is reported as a skip. Failures attach the redacted response, local logs, provider calls, and failing hop.

## 1. Cancellation outcomes

### TC-1.1 — Active agreement is cancelled

**Preconditions:** P1–P6; active matching agreement and refund of 100.

**Steps:** Register the scenario and send the cancellation request.

**Expected:** HTTP 200; `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, `retryable: false`, and the echoed correlation ID. The transformed contract identifies the active agreement, the quote refund is `100.00`, and the reference is `PWT-CANCEL`. The simulator records search, quote, and cancel with the VIN and correlation ID; quote and cancel carry the matching agreement, product type, cancellation date, and odometer.

**Cleanup:** Release this VIN's mappings and journal entries.

### TC-1.2 — Non-active agreement is not cancelled

**Preconditions:** P1–P6; an Expired agreement whose expiry is after the cancellation date and a successful quote.

**Steps:** Register the scenario and send the cancellation request.

**Expected:** HTTP 200; `not_cancelled`, `STATUS_NOT_ACTIVE`, `not_sent`, `retryable: false`, and the echoed correlation ID. The transformed contract identifies the expired agreement and the quote refund is `100.00`. The simulator records search and a correctly transformed quote, with no cancel.

**Cleanup:** Release this VIN's mappings and journal entries.

### TC-1.3 — Refund below the minimum is not cancelled

**Preconditions:** P1–P6; an active matching agreement and a 0.99 refund.

**Steps:** Register the scenario and send the cancellation request.

**Expected:** HTTP 200; `not_cancelled`, `REFUND_BELOW_MINIMUM`, `not_sent`, `retryable: false`, and the echoed correlation ID. The transformed contract identifies the active agreement and the quote refund is `0.99`. The simulator records search and a correctly transformed quote, with no cancel.

**Cleanup:** Release this VIN's mappings and journal entries.

### TC-1.4 — Temporary provider error is retryable

**Preconditions:** P1–P6; the provider search returns HTTP 503.

**Steps:** Register the scenario and send the cancellation request.

**Expected:** HTTP 200; `retry_later`, `PROVIDER_TEMPORARY_ERROR`, `not_sent`, `retryable: true`, and the echoed correlation ID. Contract and quote are null; the simulator records search only.

**Cleanup:** Release this VIN's mappings and journal entries.

The provider hop forwards the correlation ID in `x-upstream-trace-id`, verified against the live simulator journal.
