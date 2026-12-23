# XR-5439 — Optional customer and dealer fields

These cases are not legacy requests: their source is ticket XR-5439 (customer name and ZIP, and dealer ZIP, are optional; the customer-payee check, the payee name and the name tie-break follow the new rules). Sections are numbered by the ticket's acceptance criteria. Cases are rows in `xr-5439-optional-fields.cases.ts`.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- Contracts Routing runs a build with XR-5439 (`fis-contracts-routing` `e907e4a` or later).
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, customer `PWT Sample`), the quote refunds 250.00, and the cancel is accepted.
- **Payees:** the unconfigured lender `99999999999999999` pays the dealer; the default TMCC-FIS lender pays the customer for reason Payoff and the lender for reason Repossession.
- **Variants** send the default request again with only their own changes, so every variant repeats its section's payee setup. Every 200 row and variant asserts the payee, so a lost setup shows up as a wrong payee. "Blank" means `'   '`: the service trims customer and dealer text and treats a blank part as not provided.

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract (on 200) or the problem details (on 4xx), and that the supplied correlation ID is echoed.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Optional customer fields

### TC-1.1 — Dealer payee without customer name or ZIP is cancelled

**Request changes:** unconfigured lender; customer first name, last name and ZIP removed. **Expected:** `cancelled`, payee Dealer; one search, quote and cancel; the cancel's `payeeDetails` are `Selling Dealer`, `PWT Dealer`, `2 Example Way`, `Example`, `TX`, zip `75002`. **Variants:** the three fields `null`; `''`; blank. Each is `cancelled`, payee Dealer, adds one search, quote and cancel, and sends payee name `PWT Dealer`.

### TC-1.2 — Lender payee without customer name or ZIP is cancelled

**Request changes:** reason Repossession; customer first name, last name and ZIP removed. **Expected:** `cancelled`, payee Lender; the cancel's `payeeDetails` are the configured lender's (`Mazda Financial Services`, `PO Box 330`, `Williamsville`, `NY`, `14231`). **Variants:** the three fields `null`; `''`. Each is `cancelled`, payee Lender.

### TC-1.3 — Empty customer object is accepted

**Request changes:** unconfigured lender; every customer field removed (`customer: {}`). **Expected:** `cancelled`, payee Dealer.

### TC-1.4 — Missing, null or empty customer fields are not validation errors

**Request changes:** providerId `''`; customer first name removed, last name `null`, ZIP `''`. **Expected:** 400 `General.Validation` with exactly one error entry, for `providerId`, so none for `customer.firstName`, `customer.lastName` or `customer.zipCode`; no provider call.

**Covered elsewhere:** a request without a `customer` object is rejected (`xr-5197-contract` TC-6.1). One agreement matched with no customer names is TC-1.1 itself.

## 2. Customer payee data

Every case: reason Payoff (default TMCC-FIS lender), so the customer is the payee. Missing payee data is 200 `error`, `MISSING_PAYEE_DATA`, `not_sent`, payee `null`; one search, one quote, no cancel.

### TC-2.1 — Customer without a name is missing payee data

**Request changes:** customer first and last name removed. **Expected:** missing payee data. **Variants:** both `null`; both `''`; both blank. Each is missing payee data and adds no cancel, so no payee name was built from the text of a missing name.

### TC-2.2 — Customer without a ZIP is missing payee data

**Request changes:** customer ZIP removed. **Expected:** missing payee data. **Variants:** ZIP `null`; `''`; blank.

**Covered elsewhere:** a customer payee without address line 1, city or state (`xr-5200-cancel` TC-4.3, `xr-5197-contract` TC-12.3).

## 3. Customer payee name

Every case: reason Payoff, so the customer is the payee.

### TC-3.1 — First name alone is the payee name

**Request changes:** customer last name removed. **Expected:** `cancelled`, payee Customer; the cancel's `payeeDetails` are `Customer`, payee name `PWT`, zip `75001`. **Variants:** last name `null`; last name `''`; first name `'  PWT  '` with the last name removed. Each sends payee name `PWT` exactly, with no leading or trailing space.

### TC-3.2 — Last name alone is the payee name

**Request changes:** customer first name removed. **Expected:** `cancelled`, payee Customer, payee name `Sample`. **Variants:** first name `null`; first name `''`.

**Covered elsewhere:** first and last name joined (`xr-5200-cancel` TC-2.2).

## 4. Dealer payee ZIP

### TC-4.1 — Dealer without a ZIP is cancelled and no ZIP is sent

**Request changes:** unconfigured lender; customer first name, last name and ZIP removed; dealer ZIP removed. **Expected:** `cancelled`, payee Dealer, one cancel call whose `payeeDetails` are `Selling Dealer`, `PWT Dealer`, `2 Example Way`, `Example`, `TX`, with no `zip` key. **Variants:** dealer ZIP `null`; `''`. Each is `cancelled`, payee Dealer, and its cancel has no `zip` key.

**Covered elsewhere:** a dealer ZIP that is present is sent (`xr-5200-cancel` TC-2.1). A dealer without a name, address line 1, city or state is cancelled without it (`xr-5490-dealer-payee` TC-1.1 to TC-1.4).

## 5. Name tie-break without names

Every case: unconfigured lender (payee Dealer). The tie-break runs only when more than one agreement matches.

### TC-5.1 — No names leaves the tie, and a missing name is never compared as text

**Provider replies:** search finds `PWT00002` (customer `None None`), `PWT00003` (customer `null null`) and `agreement()` (PWT00001). **Request changes:** customer first and last name removed. **Expected:** `search_failed`, `MULTIPLE_MATCHED`, `not_sent`, payee `null`, no contract or quote; one search, no quote or cancel. A service that turned a missing name into `None` or `null` text would quote one of these agreements. **Variants:** both names `null`; both `''`. Each is `search_failed`, `MULTIPLE_MATCHED`, payee `null`, and adds one search and no quote or cancel.

### TC-5.2 — Last name alone breaks the tie

**Provider replies:** search finds `PWT00002` (customer `Other Person`) and PWT00001 (customer `Sample`). **Request changes:** customer first name removed. **Expected:** PWT00001 is quoted; `cancelled`, payee Dealer; one search, quote and cancel. **Variants:** first name `null`; `''`. Each is `cancelled`, payee Dealer: only the `Sample` agreement can win, and a tie that stood would end in `MULTIPLE_MATCHED`.

### TC-5.3 — First name alone breaks the tie

**Provider replies:** search finds `PWT00002` (customer `Other Person`) and PWT00001 (customer `PWT`). **Request changes:** customer last name removed. **Expected:** PWT00001 is quoted; `cancelled`, payee Dealer; one search, quote and cancel. **Variants:** last name `null`; `''`. Each is `cancelled`, payee Dealer.

**Covered elsewhere:** one agreement matched with no names (TC-1.1).

## Out of scope

- AC 6: the service's documentation and OpenAPI contract.
- AC 8: the service's unit tests.
- A lender payee without a ZIP: it would need a change to Contracts Routing configuration, which constitution §III forbids.
