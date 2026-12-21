# Quickstart: Validate the Cancellation e2e Migration

**Feature**: [spec.md](./spec.md) · Contracts: [case tables](./contracts/case-table.md), [simulator replies](./contracts/simulator-replies.md), [prerequisites](./contracts/prerequisites.md), [reporting and parity](./contracts/reporting-and-parity.md)

## 1. Prerequisites

- `fis-local` running in flow mode with raised timeouts (`CR_CANCELLATION_MODE=flow`, `UAP_TIMEOUT_SEARCH_MS=20000`, `UAP_TIMEOUT_QUOTE_MS=12000`). The suite never starts or changes it.
- `.env` from `.env.example`, including `SIM_KEYSTORE_PASSWORD`, `FIS_LOCAL_DIR`, and (new) `SIM_FAULT_PORT` (default `8443`).
- Nothing else listening on 8443 (stop the legacy Postman mock if it runs).
- Flow prerequisites prepared: `npm run seed` (P1–P6). P7 and P8's UAP configuration come from the stack's own migrations and onboarding; they are only verified.

```powershell
npm run sim:certs; npm run sim:up
```

**Expected**: `coolkid-sim-gateway-1` healthy; `https://127.0.0.1:8443/tmis-token-fault` answers 401.

## 2. Offline checks (every increment)

```powershell
npx tsc --noEmit
npm run test:platform
```

**Expected**: green. Covers reply vocabulary shapes, `exact()` numbers, reply→mapping translation, gateway drop/timeout/fault listener, case-table discovery in the tags-and-plans check, traceability completeness, and the `knownGap` reporter classification.

## 3. Simulator self-checks (User Story 5)

```powershell
npx playwright test --project=provider-simulator
```

**Expected**: all pass with only the simulator running; an unscripted VIN gets `501 not scripted`.

## 4. Migrated suite (User Stories 1–4)

```powershell
npx playwright test --project=cross-product --grep "@flow:cr-cancellation"
npx playwright test --project=cross-product --grep "@xr-5200"            # one ticket
npx playwright test --project=cross-product --grep "@time-budget|@timing|@transport-fault|@hook" --repeat-each=5   # SC-006
npm run report
```

**Expected**:

- Summary row `flow cr-cancellation`: failures 0; blocked 0 when P7–P9 are present; `skip` = 2 (XR-5197 AC01 auth on bypass); `known gap` count matches the traceability table; "not a full pass" printed when known gaps or skips exist; the process exits 0. Excluded legacy checks appear only in the traceability table.
- Wall-clock ≤ 10 minutes (SC-008).
- Any case in the HTML report shows `tmis-scenario.json` and `provider-calls.json` (SC-004, FR-008).
- Blocking check for P8: run once with `$env:SIM_FAULT_PORT = '18443'` (a port TMISFAULT's token URL does not use). The five hook cases report `blocked by prerequisite P8: …` and everything else is unchanged.

Concurrency (SC-009): run the full command in two terminals at once; both summaries show 0 failures.

## 5. Parity comparison run (SC-003, once, maintainer)

Sequential; other users of the stack must be idle. The Postman CLI supports only its `cli` reporter for this multi-protocol collection, so the legacy verdicts come from the CLI report.

```powershell
npm run sim:down
npm run seed:restore                                   # TMIS endpoints back to the legacy mock origin
docker compose restart uap-proxy                       # in $env:FIS_LOCAL_DIR: drop the simulator's cached TMIS token
# in $env:FIS_LOCAL_DIR (docker-stack checkout):
postman mock run postman/mocks/tmis --port 8444 -e .certs/tmis-mock-tls.environment.yaml   # separate terminal
postman collection run "postman/collections/Contracts Routing · TMIS e2e" `
  -e "postman/environments/Contracts Routing · docker local.environment.example.yaml" `
  --ssl-extra-ca-certs .certs/ca-bundle.pem -k --reporters cli --color off > <repo>/.parity/legacy.txt
# stop the Postman mock, then in this repository:
npm run seed; npm run sim:up                           # then restart uap-proxy again
$env:PLAYWRIGHT_JUNIT_OUTPUT_FILE = '.parity/migrated.xml'
npx playwright test --project=cross-product --grep "@flow:cr-cancellation" --reporter=junit
node scripts/parity-compare.mjs .parity/legacy.txt .parity/migrated.xml
```

- `-k`: the mock's certificate is a self-signed leaf that the CA bundle cannot anchor; only the direct mock-contract requests use TLS.
- The CLI prints `[errored] Could not read response data.` for requests sent from scripts (`/__calls`, some cancellation variants) although the scripts receive the responses; the call-log assertions still run.
- If `.seed-state/local/` holds no repoint state (the TMIS endpoints already point at the simulator, `https://host.docker.internal:9443`), skip `seed:restore` and `seed` and forward 9443 to the mock while it runs: `node -e "const n=require('net');n.createServer(c=>{const u=n.connect(8443,'127.0.0.1');c.pipe(u).pipe(c);c.on('error',()=>u.destroy());u.on('error',()=>c.destroy())}).listen(9443)"`. The `uap-proxy` restarts are still needed.
- The Auth0 smoke request needs real config credentials; it does not affect the ticket rows.

**Expected**: `specs/002-cancellation-e2e-migration/parity/comparison.md` written with both build identifiers; every row `agree`, `not comparable` (with reason), or `differ` with a recorded legacy-defect note; the script exits 0.

## 6. Done criteria per increment (FR-027)

- [ ] Ticket's rows and bespoke cases present; plan headings match (platform check green).
- [ ] Traceability section for the ticket complete; rewrites noted.
- [ ] Section 4 run for that ticket green apart from declared known gaps and bypass skips (blocked 0 with P7–P9 present); counts stated in the change description.
- [ ] `npx prettier --check <changed files>` clean.
