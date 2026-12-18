# UAP configuration API smoke

## 1. Availability and authentication

### TC-1.1 — Configuration API is healthy

**Preconditions:** The configuration API is available.

**Steps:** GET its health route.

**Expected:** HTTP 200 and JSON `status: "Healthy"`.

**Cleanup:** None.

### TC-1.2 — Administrator can list providers

**Preconditions:** The `uap-config-admin` identity is available.

**Steps:** List providers using the typed client.

**Expected:** HTTP 200 and a list body.

**Cleanup:** None.

### TC-1.3 — Provider list requires authentication

**Preconditions:** Real authentication is enabled; skip on bypass.

**Steps:** Request the provider list without a bearer token.

**Expected:** HTTP 401.

**Cleanup:** None.
