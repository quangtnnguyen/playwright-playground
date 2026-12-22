# XR-5490 — Dealer payee name and address are not validated

These cases are not legacy requests: their source is ticket XR-5490 (`fis-contracts-routing` contract v1.15). A dealer payee missing a name or address part is cancelled and the part is left out of `payeeDetails`; customer and lender payee checks are unchanged. Cases are rows in `xr-5490-dealer-payee.cases.ts`.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- Contracts Routing runs a build with XR-5490.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001), the quote refunds 250.00, and the cancel is accepted.
- **Payees:** the unconfigured lender `99999999999999999` pays the dealer; the default TMCC-FIS lender pays the customer for reason Payoff and the lender for reason Repossession.
- **Variants** send the default request again with only their own changes, so every variant repeats its payee setup.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract (on 200) or the problem details (on 4xx), and that the supplied correlation ID is echoed.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Dealer payee with a missing part

TC-1.1 to TC-1.4 use the unconfigured lender and remove one dealer part. Each is `cancelled`, payee Dealer, with one search, quote and cancel. The cancel's `payeeDetails` have no key for the removed part and keep every other one (`Selling Dealer`, no address update, `PWT Dealer`, `2 Example Way`, empty line 2, `Example`, `TX`, zip `75002`). **Variants:** the part `null`; `''`; blank. Each has the same outcome and body.

A missing dealer ZIP is covered by `xr-5439-optional-fields` TC-4.1.

### TC-1.1 — Dealer without a name is cancelled and no payee name is sent

### TC-1.2 — Dealer without address line 1 is cancelled and none is sent

### TC-1.3 — Dealer without a city is cancelled and no city is sent

### TC-1.4 — Dealer without a state is cancelled and no state is sent

### TC-1.5 — Empty dealer is cancelled with no payee name or address

**Request changes:** unconfigured lender; every dealer field removed (`dealer: {}`). **Expected:** `cancelled`, payee Dealer; `payeeDetails` are `Selling Dealer`, no address update, empty line 2, and no payee name, address line 1, city, state or zip.

## 2. Checks that did not change

### TC-2.1 — Lender payee with an empty dealer is paid to the lender

**Request changes:** reason Repossession; `dealer: {}`. **Expected:** `cancelled`, payee Lender, the configured lender's `payeeDetails`.

### TC-2.2 — Customer payee without an address is still missing payee data

**Request changes:** reason Payoff; customer address line 1 removed; `dealer: {}`. **Expected:** 200 `error`, `MISSING_PAYEE_DATA`, `not_sent`, no payee; one search and quote, no cancel.

### TC-2.3 — A null dealer is still rejected

**Request changes:** unconfigured lender; `dealer: null`. **Expected:** 400 validation naming `dealer`; no provider call. A missing `dealer` key is `xr-5197-contract` TC-12.1.

## 3. Provider rejection of a payee without a name

### TC-3.1 — Provider rejection of a missing payee name is returned

**Provider replies:** cancel 200 with only `errors` VPP0118 `payeeDetails.payeeName is required`. **Request changes:** unconfigured lender; dealer name removed. **Expected:** `cancel_failed`, `CANCEL_CASE_REJECTED`, `sent_failed`, payee Dealer, one cancel call without `payeeName`; the message includes the TMIS text. The reply is simulated: whether real TMIS requires a payee name is not verified here.
