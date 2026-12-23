# XR-5198 — TMIS search

Migrated from the legacy Postman folder XR-5198 (`legacy-requests.txt`). Cases are rows in `xr-5198-search.cases.ts`. Traceability: `traceability.md` § XR-5198.

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`). TC-3.4, TC-10.4, and TC-10.5 use a local stack hook and also need P8. The Mazda provider cases (TC-9.7, TC-13.4) need P7, and TC-9.8 needs P9. A case without its prerequisite is reported as blocked.
- The request is `cancellationRequest(vin)`: a VSC contract, retail cost 1000.00, contract date 2024-01-15, customer PWT Sample (first PWT, last Sample).
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, VSA, Active, retail 1000, effective 2024-01-15), the quote refunds 250.00, and the cancel is accepted. A search reply applies to the first pass only unless a second pass is given; `same` repeats it for pass `Y`.
- **Quoted on PWT00001** means one quote call for agreement PWT00001. **Ends at the search** means contract and quote are null, the cancel call status is `not_sent`, and there are no quote or cancel calls.
- Legacy agreement numbers V00000001/V00000002 are PWT00001/PWT00002 here; customer-name tie-breaks use PWT Sample instead of Sample Customer (_rewritten_).

Every case uses a fresh synthetic VIN and correlation ID and checks the response contract, the outcome table, the echoed correlation ID, and the correlation ID forwarded on every provider call. Reports attach `tmis-scenario.json` and `provider-calls.json`.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## 1. Matching

### TC-1.1 — Product type matches in any case

**Request changes:** product type `vsc`. **Expected:** one search, quoted on PWT00001.

### TC-1.2 — Retail cost 75 apart matches

**Provider replies:** search `found(agreement({ retailPrice: 1075 }))`. **Expected:** quoted on PWT00001.

### TC-1.3 — Retail cost 75.01 apart does not match

**Provider replies:** search `found(agreement({ retailPrice: 1075.01 }))` on both passes. **Expected:** ends at the search: `search_failed`, `NONE_MATCHED_CRITERIA`, two searches.

### TC-1.4 — Null retail cost on the contract is skipped

**Request changes:** retail cost null. **Provider replies:** search agreement retail 5000. **Expected:** quoted on PWT00001.

### TC-1.5 — Missing retail price on the agreement is skipped

**Provider replies:** search agreement without `retailPrice`. **Expected:** quoted on PWT00001.

### TC-1.6 — Sale date 14 days apart matches

**Provider replies:** search agreement effective 2024-01-29. **Expected:** quoted on PWT00001.

### TC-1.7 — Sale date 15 days apart does not match

**Provider replies:** search agreement effective and purchased 2024-01-30, both passes. **Expected:** ends at the search: `NONE_MATCHED_CRITERIA`, two searches.

### TC-1.8 — Null contract date skips the date check

**Request changes:** contract date null. **Provider replies:** search agreement effective 2010-01-01. **Expected:** quoted on PWT00001.

### TC-1.9 — Agreement without a sale date does not match

**Provider replies:** search agreement without effective or purchase date, both passes. **Expected:** ends at the search: `NONE_MATCHED_CRITERIA`, two searches.

### TC-1.10 — Product type EWT matches EWU

**Request changes:** product type `EWT`. **Provider replies:** search agreement product type `EWU`. **Expected:** quoted on PWT00001.

### TC-1.11 — Product type MNT matches PPM

**Request changes:** product type `MNT`. **Provider replies:** search agreement product type `PPM`. **Expected:** quoted on PWT00001.

### TC-1.12 — Product type PPM matches PPM

**Request changes:** product type `PPM`. **Provider replies:** search agreement product type `PPM`. **Expected:** quoted on PWT00001.

### TC-1.13 — Product type TW matches TWL

**Request changes:** product type `TW`. **Provider replies:** search agreement product type `TWL`. **Expected:** quoted on PWT00001.

### TC-1.14 — Product type TW matches TWP

**Request changes:** product type `TW`. **Provider replies:** search agreement product type `TWP`. **Expected:** quoted on PWT00001.

### TC-1.15 — Product type GAP matches GAP

**Request changes:** product type `GAP`. **Provider replies:** search agreement product type `GAP`. **Expected:** quoted on PWT00001.

### TC-1.16 — Product type KEY matches KEY

**Request changes:** product type `KEY`. **Provider replies:** search agreement product type `KEY`. **Expected:** quoted on PWT00001.

### TC-1.17 — Purchase date 14 days apart matches without an effective date

**Provider replies:** search agreement without `effectiveDate`, purchased 2024-01-29. **Expected:** quoted on PWT00001.

### TC-1.18 — Purchase date 15 days apart does not match

**Provider replies:** search agreement without `effectiveDate`, purchased 2024-01-30, both passes. **Expected:** ends at the search: `NONE_MATCHED_CRITERIA`, two searches.

### TC-1.19 — Retail cost 75 below matches

**Provider replies:** search `found(agreement({ retailPrice: 925 }))`. **Expected:** PWT00001 is quoted.

### TC-1.20 — Retail cost 75.01 below does not match

**Provider replies:** retail price 924.99 on both passes. **Expected:** as TC-1.3.

### TC-1.21 — Sale date 14 days earlier matches

**Provider replies:** effective date 2024-01-01. **Expected:** PWT00001 is quoted.

### TC-1.22 — Sale date 15 days earlier does not match

**Provider replies:** effective and purchase dates 2023-12-31 on both passes. **Expected:** as TC-1.3.

## 2. Tolerances

No cases: the tolerances come from configuration (out of scope, see `traceability.md`).

## 3. Status groups

The first agreement in the search reply is the one that must lose.

### TC-3.1 — Active wins over a rejected agreement

**Provider replies:** search PWT00002 Rejected, then PWT00001 Active. **Expected:** quoted on PWT00001; contract PWT00001, mapped status Active.

### TC-3.2 — Cancelled wins over expired

**Provider replies:** search PWT00002 Expired, then PWT00001 Cancelled with `cancellation()` details. **Expected:** `not_cancelled`, `ALREADY_CANCELLED`, no cancel call; contract PWT00001, mapped status Cancelled.

### TC-3.3 — Unrecognised status comes after cancelled and expired

**Provider replies:** search PWT00002 `Pending Review`, then PWT00001 Expired. **Expected:** quoted on PWT00001; mapped status Expired.

### TC-3.4 — Voided comes last

**Hook:** correlation ID prefix `voided-search-` makes the local stack map agreement V00000002 to Voided in UAP's reply (needs P8). **Provider replies:** search V00000002 `Pending Review` (Other Person), then PWT00001 `Pending Review` (Another Person). **Expected:** quoted on PWT00001. _Rewritten:_ the first agreement keeps number V00000002 because the hook keys on it.

### TC-3.5 — Active wins over cancelled

**Provider replies:** search PWT00002 Cancelled with `cancellation()` details, then PWT00001 Active. **Expected:** quoted on PWT00001; contract PWT00001, mapped status Active.

## 4. Name tie-break

Two Active matches; the second (PWT00001) carries the name under test, the first is PWT00002 for Other Person. _Rewritten:_ names use the repository customer PWT Sample.

### TC-4.1 — Name first-last breaks the tie

**Provider replies:** second agreement named `PWT Sample`. **Expected:** quoted on PWT00001.

### TC-4.2 — Name last-first breaks the tie

**Provider replies:** second agreement named `Sample PWT`. **Expected:** quoted on PWT00001.

### TC-4.3 — Name compare ignores case and spaces

**Provider replies:** second agreement named ` pwt SAMPLE`. **Expected:** quoted on PWT00001.

### TC-4.4 — No name match leaves multiple matched

**Provider replies:** second agreement named Another Person. **Expected:** ends at the search: `search_failed`, `MULTIPLE_MATCHED`, message `Multiple Contracts for VIN matched criteria`, one search.

### TC-4.5 — Both names match is multiple matched

**Provider replies:** PWT00002 and PWT00001, both PWT Sample. **Expected:** ends at the search: `MULTIPLE_MATCHED`, the same message, one search.

### TC-4.6 — Blank agreement name does not match

**Provider replies:** PWT00002 with a blank customer name and PWT00001 named PWT Sample. **Expected:** PWT00001 is quoted.

### TC-4.7 — Later status groups are not tried by name

**Provider replies:** two Active agreements with other names, and a Cancelled one named PWT Sample. **Expected:** ends at the search: `search_failed`, `MULTIPLE_MATCHED`, one search. The Cancelled agreement is not chosen.

## 5. The chosen agreement is quoted

### TC-5.1 — The chosen agreement is quoted

**Provider replies:** search agreement PWT00005, dealer PWT-D0005. **Expected:** quoted on PWT00005; contract PWT00005; the quote body carries the case VIN, dealer PWT-D0005, and agreement PWT00005 (VSA).

## 6. Second pass

### TC-6.1 — First pass sends empty core systems

**Expected:** one search with core systems `''`, one quote.

### TC-6.2 — VPP0016 runs a second pass with Y

**Provider replies:** search `notFound()`, then `found(agreement())` on pass Y. **Expected:** passes `''`, `Y`; quoted on PWT00001.

### TC-6.3 — No agreements runs a second pass

**Provider replies:** search `noAgreements()`, then `found(agreement())`. **Expected:** passes `''`, `Y`; quoted on PWT00001.

### TC-6.4 — None matched runs a second pass

**Provider replies:** search a GAP agreement (never matches VSC), then `found(agreement())`. **Expected:** passes `''`, `Y`; quoted on PWT00001.

### TC-6.5 — VPP0016 with success false runs a second pass

**Provider replies:** pass 1 `searchFailed('VPP0016', …)`, pass 2 finds PWT00001. **Expected:** passes `''`, `Y`; PWT00001 is quoted.

## 7. No second pass

### TC-7.1 — No second pass after multiple matched

**Provider replies:** search PWT00002 (Other Person) and PWT00001 (Another Person). **Expected:** ends at the search: `MULTIPLE_MATCHED`; pass `''` only.

### TC-7.2 — No second pass after a search error

**Provider replies:** search `searchFailed('VPP0001', 'Synthetic search error')`. **Expected:** ends at the search: `error`, `PROVIDER_SEARCH_ERROR`; pass `''` only.

### TC-7.3 — A search error on pass two ends the search

**Provider replies:** pass 1 not found, pass 2 `searchFailed('VPP0001', 'Synthetic search error')`. **Expected:** ends at the search after two passes: `error`, `PROVIDER_SEARCH_ERROR`, message `VPP0001: Synthetic search error`.

### TC-7.4 — Multiple matched on pass two ends the search

**Provider replies:** pass 1 empty, pass 2 two matching agreements with other names. **Expected:** ends at the search after two passes: `search_failed`, `MULTIPLE_MATCHED`.

## 8. Search failures

### TC-8.1 — Not found on both passes is no contract found

**Provider replies:** `notFound()` on both passes. **Expected:** ends at the search: `search_failed`, `NO_CONTRACT_FOUND`, message `VPP0016: Agreement not found.`; passes `''`, `Y`.

### TC-8.2 — Empty on both passes is no contract found

**Provider replies:** `noAgreements()` on both passes. **Expected:** ends at the search: `NO_CONTRACT_FOUND`, message `No contracts found for search criteria`; passes `''`, `Y`.

### TC-8.3 — One agreement never matching is none matched

**Provider replies:** a GAP agreement on both passes. **Expected:** ends at the search: `NONE_MATCHED_CRITERIA`, message `Multiple Contracts for VIN, none matched criteria`; passes `''`, `Y`.

### TC-8.4 — success false with agreements is a search error

**Provider replies:** search `success: false`, VPP0001 `Synthetic search error`, with one agreement. **Expected:** ends at the search: `error`, `PROVIDER_SEARCH_ERROR`, message `VPP0001: Synthetic search error`, one search.

### TC-8.5 — Other error code is a search error

**Provider replies:** search 200 with only `errors` VPP0099 `Synthetic other error`. **Expected:** ends at the search: `PROVIDER_SEARCH_ERROR`, message `VPP0099: Synthetic other error`, one search.

### TC-8.6 — No error text is Unknown Error from TMIS

**Provider replies:** search `success: false` with no errors. **Expected:** ends at the search: `PROVIDER_SEARCH_ERROR`, message `Unknown Error from TMIS`, one search.

### TC-8.7 — VPP0016 with success false on pass two is no contract found

**Provider replies:** `notFound()`, then `success: false` with VPP0016. **Expected:** ends at the search: `NO_CONTRACT_FOUND`; passes `''`, `Y`.

### TC-8.8 — Agreements without a success key are a search error

**Provider replies:** search HTTP 200 with `agreement()`, an empty errors list and no `success` key. **Expected:** ends at the search: `error`, `PROVIDER_SEARCH_ERROR`, message `Unknown Error from TMIS`, one search.

_Known gap_ `search-without-success`: the local UAP search transformer rejects only `success: false`, so the contract is quoted and a cancel case is created. AC 8 asks for the search error when `success` is false or absent, with or without agreements.

## 9. Retry later

The legacy fault-code check is excluded: no TMIS fault-code body shape is known (research R13).

### TC-9.1 — HTTP 408 is provider timeout

**Provider replies:** search `httpError(408, 'Synthetic request timeout')`. **Expected:** ends at the search: `retry_later`, `PROVIDER_TIMEOUT`, one search.

### TC-9.2 — HTTP 429 is rate limited

**Provider replies:** search `httpError(429, 'Synthetic rate limit')`. **Expected:** ends at the search: `retry_later`, `PROVIDER_RATE_LIMITED`, one search.

### TC-9.3 — HTTP 503 is a temporary error

**Provider replies:** search `httpError(503, 'Synthetic service unavailable')`. **Expected:** ends at the search: `retry_later`, `PROVIDER_TEMPORARY_ERROR`, the message includes the TMIS text, one search.

### TC-9.4 — HTTP 500 without a message uses the fallback

**Provider replies:** search `httpError(500)`. **Expected:** ends at the search: `PROVIDER_TEMPORARY_ERROR`, message `Cannot quote at this time, please try again later.`, one search.

### TC-9.6 — Transport error is a temporary error

**Provider replies:** search `dropped()` (the connection closes without an answer). **Expected:** ends at the search: `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `502: The upstream server returned an invalid response`.

### TC-9.7 — T002 HTTP 503 is a temporary error

Mazda provider, T002 (P7). **Provider replies:** search `httpError(503, 'Synthetic service unavailable')`. **Expected:** ends at the search: `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `503: Synthetic service unavailable`, one search.

### TC-9.8 — No answer within the search timeout is provider timeout

`@timing` (about 20 s, needs P9). **Provider replies:** search `slow(20_000, found(agreement()))`, which arrives after Contracts Routing's 20 s search timeout. **Expected:** ends at the search: `retry_later`, `PROVIDER_TIMEOUT`, one search.

### TC-9.9 — HTTP 503 on pass two is a temporary error

**Provider replies:** pass 1 not found, pass 2 `httpError(503, 'Synthetic service unavailable')`. **Expected:** ends at the search after two passes: `retry_later`, `PROVIDER_TEMPORARY_ERROR`, message `503: Synthetic service unavailable`.

## 10. Errors

### TC-10.1 — HTTP 401 is an authentication failure without a resend

**Provider replies:** search `httpError(401, 'Token Authentication Failure')`. **Expected:** ends at the search: `error`, `PROVIDER_AUTH_FAILURE`, message `Token Authentication Failure`, one search.

### TC-10.2 — Other 4xx is a client error

**Provider replies:** search `httpError(400, 'Synthetic bad request')`. **Expected:** ends at the search: `error`, `PROVIDER_CLIENT_ERROR`, the message includes `Token Authentication Failure` and `400`, one search.

### TC-10.3 — UAP-made error is UAP_ERROR

**Provider replies:** search agreement without a number: UAP's search response schema rejects it. **Expected:** ends at the search: `error`, `UAP_ERROR`, one search.

### TC-10.4 — Token failure is retry later

**Hook:** correlation ID prefix `token-fault-search-` sends the search to TMISFAULT, whose token request is refused (needs P8). **Expected:** ends at the search: `retry_later`, `PROVIDER_TOKEN_FAILURE`, no search at the simulator.

### TC-10.5 — Token HTTP 503 is retry later

Bespoke (about 10 s: UAP retries a 503 token answer, but not a 401). The simulator's fault listener is switched from 401 to 503 for this case and back to 401 afterwards. **Hook:** as TC-10.4 (needs P8). **Expected:** ends at the search: `retry_later`, `PROVIDER_TOKEN_FAILURE`, no search at the simulator, and the fault listener answered at least one token request with 503.

## 11. Agreements with errors

### TC-11.1 — Success with agreements and errors is used

**Provider replies:** search `success: true` with one agreement and an errors entry VPP0099 `Synthetic warning`. **Expected:** quoted on PWT00001.

## 12. A failed search has no contract or quote

### TC-12.1 — Search failure has no contract, quote, or cancel

**Provider replies:** `noAgreements()` on both passes. **Expected:** ends at the search: `NO_CONTRACT_FOUND`, two searches.

## 13. What reaches TMIS

### TC-13.1 — Search request reaches TMIS as the standard search

**Request changes:** unconfigured lender `99999999999999999`. **Expected:** one search whose body is the case VIN with empty product type, core systems, customer name, agreement number, and agreement status; every call carries `x-brand-id: T`, `x-tenant-id: T001`, `x-channel-id: FIS`, and the correlation ID as `x-upstream-trace-id`. _Rewritten:_ the unconfigured lender (channel FIS) is set explicitly because our default is TMCC-FIS.

### TC-13.2 — Linked lender sends the TMCC-FIS channel

**Expected:** the search, quote, and cancel calls carry `x-brand-id: T`, `x-tenant-id: T001`, and `x-channel-id: TMCC-FIS`. TC-13.1 checks the `FIS` channel of the unconfigured lender.

### TC-13.3 — Lexus provider sends brand L and tenant T001

**Request changes:** provider `14868882622884533874`. **Expected:** the search, quote, and cancel calls carry `x-brand-id: L`, `x-tenant-id: T001`, and `x-channel-id: TMCC-FIS`.

### TC-13.4 — Mazda provider sends brand M and tenant T002

**Request changes:** provider `14439473524072747789` (P7). **Expected:** the search, quote, and cancel calls carry `x-brand-id: M`, `x-tenant-id: T002`, and `x-channel-id: TMCC-FIS`.
