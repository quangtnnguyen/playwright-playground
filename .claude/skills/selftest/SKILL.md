---
name: selftest
description: Self-test a ticket against the local stack and build its evidence folder (evidence-report.html, screenshots, logs, self-test report, Jira comment). Use when the user asks to self-test a ticket, rerun a self-test, or create or refresh an evidence report, for example "self-test XR-1234" or "evidence report for XR-1234".
argument-hint: '<ticket> [runId]'
---

# Self-test a ticket

Output: `plans/reports/xr-<ticket>-self-test-<yymmdd>/`, dated by the run. For a repeat on the same day add `-rerun`; never overwrite an earlier self-test. `plans/` is ignored by git.

| File                                          | Source                                       |
| --------------------------------------------- | -------------------------------------------- |
| `evidence-report.html`, `images/`             | `scripts/evidence-report.mjs`                |
| `intro.html`                                  | written by you, shown at the top of the page |
| `self-test-report.md`, `jira-comment.md`      | written by you                               |
| `evidence/cr-api-requests-and-logs.json`      | `scripts/collect-cr-logs.mjs`                |
| `evidence/playwright-results.json`            | `test-results/<runId>/results.json`          |
| `evidence/junit.xml`                          | `test-results/<runId>/junit.xml`             |
| `evidence/playwright-html-report-<runId>.zip` | `playwright-report/<runId>/`                 |

## 1. Choose the cases

1. Find the ticket's section in the flow's `tests/cross-product/<flow>/ac-coverage.md` and its `xr-<ticket>-*.plan.md`.
2. List every case that checks the ticket, including cases in other suites. They do not carry the ticket's tag. Also check the service's commits for the ticket: a later fix may be tested only in another suite.
3. If a requirement has no case, say so in the report. Do not add tests unless asked.

## 2. Choose the run

Run the tests by default. Use an existing run when the user names one, or when the stack is down and a recorded run covers the cases; then tell the user it is not a new run and give its date.

For a new run:

1. Check that the stack answers (Contracts Routing: `http://localhost:8080`). Never start or reset `fis-local`; if it is down, ask the user to start it.
2. Record the branch, short commit and uncommitted changes of this repository and of each service checkout. Check that the running image was built from that commit. If you cannot, say so in the report.
3. Run the cases. Quote the pattern, and join titles from other suites with `|`:

    ```bash
    npx playwright test --project=cross-product --grep "@xr-<ticket>|<title of a case in another suite>"
    ```

4. Read the run ID from the output or the newest folder in `test-results/`.
5. Collect the logs **immediately**. Later requests push rows out and a restart loses them:

    ```bash
    node scripts/collect-cr-logs.mjs <runId> --out <dir>/evidence/cr-api-requests-and-logs.json
    ```

6. Copy `results.json` and `junit.xml`, and zip the HTML report (PowerShell):

    ```powershell
    Compress-Archive -Path playwright-report/<runId>/* -DestinationPath <dir>/evidence/playwright-html-report-<runId>.zip
    ```

7. For the regression section, run the whole flow (`--grep "@flow:<flow>"`) after collecting the logs, or cite a recorded run on the same build.

On the first run after the simulator starts, the check `simulator journal holds what was sent` can fail with `Expected substring: not ""` and block every case: the check asked for a token before the simulator's default replies were registered. Run the same command again. If it fails a second time, investigate.

## 3. Build the page

Write `intro.html` first (an HTML fragment): the result, what the ticket changes, a table of the service under test and downstream, the requirements with their cases, open points, and what is not verified. Then:

```bash
node scripts/evidence-report.mjs <runId> --out <dir> --title "XR-<ticket> self-test evidence" \
    --intro <dir>/intro.html --images --grep @xr-<ticket> --grep "TC-x.y — <start of the title>"
```

- Repeat `--grep` for each case from another suite, with enough of the title to be unique: suites reuse case IDs.
- Check that the printed number of tests equals your list, then open `images/00-summary.png` and one case image.
- Check that every provider operation the case called shows its request **and** its response. The responses come from the run's `<provider>-scenario.json`, the replies registered in the simulator, because the simulator's journal records only requests. `not recorded` means the run has no scenario for that VIN: find out why before you use the report.
- For a provider that is new to the report, check that its fixture attaches `<provider>-scenario.json` (`vin`, and one reply per operation name) and `provider-calls.json`, and compare one case's responses with its scenario. If they do not match, extend `providerReply()` in `scripts/evidence-report.mjs`.
- A second case with the same ID gets the image suffix `-2`.

## 4. Write the report and the comment

Follow the newest `plans/reports/xr-*-self-test-*` folder.

- `self-test-report.md`: result with counts, run ID and time (UTC+7), build under test, cases, regression, limits, evidence list.
- `jira-comment.md`: result, build, the changed behaviour, regression, open points, not verified. Keep it short. Do not post it unless asked.

Rules:

- Take every count and message from `results.json`. Never write PASS when a selected case failed, was skipped or was blocked. A `known-gap` case is not a full pass.
- Name evidence that is missing and why. Do not rebuild logs from another run.
- State what the stack cannot show: the provider is simulated and `local` bypasses sign-in.
- Before calling a result a contradiction with the test-case document, read that case's Scenario and Preconditions.
- No credentials or personal data in any file.

## 5. Finish

Give the user the result, the path of `evidence-report.html`, and anything missing or not verified. Mention the cleanup scripts if the run created data.
