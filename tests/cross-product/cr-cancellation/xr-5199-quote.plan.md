# XR-5199 — TMIS refund quote

Migrated from the legacy Postman folder XR-5199 (`legacy-requests.txt`). Cases are rows in `xr-5199-quote.cases.ts`. Traceability: `traceability.md` § XR-5199.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- **T002 cases** (TC-4.3, TC-4.5, TC-4.7, TC-4.14, TC-4.15, TC-4.21, TC-4.25, TC-4.27) send the Mazda provider `14439473524072747789`, whose tenant (T002) comes from the provider configuration. They need P7 (the Mazda provider and its link to lender `28894464156139754` in Contracts Routing); without it they are reported as blocked.
- TC-4.13 and TC-4.29 use a local stack hook and need P8; without it it is reported as blocked.
- TC-4.22 needs P9 (raised search and quote timeouts); without it it is reported as blocked.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, VSA, Active, expires 2029-01-15), the quote refunds 250.00 (fee 25.00, 25.0 percent, admin 50.00, dealer 100.00), and the cancel is accepted. The cancel date is 2026-10-01.
- A **quote failure** below is quoted once and never cancelled (`not_sent`, one quote call, no cancel call).
- Exact decimal amounts such as `0.50` are sent with `exact()` so their JSON text is kept.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract, the outcome table, the echoed correlation ID, and the correlation ID forwarded on every provider call. Reports attach `tmis-scenario.json` and `provider-calls.json`.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Rules before and after the quote

### TC-1.1 — Expired before the cancel date is not quoted

**Provider replies:** search agreement Expired, expires 2026-09-30. **Expected:** `not_cancelled`, `EXPIRED_BEFORE_CANCEL_DATE`, quote null, no quote or cancel call.

### TC-1.2 — Expired on the cancel date is not quoted

**Provider replies:** search agreement Expired, expires 2026-10-01. **Expected:** as TC-1.1.

### TC-1.3 — Expired without an expiry date is quoted

**Provider replies:** search agreement Expired without `expirationDate`. **Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`, one quote, no cancel.

### TC-1.4 — Expired after the cancel date is quoted, not cancelled

**Provider replies:** search agreement Expired, expires 2027-01-01. **Expected:** `STATUS_NOT_ACTIVE`, refund `250.00`, one quote, no cancel.

### TC-1.5 — Already cancelled takes the refund from the search

**Provider replies:** search agreement Cancelled with `cancellation()` details. **Expected:** `not_cancelled`, `ALREADY_CANCELLED`, no quote or cancel call; refund `125.50`, fee `25.00`, provider cancel date 2026-09-01.

### TC-1.6 — Already cancelled without details leaves them null

**Provider replies:** search agreement Cancelled without details. **Expected:** `ALREADY_CANCELLED`, `not_sent`, message null, no quote or cancel call; quote null, provider cancel date null, resolution code `Cancelled`, resolution description `Contract cancelled in provider's system. TMIS gave no refund or fee.` (XR-5550; an older build returns `Cancelled`).

### TC-1.7 — Rejected status is not active

**Provider replies:** search agreement Rejected. **Expected:** `STATUS_NOT_ACTIVE`, one quote, no cancel.

### TC-1.8 — Unrecognised status is not active

**Provider replies:** search agreement `Pending Review`. **Expected:** `STATUS_NOT_ACTIVE`, one quote, no cancel.

### TC-1.9 — Not active with a refund under one dollar is status not active

**Provider replies:** search agreement Expired, expires 2027-01-01; quote `refund(exact('0.50'))`. **Expected:** `STATUS_NOT_ACTIVE` (not the minimum), refund `0.50`.

### TC-1.10 — Refund 0.99 is below the minimum

**Provider replies:** quote `refund(exact('0.99'))`. **Expected:** `not_cancelled`, `REFUND_BELOW_MINIMUM`, refund `0.99`, no cancel.

### TC-1.11 — Refund 1.00 reaches the cancel

**Provider replies:** quote `refund(exact('1.00'))`. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, refund `1.00`, one quote and one cancel.

### TC-1.12 — Refund 1.99 reaches the cancel

**Provider replies:** quote `refund(exact('1.99'))`. **Expected:** `cancelled`, refund `1.99`, one quote and one cancel.

### TC-1.13 — Status in capitals is not active

**Provider replies:** search agreement `ACTIVE`. **Expected:** `STATUS_NOT_ACTIVE`, message and contract status `ACTIVE`, one quote, no cancel: only the exact text `Active` is cancelled.

### TC-1.14 — Already cancelled falls back to the customer refund amount

**Provider replies:** search agreement Cancelled, details without `customerQuotedRefundAmount` and with `customerRefundAmount` 700. **Expected:** `ALREADY_CANCELLED`, refund `700.00`, no quote or cancel call.

### TC-1.15 — Voided status is not active

**Provider replies:** search agreement Voided. **Expected:** `STATUS_NOT_ACTIVE`, contract status and mapped status Voided, one quote, no cancel.

## 2. Configured minimum

No cases: the minimum comes from configuration (out of scope, see `traceability.md`).

## 3. Amounts

### TC-3.1 — StoneEagle refund is the customer refund amount

**Provider replies:** quote source StoneEagle, customer refund 200, total 250. **Expected:** refund `200.00`.

### TC-3.2 — StoneEagle without a customer refund falls back

**Provider replies:** quote source StoneEagle without `customerRefundAmount`, total 250. **Expected:** refund `250.00`.

### TC-3.3 — Other source refund is the total customer refund

**Provider replies:** quote source Core, customer refund 200, total 250. **Expected:** refund `250.00`.

### TC-3.4 — Returns fee, percent, and obligations

**Expected:** refund `250.00`, fee `25.00`, percent `25.0`, provider obligation `50.00`, dealer obligation `100.00`.

### TC-3.5 — Missing refund percentage is null and still cancels

**Provider replies:** quote without `refundPercentage`. **Expected:** `cancelled`, refund `250.00`, percent null, one quote and one cancel.

### TC-3.6 — Null refund percentage is null and still cancels

**Provider replies:** quote with `refundPercentage: null`. **Expected:** as TC-3.5.

### TC-3.7 — Refund percentage above 100 stops before the cancel

**Provider replies:** quote with `refundPercentage: 150`. **Expected:** `error`, `PROVIDER_QUOTE_ERROR`, `not_sent`, one quote and no cancel. The message is `The provider's refund percentage is outside 0 to 100`.

The rule is the user's decision and follows legacy ER (TC-026); XR-5199 does not state it yet.

### TC-3.8 — Negative refund percentage stops before the cancel

**Provider replies:** quote with `refundPercentage: -5`. **Expected:** as TC-3.7.

## 4. Quote failures by tenant

Retry tomorrow below is `retry_later`, `PROVIDER_QUOTE_RETRY_24_HOURS`. Its message is TMIS's `<code>: <text>`, or `Cannot quote at this time, please try again tomorrow.` when TMIS gave no error text.

_Rewritten_ (TC-4.2 to TC-4.6, TC-4.10, TC-4.14 to TC-4.16): since XR-5512 the message has TMIS's error code before its text; legacy expected the text alone, or the try-again-tomorrow text.

### TC-4.1 — T001 HTTP 500 is retry tomorrow

**Provider replies:** quote `httpError(500)`. **Expected:** quote failure, retry tomorrow, the try-again-tomorrow message.

### TC-4.2 — T001 error VPP0018 Host Response is retry tomorrow

**Provider replies:** quote `quoteFailed('VPP0018', 'Host Response')`. **Expected:** quote failure, retry tomorrow, message `VPP0018: Host Response`.

### TC-4.3 — T002 error 400 not inforce is retry tomorrow

T002 (P7). **Provider replies:** quote `quoteFailed('400', 'contract is not inforce')`. **Expected:** quote failure, retry tomorrow, message `400: contract is not inforce`.

### TC-4.4 — T001 error 400 is a quote error

**Provider replies:** quote `quoteFailed('400', 'Synthetic quote error')`. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`, message `400: Synthetic quote error`.

### TC-4.5 — T002 error VPP0018 is a quote error

T002 (P7). **Provider replies:** quote `quoteFailed('VPP0018', 'Host Response')`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0018: Host Response`.

### TC-4.6 — success false is a quote error

**Provider replies:** quote `quoteFailed('VPP0030', 'Odometer reading is less than the sale odometer')`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0030: Odometer reading is less than the sale odometer`.

### TC-4.7 — T002 HTTP 500 is a temporary error

T002 (P7). **Provider replies:** quote `httpError(500)`. **Expected:** quote failure, `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `Cannot quote at this time, please try again later.`

### TC-4.8 — HTTP 503 is a temporary error

**Provider replies:** quote `httpError(503, 'Synthetic service unavailable')`. **Expected:** quote failure, `PROVIDER_TEMPORARY_ERROR`, the message includes the TMIS text.

### TC-4.9 — HTTP 408 is provider timeout

**Provider replies:** quote `httpError(408)`. **Expected:** quote failure, `retry_later`, `PROVIDER_TIMEOUT`, the later-retry message.

### TC-4.10 — HTTP 429 is rate limited

**Provider replies:** quote `httpError(429, 'Synthetic rate limit')`. **Expected:** quote failure, `retry_later`, `PROVIDER_RATE_LIMITED`, message `429: Synthetic rate limit`.

### TC-4.11 — HTTP 401 is an authentication failure without a resend

**Provider replies:** quote `httpError(401, 'Token Authentication Failure')`. **Expected:** quote failure, `error`, `PROVIDER_AUTH_FAILURE`, message `Token Authentication Failure`.

### TC-4.12 — HTTP 404 with a TMIS error is a quote error

**Provider replies:** quote `httpError(404, 'Synthetic not found')`. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`, message `404: Synthetic not found`. _Rewritten:_ since XR-5540 a 4xx answer returns TMIS's error; legacy expected `PROVIDER_CLIENT_ERROR`, which a 4xx without an error still returns (`xr-5540-quote-4xx` section 2).

### TC-4.13 — Token failure is retry later

**Hook:** correlation ID prefix `token-fault-quote-` sends the quote to TMISFAULT, whose token request is refused (needs P8). **Expected:** `retry_later`, `PROVIDER_TOKEN_FAILURE`, `not_sent`, no quote or cancel at the simulator.

### TC-4.14 — T002 HTTP 400 not inforce is retry tomorrow

T002 (P7). **Provider replies:** quote `httpError(400, 'contract is not inforce')`. **Expected:** quote failure, retry tomorrow, message `400: contract is not inforce`.

### TC-4.15 — Errors and no values is a quote error

T002 (P7). **Provider replies:** quote `success: true` without refund, fee, or obligations, and an errors entry VPP0018 `Resource access exception has occured.` **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0018: Resource access exception has occured.`

### TC-4.16 — T001 error VPP0018 with other text is a quote error

**Provider replies:** quote `quoteFailed('VPP0018', 'Resource access exception has occured.')`. **Expected:** quote failure, `PROVIDER_QUOTE_ERROR`, message `VPP0018: Resource access exception has occured.`

### TC-4.17 — Dropped connection is a temporary error

**Provider replies:** quote `dropped()`. **Expected:** quote failure, `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `502: The upstream server returned an invalid response`. UAP answers with its own 502 but does not mark a failed provider call as a UAP error, so its text gets the code like a TMIS error.

### TC-4.18 — HTTP 400 with a TMIS reason is a quote error

**Provider replies:** quote HTTP 400 with one error, `Cancel date is before purchase date`, and no code. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`, message `Cancel date is before purchase date`.

AC 4 asks for the quote error because its first matching row wins, and "other HTTP 4xx" only catches what no earlier row matched (XR-5540). Legacy ER showed TMIS's reason (V2-005).

### TC-4.19 — T001 error 400 not inforce is a quote error

**Provider replies:** quote `quoteFailed('400', 'contract is not inforce')`. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`, message `400: contract is not inforce`. Only T002 retries tomorrow for this text (TC-4.3).

### TC-4.20 — T001 HTTP 400 error VPP0018 Host Response is retry tomorrow

**Provider replies:** quote HTTP 400 with error VPP0018 `Host Response`. **Expected:** quote failure, retry tomorrow, message `VPP0018: Host Response`.

### TC-4.21 — T002 HTTP 503 is a temporary error

T002 (P7). **Provider replies:** quote `httpError(503, 'Synthetic service unavailable')`. **Expected:** quote failure, `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `503: Synthetic service unavailable`.

### TC-4.22 — No answer within the quote timeout is provider timeout

`@timing` (about 12 s, needs P9). **Provider replies:** quote `slow(14_000, quote())`, beyond Contracts Routing's 12 s quote timeout. **Expected:** quote failure, `retry_later`, `PROVIDER_TIMEOUT`.

### TC-4.23 — HTTP 400 with a coded TMIS error is a quote error

**Provider replies:** quote HTTP 400 with the error `VPP0030 Synthetic odometer` and no `success` key. **Expected:** quote failure, `error`, `PROVIDER_QUOTE_ERROR`, message `VPP0030: Synthetic odometer`.

### TC-4.24 — HTTP 400 with success false and a coded error is a quote error

**Provider replies:** as TC-4.23, with `success: false`. **Expected:** as TC-4.23.

### TC-4.25 — T002 HTTP 400 with a coded TMIS error is a quote error

Mazda provider, T002 (P7). **Provider replies:** as TC-4.23. **Expected:** as TC-4.23.

### TC-4.26 — T001 error VPP0018 without quote values is retry tomorrow

**Provider replies:** quote `success: true` without refund, fee, or obligations, and an errors entry VPP0018 `Host Response`. **Expected:** quote failure, retry tomorrow, message `VPP0018: Host Response`.

### TC-4.27 — T002 error 400 without quote values is retry tomorrow

T002 (P7). **Provider replies:** as TC-4.26, with the error 400 `contract is not inforce`. **Expected:** quote failure, retry tomorrow, message `400: contract is not inforce`.

### TC-4.28 — T001 errors and no values is a quote error

**Provider replies:** as TC-4.15, for T001. **Expected:** as TC-4.15.

### TC-4.29 — Token HTTP 503 is retry later

Bespoke. **Hook:** as TC-4.13, while the fault listener answers token requests with 503 (needs P8; restored to 401 afterwards). **Expected:** `retry_later`, `PROVIDER_TOKEN_FAILURE`, `not_sent`; contract PWT00001, quote null; one search, no quote or cancel at the simulator; the listener served at least one 503.

### TC-4.30 — T001 error VPP0018 with a number before Host Response is retry tomorrow

**Provider replies:** quote `quoteFailed('VPP0018', '12345678 Host Response')`. **Expected:** quote failure, retry tomorrow, message `VPP0018: 12345678 Host Response`.

## 5. A quote with values and an error

### TC-5.1 — Quote with values and an error reaches the cancel

**Provider replies:** the standard quote with an errors entry `18 Synthetic quote warning`. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, refund `250.00`, one quote and one cancel.

## 6. No retry

### TC-6.1 — Retry later is returned without retrying

**Provider replies:** quote `httpError(500)`. **Expected:** quote failure, `retry_later`, answered within 3 s, exactly one quote call.

## 7. Tenant from configuration

No separate cases: the T002 cases in section 4 send the Mazda provider and rely on its configured tenant.

## 8. UAP's own error

### TC-8.1 — UAP-made error is UAP_ERROR

**Provider replies:** quote `raw('<html>not json</html>')`: UAP's response transformer fails. **Expected:** quote failure, `error`, `UAP_ERROR`, with UAP's text `Error while evaluating JQ expression` in the message, resolution description `Active` and quote null.

### TC-8.2 — Quote that fails UAP's response check is UAP_ERROR

**Provider replies:** quote `jsonNull()`: UAP's quote response schema rejects it (HTTP 422). **Expected:** quote failure, `error`, `UAP_ERROR`, with UAP's text `Value should have at most 0 properties` in the message.

### TC-8.3 — UAP gateway error on the quote is UAP_ERROR

**Request changes:** a 40-digit cancelOdometer, which Contracts Routing accepts and UAP cannot process. **Expected:** `error`, `UAP_ERROR`, `not_sent`, with UAP's text `The upstream server returned an invalid response` in the message; no quote or cancel at the simulator.

## 9. What reaches TMIS

### TC-9.1 — Quote request reaches TMIS as the standard quote

**Expected:** one quote whose body has one request for agreement PWT00001 (odometer 40000, received today, cancel date 2026-10-01, VSA, empty calculation code, reason code, and description), the case VIN, dealer PWT-DEALER, empty user ID and case number, source `FIS`, and user type `Lienholder`, and no other field. _Rewritten:_ agreement PWT00001 and dealer PWT-DEALER replace V00000001 and D0001.

### TC-9.2 — Null odometer is sent as null

**Request changes:** cancel odometer null. **Expected:** the quote request's odometer is null.

## 10. Zero refund reason

### TC-10.1 — Zero refund reason is kept unchanged

**Provider replies:** quote `zeroRefund()` (refund 0, reason `Synthetic zero refund reason`). **Expected:** `not_cancelled`, `REFUND_BELOW_MINIMUM`, refund `0.00`, one quote, no cancel; contract resolution description `Synthetic zero refund reason`, resolution code `active`.

### TC-10.2 — Zero refund without a reason uses the raw status

**Provider replies:** quote `refund(0)`, reason null. **Expected:** `not_cancelled`, `REFUND_BELOW_MINIMUM`; resolution description and code `Active`.

### TC-10.3 — Expired with a zero refund without a reason names the expiry date

**Provider replies:** agreement Expired on 2027-01-01, quote as TC-10.2. **Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`; description `Contract expired in provider's system on 2027-01-01.`, code `Expired`.
