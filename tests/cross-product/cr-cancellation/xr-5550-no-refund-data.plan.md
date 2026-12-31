# XR-5550 — Say plainly that TMIS gave no refund data

These cases are not legacy requests: their source is ticket XR-5550 and its approved contract (`fis-contracts-routing`, `docs/feat/XR-5550-tmis-no-refund-data.md` and `plans/xr-5550/contract.md`). A cancelled agreement with no refund and no fee gets its own resolution description, and an Active agreement whose quote has a null refund is an error instead of a low refund. Cases are rows in `xr-5550-no-refund-data.cases.ts`.

- **S1** `Contract cancelled in provider's system. TMIS gave no refund or fee.`
- **S2** `Contract active in provider's system. TMIS gave no refund amount.`

## Preconditions

- P1–P6 (see `cr-cancellation.plan.md`).
- Contracts Routing runs a build with XR-5550. On an older build TC-1.1, TC-2.1 to TC-2.6 and `xr-5199-quote` TC-1.6 fail; the other cases check what the ticket leaves unchanged and pass on both. A run stops after `maxFailures`, so on an older build some cases are reported as not run.
- Contracts Routing's TMIS configuration skips the quote for the status `cancelled` only (`skipQuoteForContractStatus`). The suite does not change configuration.
- Unless a case says otherwise, the provider replies are `happyPath()`: search finds `agreement()` (PWT00001, VSA, Active, expires 2029-01-15) and the cancel date is 2026-10-01.

**Steps (every case):** register the case's replies for a fresh synthetic VIN, send one cancellation request with a fresh correlation ID, and read the provider calls recorded for that VIN.

Every case also checks the response contract, the outcome table and the echoed correlation ID. Every case here expects no cancel call, `cancelCallStatus` `not_sent` and `retryable: false`. `message` and `resolutionDescription` are compared exactly.

A **quote reply** is a 200 answer with `success: true`, one entry in `agreementCancelQuoteResponses` and `errors: []`. An amount is one of `totalCustomerRefund`, `customerRefundAmount`, `cancelFee`, `adminPortionAmount` (provider obligation) and `dealerProfitRefundAmount` (dealer obligation). `message` is at the top level of the reply.

**Cleanup (every case):** release this VIN's simulator mappings and journal entries.

## Covered by other suites

| Rule                                                        | Case                                         |
| ----------------------------------------------------------- | -------------------------------------------- |
| Cancelled, no `cancellationDetails` (so no cancel date): S1 | `xr-5199-quote` TC-1.6, extended (see below) |
| Cancelled with a refund and a fee keeps the raw status      | `xr-5201-orchestration` TC-4.7               |
| Refund 0.99 is below the minimum                            | `xr-5199-quote` TC-1.10                      |
| Refund 0.00, with and without a zero-refund reason          | `xr-5199-quote` TC-10.1, TC-10.2             |
| Successful cancel                                           | `cr-cancellation` TC-1.1                     |
| Expired on or before the cancel date is not quoted          | `xr-5201-orchestration` TC-4.1               |
| Quote 4xx and 5xx keep their reason and message             | `xr-5540-quote-4xx`, `xr-5199-quote` TC-4.21 |
| Quote timeout keeps its reason                              | `xr-5199-quote` TC-4.22                      |
| Unreadable quote keeps its reason and description           | `xr-5199-quote` TC-8.1, extended (see below) |

**Change to `xr-5199-quote` TC-1.6:** add to its expectations `cancelCallStatus` `not_sent`, `message` null, resolution code `Cancelled` and resolution description S1. The row gets `rewritten` naming XR-5550, and its `traceability.md` status becomes `migrated (rewritten)`.

**Change to `xr-5199-quote` TC-8.1:** add resolution description `Active` and quote null to its expectations. The expected result itself does not change, so its status stays `migrated`.

## Not checked end to end

The unit tests in `fis-contracts-routing` cover these.

| Ticket or contract row                                            | Why the stack cannot produce it                                                                                                                                                           |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cancelled with only `cancelPercent`                               | The search transformer always sends `cancelPercent: null`.                                                                                                                                |
| Quote reply `{}`, or a reply with only a message                  | With no quote entry the quote transformer returns its error shape, so the service gets a failed quote, not a quote without amounts. TC-2.2 sends the nearest input that reaches the rule. |
| Cancelled agreement with an empty skip list (`STATUS_NOT_ACTIVE`) | Needs a changed Contracts Routing configuration, which only its migrations write.                                                                                                         |
| Skip list naming a status other than Cancelled (no S1)            | The same.                                                                                                                                                                                 |

## Answered questions

Decided on 2026-12-31, when this plan was approved.

- **A raw TMIS `{}` (or message-only) quote:** the ticket's `{}` rule is about the reply the service receives. A raw TMIS `{}` keeps the existing quote error. It has no case and is left as a question for the ticket owner.
- **Description of an Expired agreement with a null refund:** the sentence of XR-5201 AC 4, `Contract expired in provider's system on 2027-01-01.`, not the raw status (TC-4.1). The contract's AC 4 wording was corrected.
- **Null refund with a percentage outside 0 to 100:** the null-refund check comes first, so the result is S2. The service's unit tests cover it, and it has no case here.

## 1. Cancelled agreement

The search finds `agreement()` with status Cancelled. Each case expects `not_cancelled`, `ALREADY_CANCELLED`, `message` null, resolution code `Cancelled`, one search and no quote call.

### TC-1.1 — Cancelled with only a cancel date says TMIS gave no refund or fee

**Provider replies:** `cancellationDetails` with `cancellationEffectiveDate` 2026-09-01 and `customerQuotedRefundAmount`, `customerRefundAmount` and `processFeeAmount` null. **Expected:** description S1, quote null, provider cancel date 2026-09-01.

### TC-1.2 — Cancelled with a zero refund and no fee keeps the raw status

**Provider replies:** `cancellationDetails` with only `customerRefundAmount` 0. **Expected:** description `Cancelled`; quote refund `0.00`, fee null.

### TC-1.3 — Cancelled with a fee and no refund keeps the raw status

**Provider replies:** `cancellationDetails` with only `processFeeAmount` 25. **Expected:** description `Cancelled`; quote refund null, fee `25.00`.

## 2. Active agreement, quote with a null refund

Each case expects `error`, `PROVIDER_QUOTE_ERROR`, resolution description S2, resolution code `Active`, the contract PWT00001 (mapped status Active), a quote object, and exactly the calls search, quote.

### TC-2.1 — Every amount null is a quote error

**Provider replies:** quote reply with all five amounts, `refundPercentage` and `zeroRefundReason` null. **Expected:** `message` S2; all five amounts and `cancelPercent` null.

### TC-2.2 — A quote entry without any field is a quote error

**Provider replies:** quote reply whose only entry is `{}`. **Expected:** as TC-2.1.

### TC-2.3 — A fee without a refund is a quote error

**Provider replies:** quote entry with only `cancelFee` 25. **Expected:** `message` S2; fee `25.00`, refund and both obligations null.

### TC-2.4 — Obligations without a refund are a quote error

**Provider replies:** quote entry with only `adminPortionAmount` 50 and `dealerProfitRefundAmount` 100. **Expected:** `message` S2; provider obligation `50.00`, dealer obligation `100.00`, refund and fee null.

### TC-2.5 — TMIS's quote message is returned as the message

**Provider replies:** quote entry with every amount null, and `message` `Synthetic quote message`. **Expected:** `message` `Synthetic quote message`; the description stays S2.

### TC-2.6 — A null refund with a fee and an error entry is a quote error

**Provider replies:** quote entry with only `cancelFee` 25, and the error 18 `Synthetic quote warning`; no `message`. **Expected:** `message` S2, without the error's text; fee `25.00`, refund null.

## 3. A refund below the minimum is unchanged

### TC-3.1 — A negative refund is below the minimum

**Provider replies:** quote reply with `totalCustomerRefund` and `customerRefundAmount` -25, and `message` `Synthetic quote message`. **Expected:** `not_cancelled`, `REFUND_BELOW_MINIMUM`, `message` `Synthetic quote message`, description `Active`, refund `-25.00`, one search and one quote.

## 4. Other cases are unchanged

### TC-4.1 — Expired with a null refund is still not active

**Provider replies:** search agreement Expired, expires 2027-01-01; quote entry with every amount null. **Expected:** `not_cancelled`, `STATUS_NOT_ACTIVE`, `message` `Expired`, description `Contract expired in provider's system on 2027-01-01.` (XR-5201 AC 4), code `Expired`, refund null, one quote.

### TC-4.2 — An error entry without amounts keeps TMIS's text

**Provider replies:** quote entry without amounts, and the error VPP0099 `Sample error text`. **Expected:** `error`, `PROVIDER_QUOTE_ERROR`, `message` `VPP0099: Sample error text`, description `Active`, quote null, one quote.
