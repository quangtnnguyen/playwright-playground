# XR-5540 — TMIS's error when the quote is answered with an HTTP 4xx

These cases are not legacy requests: their source is ticket XR-5540 (`fis-contracts-routing` contract v1.18). A quote answered with an HTTP 4xx that carries a TMIS error returns that error, as a 200 answer with an error does. Before the ticket it returned `PROVIDER_CLIENT_ERROR` with `Token Authentication Failure (HTTP <status>)`. Cases are rows in `xr-5540-quote-4xx.cases.ts`.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- TC-4.1 and TC-4.3 send the Mazda provider, whose tenant is T002, and need P7; without it each is reported as blocked.
- Contracts Routing runs a build with XR-5540. On an older build TC-1.1 to TC-1.7 and TC-4.2 fail with `PROVIDER_CLIENT_ERROR`; the other cases check what the ticket leaves unchanged and pass on both.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, tenant T001).

The **coded error** is one error entry VPP0099 `Sample error text`. **Two errors** are VPP0001 `First entry`, then VPP0002 `Second entry`: only the first may reach `message`. A **quote failure** has one search and one quote, no cancel (`not_sent`), and quote null. `message` is compared exactly.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract and the echoed correlation ID.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## Covered by other suites

| Rule                                                        | Case                             |
| ----------------------------------------------------------- | -------------------------------- |
| HTTP 400 error without a code is the text alone             | `xr-5199-quote` TC-4.18          |
| HTTP 400 with `success: false`, and for T002                | `xr-5199-quote` TC-4.24, TC-4.25 |
| HTTP 404 with an error                                      | `xr-5199-quote` TC-4.12          |
| T002 HTTP 400 not inforce is retry tomorrow                 | `xr-5199-quote` TC-4.14          |
| T001 HTTP 400 error VPP0018 Host Response is retry tomorrow | `xr-5199-quote` TC-4.20          |
| A 4xx that UAP made itself (HTTP 422) is `UAP_ERROR`        | `xr-5199-quote` TC-8.2           |
| Cancel HTTP 400 with an error is a rejected cancel          | `xr-5512-error-code` TC-1.1      |

An error in `contractErrors` is not checked end to end: UAP returns a TMIS 4xx body as TMIS sent it, and TMIS sends `errors`. The service's own tests cover it.

## 1. TMIS's error in a 4xx quote answer

Each case is a quote failure with `error`, `PROVIDER_QUOTE_ERROR`.

### TC-1.1 — HTTP 400 with a TMIS error is a quote error

**Provider replies:** quote 400 with the coded error. **Expected:** message `VPP0099: Sample error text`.

### TC-1.2 — HTTP 403 with a TMIS error is a quote error

**Provider replies:** quote 403 with the coded error. **Expected:** as TC-1.1.

### TC-1.3 — HTTP 422 with a TMIS error is a quote error

**Provider replies:** quote 422 with the coded error. **Expected:** as TC-1.1. UAP's own 422 is `UAP_ERROR` instead (`xr-5199-quote` TC-8.2).

### TC-1.4 — HTTP 400 error without a text uses the reply's message

**Provider replies:** quote 400 with message `Reply message` and an entry VPP0099 without a text. **Expected:** message `Reply message`.

### TC-1.5 — HTTP 400 error without any text is the unknown-error text

**Provider replies:** quote 400 with an entry VPP0099 without a text. **Expected:** message `Unknown Error from TMIS`.

### TC-1.6 — HTTP 400 with two TMIS errors returns only the first

**Provider replies:** quote 400 with two errors. **Expected:** message `VPP0001: First entry`.

### TC-1.7 — HTTP 400 skips a first error without a text and its code

**Provider replies:** quote 400 with VPP0001 without a text, then VPP0002 `Second entry`. **Expected:** message `VPP0002: Second entry`: the first error text, with its own code.

## 2. A 4xx quote answer without an error

Each case is a quote failure with `error`, `PROVIDER_CLIENT_ERROR`, message `Token Authentication Failure (HTTP <status>)`. The ticket keeps this text and leaves it as an open point; if it changes, only these cases and TC-6.1 change.

### TC-2.1 — HTTP 400 with an empty error list is a client error

**Provider replies:** quote 400, `errors: []`. **Expected:** the text with 400.

### TC-2.2 — HTTP 404 with an empty body object is a client error

**Provider replies:** quote 404, `{}`. **Expected:** the text with 404.

### TC-2.3 — HTTP 400 with only a top-level message is a client error

**Provider replies:** quote 400 with message `Reply message` and no `errors`. **Expected:** the text with 400: only an error entry counts as TMIS's error.

## 3. 401, 408 and 429 keep their own reasons

Each case is a quote failure whose reply has the coded error of TC-1.1, or two errors where the title says so. 401 has no such case: its message is a fixed text.

### TC-3.1 — HTTP 401 with a TMIS error is an authentication failure

**Provider replies:** quote 401. **Expected:** `error`, `PROVIDER_AUTH_FAILURE`, message `Token Authentication Failure`.

### TC-3.2 — HTTP 408 with a TMIS error is provider timeout

**Provider replies:** quote 408. **Expected:** `retry_later`, `PROVIDER_TIMEOUT`, message `VPP0099: Sample error text`.

### TC-3.3 — HTTP 429 with a TMIS error is rate limited

**Provider replies:** quote 429. **Expected:** `retry_later`, `PROVIDER_RATE_LIMITED`, message `VPP0099: Sample error text`.

### TC-3.4 — HTTP 408 with two TMIS errors returns only the first

**Provider replies:** quote 408 with two errors. **Expected:** `retry_later`, `PROVIDER_TIMEOUT`, message `VPP0001: First entry`.

### TC-3.5 — HTTP 429 with two TMIS errors returns only the first

**Provider replies:** quote 429 with two errors. **Expected:** `retry_later`, `PROVIDER_RATE_LIMITED`, message `VPP0001: First entry`.

## 4. The not-inforce rule in a 4xx quote answer

Each reply has the error 400 `contract is not inforce` first; the message is `400: contract is not inforce`.

### TC-4.1 — T002 HTTP 422 not inforce is retry tomorrow

Mazda provider, T002 (P7). **Provider replies:** quote 422. **Expected:** quote failure, `retry_later`, `PROVIDER_QUOTE_RETRY_24_HOURS`: the rule reads the error in the body, not the HTTP status.

### TC-4.2 — T001 HTTP 400 not inforce is a quote error

**Provider replies:** quote 400. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`. Only T002 retries tomorrow for this text.

### TC-4.3 — T002 HTTP 422 not inforce before another error is retry tomorrow

Mazda provider, T002 (P7). **Provider replies:** quote 422 with 400 `contract is not inforce`, then VPP0002 `Second entry`. **Expected:** as TC-4.1.

The opposite order is not a case: the service then retries tomorrow but returns the text of the other error, and the ticket does not say whether that is intended.

## 5. UAP's own 4xx

No separate case: `xr-5199-quote` TC-8.2.

## 6. The search is unchanged

### TC-6.1 — Search HTTP 400 with a TMIS error stays a client error

**Provider replies:** search 400 with the coded error. **Expected:** `error`, `PROVIDER_CLIENT_ERROR`, `not_sent`, message `Token Authentication Failure (HTTP 400)`, contract and quote null, one search, no quote or cancel.

### TC-6.2 — Search HTTP 400 with two TMIS errors stays a client error

**Provider replies:** search 400 with two errors. **Expected:** as TC-6.1: neither error is returned.

### TC-6.3 — Search HTTP 200 with two TMIS errors returns only the first

**Provider replies:** search 200, `success: false`, with two errors. **Expected:** `error`, `PROVIDER_SEARCH_ERROR`, `not_sent`, message `VPP0001: First entry`, contract and quote null, one search, no quote or cancel.

## 7. The cancel is unchanged

One error: `xr-5512-error-code` TC-1.1.

### TC-7.1 — Cancel HTTP 400 with two TMIS errors returns only the first

**Provider replies:** cancel 400 with two errors. **Expected:** `cancel_failed`, `CANCEL_CASE_REJECTED`, `sent_failed`, message `VPP0001: First entry`, one search, one quote, one cancel.
