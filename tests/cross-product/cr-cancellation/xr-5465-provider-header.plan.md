# XR-5465 — The integration comes from providerId; X-Api-Provider is ignored

These cases are not legacy requests. Their source is ticket XR-5465: callers no longer send `X-Api-Provider`, the service takes the integration from the provider item that `providerId` names and ignores the header if it is sent, an unknown `providerId` is 404 whatever the header says, and the checks keep their order. Sections are numbered by the ticket's acceptance criteria. Cases are rows in `xr-5465-provider-header.cases.ts`.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`), and P7 for TC-1.6.
- Contracts Routing runs a build with XR-5465 (`fis-contracts-routing` `d341499` or later, contract v1.14).
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001), the quote refunds 250.00, and the cancel is accepted. The request is the default: reason Payoff, lender `28894464156139754`.
- **No header by default.** The typed client sends `X-Api-Provider: TMIS`, so every case removes it. A case without the header is the request under test.
- **Header variants** send the same request again with only the header changed. They must return the case's status and body, except `correlationId` (`sameBodyAsCase`), and add the same provider calls: one search, quote and cancel for a 200, none for a 4xx.
- **Spaces only.** HTTP parsers strip the whitespace around a header value, so a `'   '` header reaches the service as an empty value.
- **Payees:** Toyota, Lexus and Mazda are linked to the default lender (TMCC-FIS), so the customer is paid for Payoff. Premier Protection, Guaranteed Auto Protection and IBEX have no link, so the dealer is paid.
- **UAP header (AC 9).** UAP selects the provider by the `X-Api-Provider` it receives from Contracts Routing. Recorded TMIS calls under the case's trace ID therefore show that UAP received a code that maps to TMIS, also when the caller sent `ALLSTATE`. The service test `test_uap_gets_the_integrations_code_never_the_callers_header` asserts the value itself.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract (on 200) or the problem details (on 4xx). Problem titles must be published in contract v1.14, which has no `Provider.Unsupported` (AC 7). Every case also checks that the supplied correlation ID is echoed.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. The header is not required

Every case: no header, `cancelled`, one search, quote and cancel. The `cancellation_resolved` log entry names the provider and `integration` `TMIS`, and there is one `uap_call` entry per operation. **Variant:** `X-Api-Provider: TMIS`, the same response.

### TC-1.1 — Toyota without the header is cancelled as with TMIS

**Request changes:** none (provider `14868882622884533813`). **Expected:** payee Customer.

### TC-1.2 — Lexus without the header is cancelled as with TMIS

**Request changes:** providerId `14868882622884533874`. **Expected:** payee Customer.

### TC-1.3 — Premier Protection without the header is cancelled as with TMIS

**Request changes:** providerId `14439473524073514518`. **Expected:** payee Dealer.

### TC-1.4 — Guaranteed Auto Protection without the header is cancelled as with TMIS

**Request changes:** providerId `14868882622884667049`. **Expected:** payee Dealer.

### TC-1.5 — IBEX without the header is cancelled as with TMIS

**Request changes:** providerId `14868882622884667163`. **Expected:** payee Dealer.

### TC-1.6 — Mazda without the header is cancelled as with TMIS

**Request changes:** providerId `14439473524072747789` (T002). Requires P7. **Expected:** payee Customer.

## 2. The header is ignored

### TC-2.1 — Any header value answers as no header

**Request changes:** none. **Expected:** `cancelled`, payee Customer. **Variants:** `TMIS`, `ALLSTATE`, `''`, `'   '`. Each returns the same response and adds one search, quote and cancel. The `ALLSTATE` variant shows that a configured provider of another integration than the header is no longer 404 (AC 5), and that TMIS is still reached (AC 9).

## 3. providerId resolution

Every case: no provider call, and no `uap_call` log entry (AC 8).

### TC-3.1 — Unknown provider is 404 whatever the header

**Request changes:** providerId `20000000000000009`. **Expected:** 404 `Provider.NotFound`, detail `The provider with identifier '20000000000000009' is not configured`. **Variants:** `TMIS`, `ALLSTATE`; each returns the same response.

### TC-3.2 — providerId that cannot be a key is 404

**Request changes:** providerId `14868882622884533813#X`. **Expected:** 404 `Provider.NotFound`, with that id in the detail. **Variants:** 64 nines (the longest key, unknown), 65 nines, 100 nines (the longest the schema allows). Each is 404, and the detail names its id.

### TC-3.3 — providerId that fails the schema is 400

**Request changes:** providerId `''`. **Expected:** 400 `General.Validation` listing `providerId`. **Variants:** a leading space, a trailing space, 101 nines. Each is 400 and lists `providerId`.

## 4. Rejected provider

No e2e case. A provider item rejected when the configuration loads (500 `General.Unexpected`, AC 4) can't be produced on `fis-local` without changing Contracts Routing configuration, which the constitution forbids. The service test `test_a_rejected_provider_is_500_whatever_the_header` covers it.

## 5. Check order

An unusable configuration snapshot (check 3) is not produced here, for the same reason as section 4. The service tests `test_the_header_never_changes_the_order_of_the_checks` and `test_empty_table_fails_closed_as_provider_not_found` cover it.

### TC-5.1 — Missing token is 401 whatever the header

**Request changes:** no bearer token, X-Api-Provider `ALLSTATE`. **Expected:** 401 `Caller.Unauthorized`. **Variants:** no header, `''`; each returns the same response. Skipped on a bypass surface.

### TC-5.2 — Invalid body is 400 whatever the header

**Request changes:** cancelReason `Prepaid`, X-Api-Provider `ALLSTATE`. **Expected:** 400 `General.Validation` listing `cancelReason`. **Variants:** no header and `''`, each returning the same response. A third variant also sets providerId `20000000000000009`. It still gets 400 `General.Validation` and not 404, because the schema check runs before the provider check.

### TC-5.3 — Body that is not a JSON object is 400

**Request:** no header, body `[]`. **Expected:** 400 `General.Validation`; no UAP call in the log. **Variants:** the bodies `"PWT text"` and `5`.

## 6. Logs

The header value `PWT-XR5465-HEADER-VALUE` is searched for in the 300 most recent log rows, whatever their correlation ID.

### TC-6.1 — Header value is not logged on a cancelled request

**Request changes:** X-Api-Provider `PWT-XR5465-HEADER-VALUE`. **Expected:** `cancelled`, payee Customer. `cancellation_resolved` names `integration` `TMIS`. `cancellation_request` is written once, with exactly its twelve keys besides the log envelope. The header value is in no log row.

### TC-6.2 — Header value is not logged on a rejected request

**Request changes:** providerId `20000000000000009`, X-Api-Provider `PWT-XR5465-HEADER-VALUE`. **Expected:** 404 `Provider.NotFound`. `cancellation_request` is written once, with exactly its twelve keys. There is no `uap_call` entry, and the header value is in no log row.

## Acceptance criteria not covered here

- AC 11 (a request valid today is unchanged): every other suite still sends `X-Api-Provider: TMIS` and must keep its results.
- AC 12.9: `xr-5197-contract` TC-7.1 and TC-7.2 are rewritten to the new rule.
