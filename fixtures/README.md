# Fixtures

Import `{ test, expect }` from `@fixtures`. `index.ts` merges the API, UI, and flow fixtures.

- `api.fixture.ts` provides per-surface API contexts, authenticated UAP and Transformer contexts, and worker-scoped contexts for shared setup. Guard authenticated tests with `requireIdentity()`.
- `ui.fixture.ts` provides surface and role options, page models, stored sessions, and guarded session recovery. UI setup requires a registered surface and identity.
- `flow.fixture.ts` provides simulator scenarios, prerequisite and live-route checks, correlation IDs, stub-mode handling, and redacted failure evidence. Scenarios are isolated by synthetic VIN and released after each test.
    - `tmisScenario(builder | 'not-reached')` registers the replies for a fresh VIN (or only tracks its journal) and attaches them as `tmis-scenario.json`. A registration the simulator cannot honour, such as a delay above its limit, reports the case as blocked.
    - `hookCorrelationId(hook)` returns `<hook>-<correlationId>` for a `fis-local` test hook.
    - `requireCasePrerequisite('P7' | 'P8' | 'P9')` checks a case prerequisite once per worker and marks the case blocked when it is missing.
