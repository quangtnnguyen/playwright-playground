# Contracts Routing cancellation API smoke

## 1. Availability and authentication

### TC-1.1 — Local configuration is available

**Preconditions:** Contracts Routing is available in `local`.

**Steps:** Read the local configuration summary.

**Expected:** HTTP 200 and an items list.

**Cleanup:** None.

### TC-1.2 — Non-active agreement is not cancelled

**Preconditions:** Flow prerequisites, integrator identity, healthy simulator, live route, and flow mode.

**Steps:** Register a fresh VIN with an Expired agreement and send a cancellation request.

**Expected:** HTTP 200; `not_cancelled`, `STATUS_NOT_ACTIVE`, `not_sent`, `retryable: false`, and the echoed correlation ID.

**Cleanup:** Release this VIN's simulator mappings and journal entries.

### TC-1.3 — Cancellation requires authentication

**Preconditions:** Real authentication is enabled; skip on bypass.

**Steps:** Send a cancellation request without a bearer token.

**Expected:** HTTP 401.

**Cleanup:** None.
