# Acceptance criteria and their cases

Which case checks each acceptance criterion (AC) of the cancellation tickets, and what no case checks. `traceability.md` maps the legacy Postman requests; a request marked `migrated` there does not mean that its AC is fully checked. `tests/_platform/ac-coverage.spec.ts` checks this file against the tickets' AC numbers, the plans, the case tables and `known-gaps.ts`.

An AC can have several rows. A case without a suite name belongs to the section's own suite. Add every new case here, under its own AC.

Coverage:

- `covered`: the cases check the requirement.
- `partly covered`: the Note says which part no case checks.
- `known gap`: the stack does not meet the requirement; the Note starts with the gap ID from `known-gaps.ts`.
- `undecided`: the correct result is not decided; the Note says what is open.
- `skipped (bypass)`: the case needs real authentication, which `local` does not have.
- `not covered`: no case; the Note gives the reason.

All TMIS replies are synthetic, and the suite runs the local UAP transformers, which can differ from those in DEV.

## XR-5197

| AC   | Requirement                                       | Cases                        | Coverage         | Note                                                     |
| ---- | ------------------------------------------------- | ---------------------------- | ---------------- | -------------------------------------------------------- |
| AC01 | Only allowed callers                              | TC-1.1, TC-1.2               | skipped (bypass) | bypass surface in `local`                                |
| AC02 | Unit tests                                        |                              | not covered      | tests in the service repository                          |
| AC03 | Audit log                                         |                              | not covered      | not observable through the API                           |
| AC04 | Swagger                                           |                              | not covered      | publication, not a request                               |
| AC05 | Request and response shape                        | TC-5.1                       | covered          |                                                          |
| AC06 | Validation lists every failing field              | TC-6.1 to TC-6.5             | covered          |                                                          |
| AC07 | `X-Api-Provider` (replaced by XR-5465)            | TC-7.1, TC-7.2               | covered          |                                                          |
| AC08 | Unknown cancel reason or product type is rejected | TC-8.2 to TC-8.5             | covered          |                                                          |
| AC08 | Every known cancel reason is accepted             | TC-8.1                       | covered          |                                                          |
| AC09 | Bad dates, amounts and odometer are rejected      | TC-9.1 to TC-9.4, TC-9.7     | covered          |                                                          |
| AC09 | Equal and future cancel dates are accepted        | TC-9.5, TC-9.6               | covered          |                                                          |
| AC10 | Correlation ID returned or generated              | TC-10.1 to TC-10.3           | covered          |                                                          |
| AC11 | Unknown provider; lender without configuration    | TC-11.1, TC-11.2             | covered          |                                                          |
| AC12 | Dealer and customer objects                       | TC-12.1 to TC-12.3           | covered          |                                                          |
| AC13 | Only the published outcomes and codes             | xr-5201-orchestration TC-3.1 | covered          | the response contract is also asserted on every HTTP 200 |

## XR-5198

| AC   | Requirement                                           | Cases                                                                                    | Coverage    | Note                                                        |
| ---- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------- |
| AC01 | Matching rules                                        | TC-1.1 to TC-1.22                                                                        | covered     |                                                             |
| AC02 | Tolerances come from configuration                    |                                                                                          | not covered | not a request outcome                                       |
| AC03 | Status order                                          | TC-3.1 to TC-3.5                                                                         | covered     |                                                             |
| AC04 | Name tie-break                                        | TC-4.1 to TC-4.7, xr-5439-optional-fields TC-5.1 to TC-5.3                               | covered     |                                                             |
| AC05 | The chosen agreement is quoted                        | TC-5.1                                                                                   | covered     |                                                             |
| AC06 | Second pass                                           | TC-6.1 to TC-6.5                                                                         | covered     |                                                             |
| AC07 | An error on either pass ends the search               | TC-7.1 to TC-7.4                                                                         | covered     |                                                             |
| AC08 | Search results                                        | TC-8.1 to TC-8.7                                                                         | covered     |                                                             |
| AC08 | Agreements without a `success` key are a search error | TC-8.8                                                                                   | known gap   | search-without-success                                      |
| AC09 | Retry later                                           | TC-9.1 to TC-9.4, TC-9.6 to TC-9.9, xr-5512-error-code TC-1.4, xr-5512-error-code TC-1.5 | covered     |                                                             |
| AC09 | TMIS fault code                                       |                                                                                          | not covered | the shape of a real TMIS fault-code body is unknown         |
| AC10 | HTTP 401 and token failures                           | TC-10.1, TC-10.3 to TC-10.5                                                              | covered     |                                                             |
| AC10 | Other HTTP 4xx                                        | TC-10.2                                                                                  | undecided   | the message for this row is with the BA                     |
| AC10 | UAP's own error                                       | xr-5512-error-code TC-5.7                                                                | covered     |                                                             |
| AC11 | An answer with agreements and an errors entry         | TC-11.1                                                                                  | covered     |                                                             |
| AC12 | A failed search has no contract or quote              | TC-12.1                                                                                  | covered     |                                                             |
| AC13 | Search request                                        | TC-13.1 to TC-13.4                                                                       | covered     | read at TMIS; what the service sends to UAP is not observed |
| AC14 | Unit tests                                            |                                                                                          | not covered | tests in the service repository                             |

## XR-5199

| AC   | Requirement                                          | Cases                                                                                              | Coverage       | Note                                                                                           |
| ---- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| AC01 | Rules before and after the quote                     | TC-1.1 to TC-1.15                                                                                  | covered        |                                                                                                |
| AC02 | Minimum refund comes from configuration              |                                                                                                    | not covered    | not a request outcome                                                                          |
| AC03 | Quote amounts                                        | TC-3.1 to TC-3.6                                                                                   | covered        |                                                                                                |
| AC03 | Impossible refund percentage stops before the cancel | TC-3.7, TC-3.8                                                                                     | covered        | decided by the user, not stated in the ticket yet                                              |
| AC04 | T001 HTTP 500                                        | TC-4.1, xr-5512-error-code TC-1.7, xr-5512-error-code TC-5.4                                       | covered        |                                                                                                |
| AC04 | T001 code VPP0018 Host Response                      | TC-4.2, TC-4.20, TC-4.26, TC-4.30                                                                  | covered        |                                                                                                |
| AC04 | T002 code 400 not inforce                            | TC-4.3, TC-4.14, TC-4.27                                                                           | covered        |                                                                                                |
| AC04 | `success: false` with an unlisted error              | TC-4.4 to TC-4.6, TC-4.16, TC-4.19, xr-5512-error-code TC-2.2, xr-5512-error-code TC-2.3           | covered        |                                                                                                |
| AC04 | Errors without quote values                          | TC-4.15, TC-4.28                                                                                   | covered        |                                                                                                |
| AC04 | Other HTTP 4xx with an error                         | TC-4.12, TC-4.18, TC-4.23 to TC-4.25, xr-5540-quote-4xx TC-1.1 to TC-1.7, xr-5540-quote-4xx TC-4.2 | covered        |                                                                                                |
| AC04 | HTTP 401 and token failure                           | TC-4.11, TC-4.13, TC-4.29                                                                          | covered        |                                                                                                |
| AC04 | Other HTTP 5xx                                       | TC-4.7, TC-4.8, TC-4.21, xr-5512-error-code TC-1.6                                                 | covered        |                                                                                                |
| AC04 | Transport error                                      | TC-4.17                                                                                            | covered        |                                                                                                |
| AC04 | Timeout and rate limit                               | TC-4.9, TC-4.10, TC-4.22                                                                           | covered        |                                                                                                |
| AC04 | TMIS fault code                                      |                                                                                                    | not covered    | the shape of a real TMIS fault-code body is unknown                                            |
| AC04 | Other HTTP 4xx without an error                      | xr-5540-quote-4xx TC-2.1 to TC-2.3                                                                 | undecided      | the message for this row is with the BA; the cases expect the text that XR-5540 keeps          |
| AC05 | A quote with values and an error                     | TC-5.1                                                                                             | partly covered | the AC asks for captured TMIS answers; the reply is synthetic                                  |
| AC06 | No retry                                             | TC-6.1                                                                                             | covered        |                                                                                                |
| AC07 | Tenant from configuration                            | TC-4.3, TC-4.21, xr-5198-search TC-13.1 to TC-13.4                                                 | covered        | the XR-5198 cases check the tenant header on every TMIS call, the quote included               |
| AC08 | UAP's own answer                                     | TC-8.1 to TC-8.3                                                                                   | partly covered | no case: UAP refusing the request, an unknown integrator (no valid caller request causes them) |
| AC09 | Quote request                                        | TC-9.1, TC-9.2                                                                                     | covered        | read at TMIS; what the service sends to UAP is not observed                                    |
| AC10 | Zero refund reason                                   | TC-10.1 to TC-10.3, xr-5201-orchestration TC-4.2, xr-5201-orchestration TC-4.5                     | covered        |                                                                                                |
| AC11 | Unit tests                                           |                                                                                                    | not covered    | tests in the service repository                                                                |

## XR-5200

| AC   | Requirement                          | Cases                                                                                      | Coverage       | Note                                                                               |
| ---- | ------------------------------------ | ------------------------------------------------------------------------------------------ | -------------- | ---------------------------------------------------------------------------------- |
| AC01 | Payee from the lender's channel      | TC-1.1 to TC-1.4                                                                           | covered        |                                                                                    |
| AC02 | Payee details                        | TC-2.1 to TC-2.4                                                                           | covered        |                                                                                    |
| AC03 | Refund payable to and address update | TC-2.1 to TC-2.4                                                                           | covered        |                                                                                    |
| AC04 | Missing payee data                   | TC-4.1 to TC-4.3, xr-5439-optional-fields TC-2.1, xr-5439-optional-fields TC-2.2           | partly covered | no case: lender without a name or address (needs a configuration change)           |
| AC05 | Payee returned when the cancel fails | TC-5.1, TC-5.2                                                                             | covered        |                                                                                    |
| AC06 | Cancel request                       | TC-6.1 to TC-6.8                                                                           | covered        | read at TMIS; what the service sends to UAP is not observed                        |
| AC07 | No retry                             | TC-7.1                                                                                     | covered        |                                                                                    |
| AC08 | Accepted                             | TC-8.1, TC-8.16, TC-8.18                                                                   | covered        |                                                                                    |
| AC08 | HTTP 2xx other than 200              |                                                                                            | undecided      | HTTP 201 returns `CANCEL_RESULT_UNKNOWN` today, also when TMIS accepted the cancel |
| AC08 | Rejected                             | TC-8.2 to TC-8.5, TC-8.19 to TC-8.21, xr-5512-error-code TC-1.1, xr-5512-error-code TC-1.2 | covered        |                                                                                    |
| AC08 | Unknown                              | TC-8.6 to TC-8.13, TC-8.15, TC-8.17, TC-8.22, TC-8.23                                      | covered        |                                                                                    |
| AC08 | Token failure                        | TC-8.14                                                                                    | covered        |                                                                                    |
| AC09 | Rejected cancel keeps the quote      | TC-9.1                                                                                     | covered        |                                                                                    |
| AC10 | Unknown result is logged             | TC-10.1                                                                                    | partly covered | the alert is not observable locally                                                |
| AC11 | UAP's own rejection                  | TC-11.1 to TC-11.3                                                                         | covered        |                                                                                    |
| AC12 | Message and reference number         | TC-12.1                                                                                    | covered        |                                                                                    |
| AC13 | Unit tests                           |                                                                                            | not covered    | tests in the service repository                                                    |

## XR-5201

| AC   | Requirement                             | Cases                                  | Coverage       | Note                                                                              |
| ---- | --------------------------------------- | -------------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| AC01 | Search, quote and cancel in order       | TC-1.1                                 | covered        |                                                                                   |
| AC02 | A stop ends the call                    | TC-2.1 to TC-2.3                       | covered        |                                                                                   |
| AC03 | Objects by outcome                      | TC-3.1                                 | covered        |                                                                                   |
| AC04 | Resolution description                  | TC-4.1 to TC-4.8                       | covered        |                                                                                   |
| AC05 | Correlation ID                          | TC-5.1, xr-5198-search TC-13.1         | covered        | TC-5.1 alone does not require a provider call                                     |
| AC06 | Too little time for the cancel          | TC-6.1                                 | covered        |                                                                                   |
| AC07 | Budget ends during the search or quote  | TC-6.2, TC-6.4                         | covered        |                                                                                   |
| AC08 | Time runs out after the cancel started  | TC-6.3, TC-6.5, xr-5200-cancel TC-8.13 | covered        | a cancel never gets more than the time left, so the answer always arrives in time |
| AC09 | Timeouts are configuration              |                                        | not covered    | not a request outcome                                                             |
| AC10 | Latency in DEV                          |                                        | not covered    | not measurable locally                                                            |
| AC11 | Decision on the gateway timeout         |                                        | not covered    | a recorded decision                                                               |
| AC12 | One log entry per response, and metrics | TC-12.1                                | partly covered | the service emits no application metrics, so none can be checked                  |
| AC13 | One contract per call                   |                                        | not covered    | a rule for the caller                                                             |
| AC14 | Unit tests and a DEV end-to-end test    |                                        | not covered    | not a local check                                                                 |

## XR-5439

| AC   | Requirement                      | Cases                                           | Coverage    | Note                            |
| ---- | -------------------------------- | ----------------------------------------------- | ----------- | ------------------------------- |
| AC01 | Optional customer fields         | TC-1.1 to TC-1.4                                | covered     |                                 |
| AC02 | Customer payee check             | TC-2.1, TC-2.2                                  | covered     |                                 |
| AC03 | Payee name from one name         | TC-3.1, TC-3.2                                  | covered     |                                 |
| AC04 | Dealer payee without a ZIP       | TC-4.1                                          | covered     |                                 |
| AC05 | Name tie-break without a name    | TC-5.1 to TC-5.3                                | covered     |                                 |
| AC06 | Documentation                    |                                                 | not covered | not a request outcome           |
| AC07 | A valid request keeps its result | xr-5197-contract TC-5.1, cr-cancellation TC-1.1 | covered     |                                 |
| AC08 | Unit tests                       |                                                 | not covered | tests in the service repository |

## XR-5465

| AC   | Requirement                                    | Cases                                                    | Coverage         | Note                                                                                    |
| ---- | ---------------------------------------------- | -------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| AC01 | The header is not required                     | TC-1.1 to TC-1.6                                         | covered          |                                                                                         |
| AC02 | The header is ignored                          | TC-2.1                                                   | covered          |                                                                                         |
| AC03 | Unknown provider                               | TC-3.1 to TC-3.3                                         | covered          |                                                                                         |
| AC04 | Rejected provider configuration                |                                                          | not covered      | needs a change to stored configuration                                                  |
| AC05 | The old cross-integration rule is removed      | TC-2.1                                                   | covered          |                                                                                         |
| AC06 | Order: authentication before everything else   | TC-5.1                                                   | skipped (bypass) | bypass surface in `local`                                                               |
| AC06 | Order: the other checks                        | TC-5.2, TC-5.3                                           | partly covered   | no case: unavailable or rejected configuration (needs a change to stored configuration) |
| AC07 | Never `Provider.Unsupported`                   | TC-2.1, xr-5197-contract TC-7.1, xr-5197-contract TC-7.2 | covered          |                                                                                         |
| AC08 | Nothing is sent to UAP or TMIS on a 4xx or 500 | TC-3.1, TC-5.2, TC-5.3                                   | partly covered   | HTTP 4xx only; a 500 needs a change to stored configuration                             |
| AC09 | UAP receives the provider's integration        | TC-1.1, TC-2.1                                           | covered          | inferred from the TMIS calls; a service test asserts the header                         |
| AC10 | Logs                                           | TC-6.1, TC-6.2                                           | covered          |                                                                                         |
| AC11 | A request valid today is unchanged             | xr-5197-contract TC-5.1, cr-cancellation TC-1.1          | covered          |                                                                                         |
| AC12 | Tests                                          |                                                          | not covered      | tests in the service repository                                                         |

## XR-5490

The rule is recorded in OpenAPI contract v1.15; there is no numbered list of criteria. The numbers are the suite's sections.

| AC   | Requirement                         | Cases            | Coverage | Note |
| ---- | ----------------------------------- | ---------------- | -------- | ---- |
| AC01 | A missing dealer part is left out   | TC-1.1 to TC-1.5 | covered  |      |
| AC02 | Other payee checks are unchanged    | TC-2.1 to TC-2.3 | covered  |      |
| AC03 | TMIS rejects a payee without a name | TC-3.1           | covered  |      |

## XR-5512

The ticket lists required changes, not numbered criteria. The numbers are the suite's sections.

| AC   | Requirement                                | Cases            | Coverage | Note |
| ---- | ------------------------------------------ | ---------------- | -------- | ---- |
| AC01 | Code before the text, by reason            | TC-1.1 to TC-1.7 | covered  |      |
| AC02 | Text alone without a code                  | TC-2.1 to TC-2.4 | covered  |      |
| AC03 | First error with a text, with its own code | TC-3.1 to TC-3.4 | covered  |      |
| AC04 | The code as TMIS sent it                   | TC-4.1, TC-4.2   | covered  |      |
| AC05 | Texts that get no code                     | TC-5.1 to TC-5.7 | covered  |      |
| AC06 | Cut to 254 characters                      | TC-6.1 to TC-6.4 | covered  |      |

## XR-5540

The ticket lists required changes, not numbered criteria. The numbers are the suite's sections.

| AC   | Requirement                                             | Cases                                                                                            | Coverage | Note                                                        |
| ---- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------- |
| AC01 | A 4xx quote answer with a TMIS error returns that error | TC-1.1 to TC-1.7, xr-5199-quote TC-4.12, xr-5199-quote TC-4.18, xr-5199-quote TC-4.23 to TC-4.25 | covered  |                                                             |
| AC02 | A 4xx quote answer without an error                     | TC-2.1 to TC-2.3                                                                                 | covered  | the ticket keeps the text, but its wording is an open point |
| AC03 | 401, 408 and 429 keep their own reasons                 | TC-3.1 to TC-3.5                                                                                 | covered  |                                                             |
| AC04 | The not-inforce rule in a 4xx quote answer              | TC-4.1 to TC-4.3, xr-5199-quote TC-4.14                                                          | covered  |                                                             |
| AC05 | UAP's own 4xx is unchanged                              | xr-5199-quote TC-8.2                                                                             | covered  |                                                             |
| AC06 | The search is unchanged                                 | TC-6.1 to TC-6.3, xr-5198-search TC-10.2                                                         | covered  |                                                             |
| AC07 | The cancel is unchanged                                 | TC-7.1, xr-5512-error-code TC-1.1                                                                | covered  |                                                             |

## XR-5550

| AC   | Requirement                                   | Cases                                                                                                                                    | Coverage       | Note                                                                                                                                                                                       |
| ---- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC01 | Cancelled agreement, no refund data from TMIS | TC-1.1 to TC-1.3, xr-5199-quote TC-1.6, xr-5201-orchestration TC-4.7                                                                     | partly covered | only cancelPercent cannot be sent (the search transformer returns it as null), and a skip list naming another status needs a configuration change: unit tests in fis-contracts-routing     |
| AC02 | Active agreement, quote with a null refund    | TC-2.1 to TC-2.6                                                                                                                         | partly covered | the transformer turns a quote reply without an entry into a failed quote, so the service cannot receive an empty or message-only quote from the stack: unit tests in fis-contracts-routing |
| AC03 | A refund below the minimum is unchanged       | TC-3.1, xr-5199-quote TC-1.10, xr-5199-quote TC-10.1, xr-5199-quote TC-10.2                                                              | covered        |                                                                                                                                                                                            |
| AC04 | Other cases are unchanged                     | TC-4.1, TC-4.2, cr-cancellation TC-1.1, xr-5201-orchestration TC-4.1, xr-5199-quote TC-4.21, xr-5199-quote TC-4.22, xr-5199-quote TC-8.1 | partly covered | a cancelled agreement quoted because the skip list is empty needs a configuration change: unit tests in fis-contracts-routing                                                              |
| AC05 | Tests                                         |                                                                                                                                          | not covered    | the criterion asks for unit and contract tests, which are in fis-contracts-routing                                                                                                         |
