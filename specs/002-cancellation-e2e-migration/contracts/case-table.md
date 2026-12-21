# Contract: Case Tables and Suite Files

Covers FR-001–FR-006, FR-013, FR-021; research R1, R3, R12.

## Files per suite

```text
tests/cross-product/cr-cancellation/
├── <suite>.spec.ts      # calls defineCaseTests(); holds bespoke literal test() cases
├── <suite>.cases.ts     # exports suiteTags, sections, rows (literals only)
└── <suite>.plan.md      # human-authored; one heading per TC ID under its numbered section
```

Suites: `cr-cancellation` (smoke, re-expressed pilot), `xr-5200-cancel`, `xr-5198-search`, `xr-5199-quote`, `xr-5201-orchestration`, `xr-5197-contract`.

## `<suite>.cases.ts`

```ts
export const suiteTags = ['@xr-5200'] as const // literal array
export const sections = {
    1: 'AC01 — payee',
    8: 'AC08 — reading the answer',
} as const
export const rows = [
    {
        id: 'TC-8.12',
        title: 'Cancel HTTP 503 is an unknown result',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5200-AC08-cancel-http-503-is-unknown',
        tmis: { cancel: httpError(503, 'Synthetic service unavailable') },
        expect: {
            outcome: 'error',
            reasonCode: 'CANCEL_RESULT_UNKNOWN',
            cancelCallStatus: 'unknown',
            retryable: false,
            calls: { cancel: 1 },
        },
    },
] as const satisfies readonly CancellationCase[]
```

Rules:

1. `id`, `title`, `purpose`, `ac`, `legacy`, `auth`, `knownGap` MUST be string literals; `suiteTags` and `sections` MUST be literal.
2. Each row's section (`TC-<n>.…`) MUST exist in `sections`; the plan MUST contain `## <n>. <section title>` and `### TC-<n>.<m> — <title>`.
3. Only differences from `happyPath()` appear in `tmis`; reply values are written with named builders or inline literals, never by reference to another row.
4. `tmis: 'not-reached'` rows (validation) assert zero recorded calls for their VIN.
5. A one-off (bespoke) case reuses its AC's section number in a separate `test.describe('<n>. <title> — bespoke')`, and the plan lists it under the same `## <n>.` section. The XR-5201 time-budget cases form one plan section, `## 6. Time budget`, with IDs `TC-6.1`–`TC-6.3` tagged `@ac-06`, `@ac-07`, `@ac-08` respectively. One-off cases add the derived tags (`@hook`, `@transport-fault`, `@timing`) by hand; for example, the XR-5200 AC08 9 s cancel case carries `@timing`.

## `defineCaseTests(sections, rows, suiteTags)` (in `case-table.ts`)

For each section, in numeric order, emits `test.describe('<n>. <title>', { tag: [...flowTags, ...suiteTags] }, …)`; inside, one `test('<id> — <title>', { tag: ['@<purpose>', '@ac-<nn>', ...(auth ? ['@auth'] : [])] }, …)` per row. Flow tags: `@contracts-routing`, `@uap-standard-proxy`, `@transformer`, `@cross-product`, `@flow:cr-cancellation`. The generator also derives these from the row:

- `hook` set → adds `'P8'` to `requires` (if absent) and the tag `@hook`;
- any `dropped()`, `raw()`, or `jsonNull()` reply in `tmis` → adds the tag `@transport-fault`;
- any `slow()` reply in `tmis` → adds the tag `@timing`;
- `auth` set → adds `@auth`.

Bespoke literal tests in the same file follow rule 5 and carry the same derived tags by hand. The XR-5201 time-budget cases (section 6) live in one `test.describe.serial` tagged `@time-budget`, so a single worker pays the P9 probe once.

## Platform check extension (`tests/_platform/tags-and-plans.spec.ts`)

When `<suite>.cases.ts` exists beside a spec that calls `defineCaseTests`, the discovered cases are the literal `test()` calls **plus** the rows, with tags = flow tags + `suiteTags` + row tags and section = the row's ID number. All existing assertions apply unchanged (case IDs equal plan IDs, one purpose tag, flow products present, describe sections mirror plan sections). A non-literal identifying field fails the check with `<file>: case table rows must use literals`.

## Traceability check (new platform test)

`tests/cross-product/cr-cancellation/traceability.md` MUST list every legacy request name exactly once (the list is committed as `tests/cross-product/cr-cancellation/legacy-requests.txt`, 169 names, generated once from the docker-stack branch), and every `legacy` value in every case table MUST appear in it with the matching case ID.
