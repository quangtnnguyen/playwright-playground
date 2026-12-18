# UAP proxy runtime smoke

## 1. Availability and authentication

### TC-1.1 — Proxy runtime is healthy

**Preconditions:** The proxy runtime is available.

**Steps:** GET `/health`.

**Expected:** HTTP 200 and JSON `status: "Healthy"`.

**Cleanup:** None.

### TC-1.2 — Integrator can search through TMIS

**Preconditions:** The integrator identity, healthy simulator, and live route are available.

**Steps:** Register an empty-search scenario for a fresh VIN and send a TMIS search through the proxy.

**Expected:** HTTP 200 with a contracts list; the simulator records the search for that VIN.

**Cleanup:** Release this VIN's simulator mappings and journal entries.

### TC-1.3 — TMIS search requires authentication

**Preconditions:** Real authentication is enabled; skip on bypass.

**Steps:** Send a TMIS search without a bearer token.

**Expected:** HTTP 401.

**Cleanup:** None.
