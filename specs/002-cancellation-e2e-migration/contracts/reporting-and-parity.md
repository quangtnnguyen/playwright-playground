# Contract: Reporting, Traceability, and Parity Comparison

Covers FR-001, FR-008, FR-017, SC-001, SC-003, SC-007; research R9, R10.

## Summary reporter (`shared/reporting/summary-reporter.ts`)

- New classification `knownGap`: a case whose `expectedStatus` is `failed`, whose final status is `failed`, and which carries a `known-gap` annotation. It is counted in its own column (`known gap`), listed per gap ID with its description, and never counted as `passed`.
- Table header becomes `product / layer | pass | fail | skip | blocked | known gap | not run`.
- A run with known gaps exits as it would without them but MUST print `not a full pass: <n> known gap(s)` (same rule as skips).
- The case runner marks the failure as expected only after it confirms the gap's recorded `actual` result. A case that now meets its expectation is `failed`, with the message `known gap <id> no longer reproduces: remove knownGap`; a case that breaks in any other way is `failed` too.
- `tests/_platform/reporter.spec.ts` covers the new classification.

## Known gap registry

`tests/cross-product/cr-cancellation/known-gaps.ts` — literal map `KnownGapId → { description, actual }`, where `actual` is the wrong result returned today, laid over the row's `expect`. The three gaps carried over from the legacy suite no longer reproduce on the current stack (verified by the full run and the parity run) and were removed. They were:

| ID                   | Description                                                            |
| -------------------- | ---------------------------------------------------------------------- |
| `uap-header-fix`     | UAP build lacks the forwarded-header fix (a2a9a32c)                    |
| `uap-error-reserved` | UAP_ERROR is reserved and not returned yet                             |
| `resolution-text`    | resolutionDescription/resolutionCode follow the code, not XR-5201 AC04 |

## Traceability (`tests/cross-product/cr-cancellation/traceability.md`)

One section per ticket; one row per legacy request (columns in [data-model.md](../data-model.md) §9). Updated by each increment for its ticket (FR-027). Verified by a platform test against `legacy-requests.txt` and the case tables.

## Parity comparison

Inputs: legacy JUnit (`postman collection run … --reporters cli,junit --reporter-junit-export .parity/legacy.xml`), migrated JUnit (`PLAYWRIGHT_JUNIT_OUTPUT_FILE=.parity/migrated.xml npx playwright test --grep @flow:cr-cancellation --reporter=junit`), and the traceability table.

Verdict mapping:

| Source         | Pass                            | Fail                 | Other                                                       |
| -------------- | ------------------------------- | -------------------- | ----------------------------------------------------------- |
| Legacy request | all `pm.test` assertions passed | any assertion failed | skipped (`runEnvGated=false`) → `not run`                   |
| Migrated case  | passed                          | failed               | skipped/blocked → `not run`; known gap → `fail (known gap)` |

`scripts/parity-compare.mjs` writes `specs/002-cancellation-e2e-migration/parity/comparison.md`: header with both stack build identifiers (cr-api image, UAP image) and date; one row per traceability entry: `agree`, `differ` (requires a recorded legacy-defect note in the traceability row), or `not comparable` (reason). Exit code 1 if any `differ` lacks a note. `.parity/` is gitignored; only `comparison.md` is committed.
