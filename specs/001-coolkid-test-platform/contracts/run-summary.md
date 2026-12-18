# Contract: Run Summary, Annotations, and Exit Policy

**Consumers**: engineers (console and HTML), a future pipeline (`summary.json`, `results.json`, `junit.xml`). **Requirements**: FR-012, FR-012a, FR-023, FR-024, FR-030, FR-035–FR-037, SC-006, SC-012, SC-014, SC-016.

## Output locations (per run, never shared)

Playwright clears `outputDir` when a run starts, so every artifact path includes the run ID:

| Artifact                                       | Path                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| Test output (traces, screenshots, attachments) | `test-results/<runId>/` (`outputDir`)                                 |
| HTML report                                    | `playwright-report/<runId>/` (`open: 'never'`)                        |
| JSON / JUnit                                   | `test-results/<runId>/results.json`, `test-results/<runId>/junit.xml` |
| Summary                                        | `test-results/<runId>/summary.json`                                   |

`npm run report` opens the newest HTML report.

## Reporters (`playwright.config.ts`)

`list`, `html`, `json`, `junit`, and `./shared/reporting/summary-reporter.ts`. Config loading prints nothing. All notices (the selection, "not yet covered", bypass and unavailable surfaces) are printed once, by the summary reporter in the runner process.

## Skip and blocked annotations (written by helpers)

Every non-test skip MUST go through a helper that pushes an annotation **before** calling `test.skip(true, reason)`:
Real-auth cases with a missing required identity instead record a `blocked` annotation and fail without calling `test.skip`.

| Helper                                                                       | Annotation `type`  | Reason format                                                                        |
| ---------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------ |
| `requireIdentity(id)`                                                        | `missing-identity` | `missing identity <product>/<identity>: set <VARS>`                                  |
| `requireIdentity(id, { authCase: true })`                                    | `blocked`          | `blocked by prerequisite: missing identity <product>/<identity>: set <VARS>`         |
| `requireRealAuth(surfaceId)`                                                 | `bypass`           | `real sign-in disabled: <surface> runs in bypass mode in <env>`                      |
| `markBlocked(reason)` (flow preflight, `requireSimulator`, `liveRouteProbe`) | `blocked`          | `blocked by <product\|prerequisite P<n>\|provider-simulator>: <detail>`              |
| `skipStubMode()`                                                             | `stub-mode`        | `Contracts Routing in stub mode (STUB_RESPONSE): enable CR_CANCELLATION_MODE=flow`   |
| `skipInEnvironment(envs, reason)`                                            | `not-available`    | `not applicable in <env>: <reason>` (spec edge case "Environment-specific features") |

Static skips written in a spec, such as `test.skip('TC-…')`, are counted under category `other`.

## Blocked classification for tests that never ran

Playwright does not dispatch tests whose dependency project failed, so they produce no `onTestEnd` event. The reporter handles this as follows:

1. `onBegin` takes an inventory of every test in the root suite, keyed by project, and records each project's dependency chain (transitively) from the config.
2. Setup results are captured. A failed `<product>-preflight` or `provider-simulator` setup test is a **named blocker**; its error message is the reason.
3. In `onEnd`, an inventoried test with no result is classified:
    - **blocked**, when a named blocker failed somewhere in its project's dependency chain;
    - otherwise **not run**, which covers `maxFailures` stops, interruptions, and runner errors.

    Not-run tests are counted separately and never reported as blocked.

4. Setup, seed, and platform projects are not counted as product tests.

Setup failures also count toward `maxFailures: 5`. If that cap stops the run, the remaining tests are **not run**, and the summary says so.

## `test-results/<runId>/summary.json`

```json
{
    "runId": "20261217-101500-a1b2c3",
    "label": "",
    "environment": "local",
    "status": "passed | passed-with-skips | failed | interrupted | timedout",
    "durationMs": 0,
    "groups": [
        {
            "product": "uap-standard-proxy",
            "layer": "api",
            "passed": 0,
            "failed": 0,
            "skipped": 0,
            "blocked": 0,
            "notRun": 0,
            "flaky": 0
        },
        {
            "flow": "cr-cancellation",
            "layer": "cross-product",
            "products": [
                "contracts-routing",
                "uap-standard-proxy",
                "transformer"
            ],
            "passed": 0,
            "failed": 0,
            "skipped": 0,
            "blocked": 0,
            "notRun": 0,
            "flaky": 0
        }
    ],
    "skipReasons": [
        {
            "category": "missing-identity|bypass|not-available|stub-mode|other",
            "product": "…",
            "count": 0,
            "examples": ["…"]
        }
    ],
    "blocked": [
        {
            "product": "transformer",
            "reason": "blocked by preflight: transformer.api unreachable at http://localhost:5000",
            "tests": 0
        }
    ],
    "bypassSurfaces": ["contracts-routing.api"],
    "unavailableSurfaces": [
        "express-recoveries.api",
        "express-recoveries.web",
        "express-recoveries.legacy-web",
        "uap-standard-proxy.config-ui"
    ],
    "notYetCovered": ["R5"]
}
```

Counting rules:

- A test counts once, by its final result.
- `flaky` means it passed on retry.
- `blocked` and `notRun` are excluded from `skipped`.
- Bypass notices include surfaces used by executed product or flow tests, including real-auth cases skipped because the surface is in bypass mode. Setup and platform tests do not add bypass notices.

## Console format (end of run)

```text
Run 20261217-101500-a1b2c3 · env local · PASSED WITH SKIPS
product / layer                 pass  fail  skip  blocked  not run
uap-standard-proxy / api          21     0     0        0        0
transformer / api                  3     0     0        0        0
contracts-routing / api            2     0     1        0        0   (1 bypass)
flow cr-cancellation               4     0     0        0        0
Bypass surfaces: contracts-routing.api
Not available in local: express-recoveries.api, express-recoveries.web, express-recoveries.legacy-web, uap-standard-proxy.config-ui
Not yet covered (planned): R5 express-recoveries → contracts-routing
```

A product with any skipped, blocked, or not-run test is visibly flagged (FR-036, SC-012).

## Exit policy (FR-036, SC-014)

- Playwright's own status stands for `failed`, `interrupted`, and `timedout`. A failed test, including a failed setup test, already makes the run fail.
- `async onEnd()` returns `{ status: 'failed' }` **only** to promote a run Playwright considers `passed` when anything is blocked or not run. It never downgrades or replaces another status.
- Skips alone keep exit code 0, with summary status `passed-with-skips`.
- The process exit code is therefore non-zero in 100% of runs with a failing test.

## Flow failure evidence (FR-024, SC-006)

On a failed flow assertion, the test attaches:

- `cr-response.json`: the Contracts Routing response.
- `cr-logs.json`: `GET /__local/logs?correlationId=<id>` (local only).
- `provider-calls.json`: the simulator journal for the VIN.
- `flow-hop.txt`: `failing hop: <caller> → <callee> | correlation id: <id>`.

The failure message starts with the same `failing hop` line. Hop attribution:

- No journal entry for the VIN → `contracts-routing → uap-standard-proxy`.
- A journal entry and a `PROVIDER_*` reason → `uap-standard-proxy → tmis-provider`.
- A transform or schema error → `uap-standard-proxy → transformer`.

Attachments are redacted: no `Authorization` headers, tokens, or secrets.
