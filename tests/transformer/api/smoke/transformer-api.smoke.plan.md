# Transformer API smoke

## 1. Availability and authentication

### TC-1.1 — Transformer API is healthy

**Preconditions:** The Transformer API is available.

**Steps:** GET its health route.

**Expected:** HTTP 200 and JSON `status: "Healthy"`.

**Cleanup:** None.

### TC-1.2 — Administrator can list transformers

**Preconditions:** The `transformer-admin` identity is available.

**Steps:** List transformer configurations using the typed client.

**Expected:** HTTP 200 and a list body.

**Cleanup:** None.

### TC-1.3 — Transformer list requires authentication

**Preconditions:** Real authentication is enabled; skip on bypass.

**Steps:** Request the configuration list without a bearer token.

**Expected:** HTTP 401.

**Cleanup:** None.
