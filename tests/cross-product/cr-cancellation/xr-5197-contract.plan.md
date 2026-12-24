# XR-5197 — Request contract

Migrated from the legacy Postman folder XR-5197 (`legacy-requests.txt`): the published API contract (authentication, validation, provider header, correlation ID, routing, payee data). Cases are rows in `xr-5197-contract.cases.ts`. Traceability: `traceability.md` § XR-5197.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- **Authentication (section 1)** needs real sign-in on the Contracts Routing surface. Locally the surface uses bypass, so both cases are skipped by `requireRealAuth()` and reported as `skipped (bypass)`. Where real sign-in is available, TC-1.2 gets its scopeless identity (`contracts-routing-no-cancel-scope`, `CONTRACTS_ROUTING_NO_SCOPE_CLIENT_ID`/`_SECRET`) through `requireIdentity(…, { authCase: true })`, so a missing identity is reported as blocked, not skipped.
- **Validation cases** never reach TMIS (`tmis: 'not-reached'`): the simulator only tracks the case VIN, and the case asserts that no search, quote, or cancel was recorded.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001), the quote refunds 250.00, and the cancel is accepted.
- `20000000000000009` (provider) and `20000000000000011` (lender) match no Contracts Routing record.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract (on 200) or the problem details (on 4xx), and that the supplied correlation ID is echoed in the header on every response status.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Authentication

### TC-1.1 — Missing token is 401

**Request changes:** no Authorization header. **Expected:** 401 `Caller.Unauthorized`; no provider call.

### TC-1.2 — Token without the cancel scope is 403

**Request changes:** a token for an identity without the cancel scope. **Expected:** 403 `Caller.Forbidden`; no provider call.

## 5. Sample request

### TC-5.1 — Sample request returns the contract shape

**Provider replies:** cancel `cancelAccepted('430000001')`. **Request changes:** unconfigured lender `99999999999999999`. **Expected:** 200 `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, not retryable, payee Dealer, reference 430000001; the case VIN, product type VSC, contract PWT00001, refund `250.00`; calls in the order search, quote, cancel. _Rewritten:_ unconfigured lender set explicitly; agreement PWT00001.

## 6. Required and nullable fields

Validation failures below are 400 `General.Validation` naming the listed fields, with no provider call. `errors` is a list of `{ errorCode: '400', errorDescription }` entries (OpenAPI v1.17); the field is the quoted path at the start of `errorDescription`. Every other 4xx has `errors: null`.

### TC-6.1 — Missing required fields are all listed

**Request changes:** remove providerId, lenderId, productType, customer, dealer, lenderCancelDate, cancelReason. **Expected:** all seven fields listed.

### TC-6.2 — Empty required string fails

**Request changes:** providerId `''`, customer first name `''`. **Expected:** `providerId` listed. _Rewritten:_ XR-5439 treats a blank customer first name as not provided, so it is no longer an error.

### TC-6.3 — Absent nullable key fails

**Request changes:** remove retailCost. **Expected:** `retailCost` listed.

### TC-6.4 — Null nullable values are accepted

**Request changes:** retailCost, contractDate, cancelOdometer null. **Expected:** 200 `cancelled`.

### TC-6.5 — Missing VIN, contract date, and odometer are all listed

**Request changes:** no `vin`, `contractDate` or `cancelOdometer` key. **Expected:** 400 `General.Validation` listing all three. The last two may be null, but the key must be present.

## 7. Provider header

Since XR-5465 the service takes the integration from `providerId` and ignores `X-Api-Provider`; the legacy requests expected 400 `Provider.Unsupported`. The full XR-5465 coverage is `xr-5465-provider-header`.

### TC-7.1 — Missing X-Api-Provider is accepted

**Request changes:** no X-Api-Provider header. **Expected:** 200 `cancelled`, payee Customer; one search, quote and cancel. Rewritten: legacy expected 400 `Provider.Unsupported`.

### TC-7.2 — Provider header ALLSTATE is ignored

**Request changes:** X-Api-Provider `ALLSTATE`. **Expected:** 200 `cancelled`, payee Customer; one search, quote and cancel. Rewritten: legacy expected 400 `Provider.Unsupported`.

## 8. Known values

### TC-8.1 — Every known cancel reason is accepted

**Request changes:** reason Repossession. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, one search, quote and cancel. **Variants:** Payoff, Total Loss, Customer Request, Other, Charge Off, Abandon, and Lien Loss, each with the same result. (HTTP 200 alone is also the status of an `error` outcome.)

### TC-8.2 — Unknown cancel reason is rejected

**Request changes:** reason `Prepaid`. **Expected:** validation failure; `cancelReason` has exactly the published message `'cancelReason' must be one of the known cancel types.`

### TC-8.3 — Missing cancel reason is rejected

**Request changes:** remove cancelReason. **Expected:** `cancelReason` listed.

### TC-8.4 — Unknown product type is rejected

**Request changes:** product type `VSA`. **Expected:** `productType` listed.

### TC-8.5 — Missing product type is rejected

**Request changes:** remove productType. **Expected:** `productType` listed.

## 9. Formats and dates

### TC-9.1 — Bad date format is rejected

**Request changes:** lenderCancelDate `2026/10/01`. **Expected:** `lenderCancelDate` listed.

### TC-9.2 — Amount that is not a decimal string is rejected

**Request changes:** retailCost `abc`. **Expected:** `retailCost` listed.

### TC-9.3 — Non-integer odometer is rejected

**Request changes:** cancelOdometer `40000.5`. **Expected:** `cancelOdometer` listed. **Variant:** cancelOdometer `forty` is also a 400 naming `cancelOdometer`.

### TC-9.4 — Cancel date before the contract date is rejected

**Request changes:** lenderCancelDate 2024-01-14 (contract 2024-01-15). **Expected:** `lenderCancelDate` listed.

### TC-9.5 — Cancel date equal to the contract date is accepted

**Request changes:** lenderCancelDate 2024-01-15. **Expected:** `cancelled`, `CANCEL_CASE_CREATED`, `sent_succeeded`, one search, quote and cancel.

### TC-9.6 — Future cancel date is accepted

**Request changes:** lenderCancelDate 2027-06-01. **Expected:** as TC-9.5.

### TC-9.7 — Bad contract date format is rejected

**Request changes:** contractDate `2024/01/15`. **Expected:** 400 `General.Validation` listing `contractDate`.

## 10. Correlation ID

### TC-10.1 — Missing correlation ID is generated

**Request changes:** no X-Correlation-ID header. **Expected:** `cancelled`; a non-empty correlation ID is generated, returned in the body, and echoed in the header.

### TC-10.2 — Empty correlation ID is generated

**Request changes:** X-Correlation-ID `''`. **Expected:** as TC-10.1.

### TC-10.3 — Supplied correlation ID is echoed

**Request changes:** X-Correlation-ID `ER-00000000-0000-4000-8000-000000005197`. **Expected:** `cancelled`; body and header carry that ID.

## 11. Routing

### TC-11.1 — Unknown provider is 404 with no UAP call

**Request changes:** providerId `20000000000000009`. **Expected:** 404 `Provider.NotFound`, detail `The provider with identifier '20000000000000009' is not configured`; no provider call.

### TC-11.2 — Unconfigured lender pays the dealer

**Request changes:** lenderId `20000000000000011`. **Expected:** 200 `cancelled`, payee Dealer; the cancel call's `payeeDetails.refundPayableTo` is `Selling Dealer`.

## 12. Payee data

### TC-12.1 — Missing dealer object is rejected

**Request changes:** remove dealer. **Expected:** 400 validation naming `dealer`; no provider call.

### TC-12.2 — Missing customer name or ZIP is accepted

**Request changes:** unconfigured lender; remove customer first name, last name, and ZIP. **Expected:** 200 `cancelled`, payee Dealer. _Rewritten:_ XR-5439 made the customer name and ZIP optional (checked only when the customer is the payee); the legacy check expected a 400.

### TC-12.3 — TMCC-FIS payoff without a customer address is missing payee data

**Request changes:** reason Payoff; remove customer address line 1, city, and state. **Expected:** 200 `error`, `MISSING_PAYEE_DATA`, `not_sent`; one search, one quote, no cancel.
