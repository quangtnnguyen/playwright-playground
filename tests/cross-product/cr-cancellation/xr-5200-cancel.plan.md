# XR-5200 — TMIS cancel case

Migrated from the legacy Postman folder XR-5200 (`legacy-requests.txt`). Cases are rows in `xr-5200-cancel.cases.ts`; TC-8.13 and TC-10.1 are bespoke tests in `xr-5200-cancel.spec.ts`. Traceability: `traceability.md` § XR-5200.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`). TC-8.14 and TC-11.1 use a local stack hook and also need P8 (TMISFAULT provider, fault listener, active hooks); without it they are reported as blocked.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, VSA, Active, retail 1000, effective 2024-01-15), the quote refunds 250.00 (fee 25.00), and the cancel is accepted with reference `PWT-CANCEL`.
- The request is `cancellationRequest(vin)`: lender TMCC-FIS `28894464156139754`, reason Payoff, customer PWT Sample (1 Example Way, Example TX 75001), dealer PWT Dealer (2 Example Way, Example TX 75002), cancel date 2026-10-01, odometer 40000.
- The legacy request used lender `99999999999999999`, which matches no Contracts Routing record (channel FIS, Dealer payee). Cases that relied on that default set `lenderId: UNCONFIGURED_LENDER` explicitly and are marked _rewritten_.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract, the outcome table, the echoed correlation ID, and the correlation ID forwarded on every provider call. Reports attach `tmis-scenario.json` and `provider-calls.json`.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries. No persistent data is created.

## 1. Payee

### TC-1.1 — Non-TMCC lender pays the dealer

**Request changes:** unconfigured lender. **Expected:** `cancelled`, payee Dealer. _Rewritten:_ unconfigured lender set explicitly.

### TC-1.2 — TMCC-FIS payoff pays the customer

**Request changes:** reason Payoff. **Expected:** `cancelled`, payee Customer.

### TC-1.3 — TMCC-FIS other reason pays the lender

**Request changes:** reason Repossession. **Expected:** `cancelled`, payee Lender.

### TC-1.4 — Second TMCC-FIS lender follows the same payee rule

**Request changes:** lender Bass Pro `28894464156139755` (seeded by `cr-migrations` with its links), reason Repossession. **Expected:** `cancelled`, channel `TMCC-FIS`, payee Lender with Bass Pro's configured name and address. **Variant:** reason Payoff pays the Customer.

## 2. Payee details

AC03 (which party is the payee) is asserted inside these cases.

### TC-2.1 — Dealer payee details come from the request

**Request changes:** unconfigured lender. **Expected:** payee Dealer; the cancel call's `payeeDetails` are Selling Dealer, no address update, PWT Dealer, 2 Example Way, empty line 2, Example TX 75002. _Rewritten:_ unconfigured lender set explicitly; dealer data is the repository request data.

### TC-2.2 — Customer payee name is first and last name

**Request changes:** reason Payoff. **Expected:** payee Customer; `payeeDetails` are Customer, address update required, PWT Sample, 1 Example Way, empty line 2, Example TX 75001. _Rewritten:_ customer data is the repository request data.

### TC-2.3 — Lender payee details come from configuration

**Request changes:** reason Repossession. **Expected:** payee Lender; `payeeDetails` are Lender, address update required, Mazda Financial Services, PO Box 330, empty line 2, Williamsville NY 14231 (the configured lender address).

### TC-2.4 — Address line 2 is passed when present

**Request changes:** unconfigured lender; dealer address line 2 `Suite 5`. **Expected:** `payeeDetails.addressLine2` is `Suite 5`. _Rewritten:_ unconfigured lender set explicitly.

## 3. Payee choice

No cases: asserted inside the section 2 cases.

## 4. Incomplete payee data

A customer or lender payee with missing data is quoted and never cancelled: `error`, `MISSING_PAYEE_DATA`, `not_sent`, one quote call, no cancel call. A dealer payee is not validated (XR-5490): it is cancelled and the missing part is left out of `payeeDetails`. The legacy check of a lender without an address in configuration is excluded (it needs a migration-written lender; see `traceability.md`).

### TC-4.1 — Dealer without a name is cancelled

**Request changes:** unconfigured lender; dealer name removed. **Expected:** `cancelled`, payee Dealer, one cancel call with no `payeeName`. _Rewritten:_ unconfigured lender set explicitly; legacy expected `MISSING_PAYEE_DATA`.

### TC-4.2 — Dealer without address, city, or state is cancelled

**Request changes:** unconfigured lender; dealer address line 1 removed. **Variants** (the same VIN, the base request with only the variant's changes): without dealer city, without dealer state and without dealer ZIP. Each is `cancelled` with one cancel call whose `payeeDetails` have no key for the removed part. _Rewritten:_ unconfigured lender set explicitly; legacy expected `MISSING_PAYEE_DATA`.

### TC-4.3 — TMCC-FIS payoff customer without an address is missing payee data

**Request changes:** reason Payoff; customer address line 1 removed.

## 5. Payee on rejected and unknown answers

### TC-5.1 — Payee is set when the cancel is rejected

**Provider replies:** cancel `httpError(400, 'Synthetic rejection')`. **Request changes:** unconfigured lender. **Expected:** `cancel_failed`, `CANCEL_CASE_REJECTED`, `sent_failed`, one cancel call, payee Dealer. _Rewritten:_ unconfigured lender set explicitly.

### TC-5.2 — Payee is set when the result is unknown

**Provider replies:** cancel `httpError(503, 'Synthetic service unavailable')`. **Request changes:** unconfigured lender. **Expected:** `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, not retryable, one cancel call, payee Dealer. _Rewritten:_ unconfigured lender set explicitly.

## 6. What reaches TMIS

### TC-6.1 — Cancel body carries the standard fields and the three additions

**Request changes:** unconfigured lender. **Expected:** one cancel call whose body has the case VIN, cancel date 2026-10-01, odometer 40000, received date today, empty case number and user ID, reason `Account Paid In Full`, agreement PWT00001 (VSA), contact Lender / FIS / `ersclsupport@smartclaimslender.com`, the dealer payee details of TC-2.1, loan status `Lien Release Provided`, and no other field. _Rewritten:_ unconfigured lender set explicitly; agreement PWT00001 replaces V00000001.

### TC-6.2 — Cancel reason is translated by UAP

**Request changes:** unconfigured lender; reason Repossession. **Expected:** the cancel reason reaches TMIS as `Repossession`. **Variants:** Payoff → `Account Paid In Full`; Total Loss, Customer Request, Other, Charge Off unchanged; Abandon and Lien Loss → `Other`. _Rewritten:_ unconfigured lender set explicitly.

### TC-6.3 — Cancel reason label overrides the reason

**Request changes:** unconfigured lender; reason Payoff, label Prepaid. **Expected:** the reason reaches TMIS as `Account Paid In Full`. **Variants** (reason Repossession): label Probate → `Probate/Customer Deceased/Trust`; label `Lender Own Label` unchanged. _Rewritten:_ unconfigured lender set explicitly.

### TC-6.4 — TMCC-FIS payoff with a Prepaid label still pays the customer

**Request changes:** reason Payoff, label Prepaid. **Expected:** payee Customer; `payeeDetails.refundPayableTo` Customer.

### TC-6.5 — Contact name is the TMCC-FIS channel

**Request changes:** reason Payoff. **Expected:** `contactDetails.contactName` is `TMCC-FIS`.

### TC-6.6 — Label Lease Early Termination is translated

**Request changes:** reason Repossession, label `Lease Early Termination`. **Expected:** one cancel call; the reason reaches TMIS as `Lease Early Termination/Voluntary Surrender`.

### TC-6.7 — Label Skip is translated

**Request changes:** reason Repossession, label `Skip`. **Expected:** one cancel call; the reason reaches TMIS as `Skip Charge Off`.

### TC-6.8 — Label Fraud is translated

**Request changes:** reason Repossession, label `Fraud`. **Expected:** one cancel call; the reason reaches TMIS as `Other`.

## 7. No retry

### TC-7.1 — Cancel is never retried

**Provider replies:** cancel `httpError(503, 'Synthetic service unavailable')`. **Expected:** `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, not retryable, exactly one cancel call.

## 8. Reading the cancel answer

Unknown results below are `error`, `CANCEL_RESULT_UNKNOWN`, `unknown`, not retryable, one cancel call. Rejections are `cancel_failed`, `CANCEL_CASE_REJECTED`, `sent_failed`, one cancel call.

### TC-8.1 — Accepted cancel is cancelled

**Provider replies:** cancel `cancelAccepted('430005001')`. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, reference 430005001, one cancel call.

### TC-8.2 — TMIS 4xx is rejected

**Provider replies:** cancel `httpError(400, 'Synthetic rejection')`. **Expected:** rejected.

### TC-8.3 — success false is rejected

**Provider replies:** cancel 200 `{ success: false, errors: [] }`. **Expected:** rejected.

### TC-8.4 — Errors in a 200 answer are rejected

**Provider replies:** cancel 200 with only `errors` VPP0118 `payeeDetails.payeeName is required`. **Expected:** rejected; the message includes the TMIS text.

### TC-8.5 — Product Failed is rejected

**Provider replies:** cancel `cancelRejected()` (core product Failed, VPP0040). **Expected:** rejected.

### TC-8.6 — Mixed product results are unknown

**Provider replies:** cancel `mixedProducts('430005006')` (core Success, SGI Failed). **Expected:** unknown.

### TC-8.7 — Empty body is unknown

**Provider replies:** cancel `raw('')`. **Expected:** unknown.

### TC-8.8 — Unreadable body is unknown

**Provider replies:** cancel `raw('<html>not json</html>')`. **Expected:** unknown.

### TC-8.9 — HTTP 408 is unknown

**Provider replies:** cancel `httpError(408)`. **Expected:** unknown.

### TC-8.10 — HTTP 429 is unknown

**Provider replies:** cancel `httpError(429, 'Synthetic rate limit')`. **Expected:** unknown.

### TC-8.11 — HTTP 500 is unknown

**Provider replies:** cancel `httpError(500)`. **Expected:** unknown.

### TC-8.12 — HTTP 503 is unknown

**Provider replies:** cancel `httpError(503, 'Synthetic service unavailable')`. **Expected:** unknown.

### TC-8.13 — No answer within the cancel timeout is unknown

Bespoke, `@timing` (about 9 s). **Provider replies:** cancel `slow(9000, cancelAccepted('430005013'))`, beyond UAP's 7 s cancel timeout. **Expected:** unknown.

### TC-8.14 — Token failure is retry later

**Hook:** correlation ID prefix `token-fault-cancel-` sends the cancel call to TMISFAULT, whose token request is refused (needs P8). **Expected:** `retry_later`, `PROVIDER_TOKEN_FAILURE`, `not_sent`, no cancel call at the simulator.

### TC-8.15 — HTTP 500 with a TMIS error is unknown with its text

**Provider replies:** cancel HTTP 500 with error E1 `Invalid`. **Expected:** unknown, message `E1: Invalid`, quote refund `250.00`.

### TC-8.16 — SGI success alone is cancelled

**Provider replies:** cancel 200 with only `sgiResponse`: Success, reference S1, cancellation status Pending. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, reference S1; the message includes `(Sgi) Cancellation Status=Pending`.

### TC-8.17 — Core Failed with SGI Success is unknown

**Provider replies:** cancel 200 with core Failed (VPP0040) and SGI Success (S1). **Expected:** unknown, as TC-8.6. The error code `MIXED_PRODUCT_RESULT` is still a proposed name, so it is not asserted.

### TC-8.18 — success true alone is cancelled without a reference

**Provider replies:** cancel 200 `{ success: true }`. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, empty reference.

### TC-8.19 — TMIS HTTP 404 is rejected

**Provider replies:** cancel `httpError(404, 'Synthetic not found')`. **Expected:** rejected, message `404: Synthetic not found`.

### TC-8.20 — TMIS HTTP 422 is rejected

**Provider replies:** cancel `httpError(422, 'Synthetic unprocessable')`. **Expected:** rejected, message `422: Synthetic unprocessable`. Only UAP's own 422 is unknown (TC-11.2).

### TC-8.21 — Product Failed with success true is rejected

**Provider replies:** cancel 200 with `success: true` and core Failed (VPP0040), no other product. **Expected:** rejected, message `VPP0040: Synthetic rejection`.

### TC-8.22 — Dropped connection is unknown

**Provider replies:** cancel `dropped()`. **Expected:** unknown, one cancel call.

### TC-8.23 — HTTP 504 after a successful search and quote is unknown

**Provider replies:** search and quote as in `happyPath()`; cancel `httpError(504, 'Synthetic gateway timeout')`. **Expected:** HTTP 200 with unknown, message `504: Synthetic gateway timeout`, quote refund `250.00` and fee `25.00`; one search, one quote and one cancel call.

## 9. A rejected cancel keeps the quote

### TC-9.1 — Rejected cancel keeps the quote

**Provider replies:** cancel `httpError(400, 'Synthetic rejection')`. **Expected:** rejected; quote refund `250.00`, fee `25.00`.

## 10. Unknown results are logged

### TC-10.1 — Unknown result logs the error entry

Bespoke. **Provider replies:** cancel `httpError(500, 'Synthetic cancel server error')`. **Request changes:** unconfigured lender. **Expected:** unknown, payee Dealer; the local log view (`/__local/logs`) has exactly one `cancellation_request` entry for the correlation ID, at ERROR level, with reason `CANCEL_RESULT_UNKNOWN`, product type VSC, payee Dealer, and `vin` present but null; its UAP calls are search, quote, and cancel. _Rewritten:_ unconfigured lender set explicitly.

## 11. UAP's own answers

### TC-11.1 — UAP-made 4xx is UAP_ERROR and not sent

**Hook:** correlation ID prefix `uap-reject-cancel-` sends the cancel call to UAP without a VIN, so UAP's own validation refuses it (needs P8). **Expected:** `error`, `UAP_ERROR`, `not_sent`, no cancel call.

### TC-11.2 — UAP 422 is unknown

**Provider replies:** cancel `jsonNull()`: the response transformer passes it, and UAP's cancel response schema rejects it. **Expected:** unknown.

### TC-11.3 — TMIS 401 is an authentication failure and not sent

**Provider replies:** cancel `httpError(401, 'Token Authentication Failure')`. **Expected:** `error`, `PROVIDER_AUTH_FAILURE`, `not_sent`, one cancel call.

## 12. TMIS text is returned unchanged

### TC-12.1 — TMIS text is returned unchanged

**Provider replies:** cancel 200 `{ success: false, errors: [VPP0050 'Synthetic cancel rejection text'] }`. **Expected:** `cancel_failed`, `CANCEL_CASE_REJECTED`, message `VPP0050: Synthetic cancel rejection text` (the text is not in the reason code).
