# Fixtures

Import `{ test, expect }` from `@fixtures`. `index.ts` merges the API, UI, and flow fixtures.

- `api.fixture.ts` provides per-surface API contexts, authenticated UAP and Transformer contexts, and worker-scoped contexts for shared setup. Guard authenticated tests with `requireIdentity()`.
- `ui.fixture.ts` provides surface and role options, page models, stored sessions, and guarded session recovery. UI setup requires a registered surface and identity.
- `flow.fixture.ts` provides simulator scenarios, prerequisite and live-route checks, correlation IDs, stub-mode handling, and redacted failure evidence. Scenarios are isolated by synthetic VIN and released after each test.
