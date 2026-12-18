# CoolKid test platform

Playwright API, UI, and cross-product test infrastructure for CoolKid products. The current live suites target UAP, Transformer, and Contracts Routing; UI scaffolding is available when a UI surface is registered.

## Prerequisites and setup

- Node.js 24 and npm, Docker, and a running `fis-local` stack.
- Run `npm ci`, copy `.env.example` to `.env`, and supply the required identities and local settings. Never commit credentials.
- For UI tests, install Chromium with `npx playwright install chromium`.
- For cross-product flows, configure the simulator and prerequisites as described in [AGENTS.md](AGENTS.md) and the [validation guide](specs/001-coolkid-test-platform/quickstart.md). Tests do not start or reset `fis-local`.

## Commands

- `npm test` — default tests.
- `npm run test:platform` — offline platform checks.
- `npm run test:smoke` / `npm run test:flows` — smoke or cross-product tests.
- `npm run seed` / `npm run seed:restore` — prepare or restore flow prerequisites.
- `npm run sim:certs`, `npm run sim:up`, `npm run sim:down` — manage the provider simulator.
- `npm run report` — open the newest HTML report.

## Layout

Product tests and adjacent plans live in `tests/<product>/<layer>/`; cross-product flows are in `tests/cross-product/`. Product descriptors and clients are in `products/`, environment selection in `config/`, shared fixtures in `fixtures/`, and common infrastructure in `shared/`. See [AGENTS.md](AGENTS.md) for the contributor guide, configuration, selection, and cleanup.
