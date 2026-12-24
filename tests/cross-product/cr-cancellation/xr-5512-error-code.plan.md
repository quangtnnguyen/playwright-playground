# XR-5512 — TMIS's error code before its text in `message`

These cases are not legacy requests: their source is ticket XR-5512 (`fis-contracts-routing` contract v1.16). Where `message` holds the text of a TMIS error entry, the entry's code and `: ` come before it. Every `message` is cut to 254 characters. Cases are rows in `xr-5512-error-code.cases.ts`.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- Contracts Routing runs a build with XR-5512.
- The UAP transformers for TMIS search, quote and cancel responses return TMIS's text alone in `errorDescription`, without the code. The service adds the code. A transformer that also adds it makes the code appear twice (TC-1.2).
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, tenant T001), the quote refunds 250.00, and the cancel is accepted.

Each case changes one TMIS reply. A **search failure** has one search and no quote or cancel (`not_sent`); a **quote failure** has one search and quote and no cancel (`not_sent`); a **rejected cancel** is `cancel_failed`, `CANCEL_CASE_REJECTED`, `sent_failed` after one cancel. `message` is compared exactly.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract, which limits `message` to 254 characters, and the echoed correlation ID.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## Covered by other suites

| Reason or text                                               | Case                                                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `NO_CONTRACT_FOUND`, coded and fallback                      | `xr-5198-search` TC-8.1, TC-8.2                                                           |
| `PROVIDER_SEARCH_ERROR`, coded and fallback                  | `xr-5198-search` TC-8.4 to TC-8.6                                                         |
| `PROVIDER_QUOTE_ERROR`                                       | `xr-5199-quote` TC-4.4 to TC-4.6, TC-4.15, TC-4.16                                        |
| `PROVIDER_QUOTE_RETRY_24_HOURS`, coded and fallback          | `xr-5199-quote` TC-4.1 to TC-4.3, TC-4.14                                                 |
| `PROVIDER_AUTH_FAILURE`, `PROVIDER_CLIENT_ERROR` fixed texts | `xr-5198-search` TC-10.1, TC-10.2; `xr-5199-quote` TC-4.11; `xr-5540-quote-4xx` section 2 |

`UAP_ERROR` and `PROVIDER_TOKEN_FAILURE` texts are not compared end to end; the service's unit tests cover them. UAP's own error on a search is TC-5.7.

## 1. Code before the text, by reason

### TC-1.1 — Rejected cancel over HTTP 400 has the code and text

**Provider replies:** cancel 400 with VPP0099 `Synthetic rejection`. **Expected:** rejected cancel, message `VPP0099: Synthetic rejection`.

### TC-1.2 — Rejected product has the code and text

**Provider replies:** cancel 200, core product Failed with VPP0040 `Synthetic rejection`. **Expected:** rejected cancel, message `VPP0040: Synthetic rejection`.

### TC-1.3 — Unknown cancel result has the code and text

**Provider replies:** cancel 503 with VPP0099 `Synthetic service unavailable`. **Expected:** `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, message `VPP0099: Synthetic service unavailable`.

### TC-1.4 — Search timeout has the code and text

**Provider replies:** search 408 with VPP0099 `Synthetic request timeout`. **Expected:** search failure, `retry_later`, `PROVIDER_TIMEOUT`, the coded text.

### TC-1.5 — Search rate limit has the code and text

**Provider replies:** search 429 with VPP0099 `Synthetic rate limit`. **Expected:** search failure, `retry_later`, `PROVIDER_RATE_LIMITED`, the coded text.

### TC-1.6 — Quote temporary error has the code and text

**Provider replies:** quote 503 with VPP0099 `Synthetic service unavailable`. **Expected:** quote failure, `retry_later`, `PROVIDER_TEMPORARY_ERROR`, the coded text.

### TC-1.7 — T001 HTTP 500 with an error has the code and text

**Provider replies:** quote 500 with VPP0099 `Synthetic host failure`. **Expected:** quote failure, `retry_later`, `PROVIDER_QUOTE_RETRY_24_HOURS`, the coded text instead of the try-again-tomorrow text.

## 2. Text alone without a code

Each reply has one error entry with the text `Text only`; the message is `Text only`.

### TC-2.1 — Search error without a code is the text alone

**Provider replies:** search 200 `success: false`, entry without `code`. **Expected:** search failure, `PROVIDER_SEARCH_ERROR`.

### TC-2.2 — Quote error without a code is the text alone

**Provider replies:** quote 200 `success: false`, entry without `code`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`.

### TC-2.3 — Quote error with an empty code is the text alone

**Provider replies:** as TC-2.2 with code `''`. **Expected:** as TC-2.2.

### TC-2.4 — Rejected cancel with a null code is the text alone

**Provider replies:** cancel 400, code `null`. **Expected:** rejected cancel.

## 3. The first error with a text, with its own code

### TC-3.1 — Quote skips an entry without a text and its code

**Provider replies:** quote 200 `success: false`, entries VPP0001 without a text, then VPP0002 `Second entry`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0002: Second entry`.

### TC-3.2 — Search skips an entry without a text and its code

**Provider replies:** the entries of TC-3.1 on the search. **Expected:** search failure, `PROVIDER_SEARCH_ERROR`, message `VPP0002: Second entry`.

### TC-3.3 — Rejected cancel does not borrow the code of another entry

**Provider replies:** cancel 400, entries VPP0001 with an empty text, `Second entry` without a code, then VPP0003 `Third entry`. **Expected:** rejected cancel, message `Second entry`.

### TC-3.4 — Only the first of two errors with a text is returned

**Provider replies:** quote 200 `success: false`, VPP0001 `First entry`, VPP0002 `Second entry`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0001: First entry`.

## 4. The code as TMIS sent it

### TC-4.1 — A JSON number code is returned as its digits

**Provider replies:** cancel 400, code `400` as a JSON number. **Expected:** rejected cancel, message `400: Synthetic rejection`, without ER's 70000 or 80000 offset.

### TC-4.2 — A text that starts with its own code still gets the code

**Provider replies:** cancel 400, VPP0099 `VPP0099: Synthetic rejection`. **Expected:** rejected cancel, message `VPP0099: VPP0099: Synthetic rejection`. TMIS sent the first code inside its text, and the ticket keeps it.

## 5. Texts that get no code

### TC-5.1 — Top-level message of a search reply gets no code

**Provider replies:** search 503 with top-level code VPP0099 and message `Reply message`, no error entries. **Expected:** search failure, `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `Reply message`.

### TC-5.2 — Rejected cancel uses the top-level message when no error has a text

**Provider replies:** cancel 400 with message `Reply message` and an entry VPP0099 without a text. **Expected:** rejected cancel, message `Reply message`.

### TC-5.3 — Quote error with only a code is the unknown-error text

**Provider replies:** quote 200 `success: false`, entry VPP0099 without a text. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `Unknown Error from TMIS`.

### TC-5.4 — T001 HTTP 500 with only a code is the try-again-tomorrow text

**Provider replies:** quote 500, entry VPP0099 without a text. **Expected:** quote failure, `PROVIDER_QUOTE_RETRY_24_HOURS`, message `Cannot quote at this time, please try again tomorrow.`

### TC-5.5 — Status not active keeps the agreement status as its message

**Provider replies:** search agreement `Pending Review`. **Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`, one quote, no cancel, message `Pending Review`.

### TC-5.6 — Missing payee data keeps its fixed text

**Request changes:** reason Payoff; customer address line 1 removed. **Expected:** quote failure, `error`, `MISSING_PAYEE_DATA`, message `The selected payee is missing a required name or address part`.

### TC-5.7 — UAP's own search error gets no code

**Hook:** correlation ID prefix `uap-error-search-` makes the local stack answer the search with UAP's own Bad Gateway problem (`isUapError: true`, error entry code 502) instead of sending it, so TMIS is never called (needs P8). **Expected:** `retry_later`, `PROVIDER_TEMPORARY_ERROR`, `not_sent`, no TMIS call, message `The upstream server returned an invalid response` with no `502: ` before it.

## 6. Message cut to 254 characters

The TMIS texts are made of `x` and end in `Z`, so a cut message has lost its `Z`. Lengths include the code.

### TC-6.1 — A message of 254 characters is returned whole

**Provider replies:** quote error VPP0099 whose coded text has 254 characters. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, the whole coded text.

### TC-6.2 — A message of 255 characters loses its last one

**Provider replies:** as TC-6.1 with 255 characters. **Expected:** as TC-6.1, the first 254 characters.

### TC-6.3 — A long rejected cancel text is cut with its code in front

**Provider replies:** cancel 400, VPP0099 with a coded text of 1000 characters. **Expected:** rejected cancel, the first 254 characters, starting with the code.

### TC-6.4 — A long top-level message is cut too

**Provider replies:** search 503 with a top-level message of 300 characters and no error entries. **Expected:** search failure, `PROVIDER_TEMPORARY_ERROR`, the first 254 characters.
