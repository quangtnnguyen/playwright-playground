import path from 'path'
import { pathToFileURL } from 'url'
import { test, expect } from '@fixtures'

type JUnitCase = {
    suite: string
    classname: string
    name: string
    status: string
}
type Entry = {
    ticket: string
    legacy: string
    caseRef: string
    status: string
    note: string
}
type Parity = {
    parseJUnit: (xml: string) => JUnitCase[]
    parseCliReport: (text: string) => JUnitCase[]
    parseTraceability: (text: string) => Entry[]
    buildComparison: (
        entries: Entry[],
        legacy: JUnitCase[],
        migrated: JUnitCase[]
    ) => {
        verdict: string
        legacy: string
        migrated: string
        unexplained?: boolean
    }[]
    renderComparison: (
        rows: unknown[],
        builds: { cr: string; uap: string },
        date: string
    ) => string
}

// A native import keeps the script an ES module (the test transform would compile it to CommonJS).
const nativeImport = new Function('url', 'return import(url)') as (
    url: string
) => Promise<Parity>
let parity: Parity
test.beforeAll(async () => {
    parity = await nativeImport(
        pathToFileURL(path.resolve('scripts', 'parity-compare.mjs')).href
    )
})

const legacyXml = `<?xml version="1.0"?>
<testsuites>
  <testsuite name="XR-5200 / XR-5200-AC08-cancel-accepted-is-cancelled" tests="2">
    <testcase name="status 200" classname="x"/>
    <testcase name="outcome" classname="x"/>
  </testsuite>
  <testsuite name="XR-5200 / XR-5200-AC04-dealer-zip" tests="1">
    <testcase name="no cancel" classname="x"><failure message="expected error"/></testcase>
  </testsuite>
  <testsuite name="XR-5200 / XR-5200-AC11-uap-error" tests="1">
    <testcase name="UAP_ERROR" classname="x"><failure message="got unknown"/></testcase>
  </testsuite>
  <testsuite name="XR-5200 / XR-5200-AC12-text" tests="1">
    <testcase name="text" classname="x"/>
  </testsuite>
  <testsuite name="XR-5200 / XR-5200-AC04-lender &amp; address [env-gated]" tests="1">
    <testcase name="skipped" classname="x"><skipped/></testcase>
  </testsuite>
</testsuites>`

const migratedXml = `<?xml version="1.0"?>
<testsuites>
  <testsuite name="cross-product/cr-cancellation/xr-5200-cancel.spec.ts">
    <testcase name="8. Reading the cancel answer › TC-8.1 — Accepted cancel is cancelled" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"></testcase>
    <testcase name="4. Incomplete payee data › TC-4.2 — Dealer without address" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"></testcase>
    <testcase name="11. UAP › TC-11.1 — UAP-made 4xx" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"></testcase>
    <testcase name="12. Text › TC-12.1 — TMIS text" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"><failure message="differs"/></testcase>
  </testsuite>
</testsuites>`

const traceability = `## XR-5200

| Legacy request | Case | Status | Note |
|---|---|---|---|
| XR-5200-AC08-cancel-accepted-is-cancelled | xr-5200-cancel TC-8.1 | migrated |  |
| XR-5200-AC04-dealer-zip | xr-5200-cancel TC-4.2 | migrated (rewritten) | ZIP variant follows XR-5439 |
| XR-5200-AC11-uap-error | xr-5200-cancel TC-11.1 | known gap | uap-error-reserved |
| XR-5200-AC12-text | xr-5200-cancel TC-12.1 | migrated |  |
| XR-5200-AC04-lender & address [env-gated] | — | excluded | needs a migration |
`

test('parity comparison joins verdicts through the traceability table', () => {
    const rows = parity.buildComparison(
        parity.parseTraceability(traceability),
        parity.parseJUnit(legacyXml),
        parity.parseJUnit(migratedXml)
    )
    expect(
        rows.map(({ legacy, migrated, verdict }) => [legacy, migrated, verdict])
    ).toEqual([
        ['pass', 'pass', 'agree'],
        ['fail', 'pass', 'differ (legacy defect: ZIP variant follows XR-5439)'],
        ['fail', 'fail (known gap)', 'agree'],
        ['pass', 'fail', 'differ'],
        ['not run', 'not run', 'not comparable (excluded: needs a migration)'],
    ])
    expect(rows.filter((row) => row.unexplained)).toHaveLength(1)
    const markdown = parity.renderComparison(
        rows,
        { cr: 'fis-local/cr:debug', uap: 'fis-local/uap-proxy:debug' },
        '2026-12-18'
    )
    expect(markdown).toContain('Contracts Routing image: fis-local/cr:debug')
    expect(markdown).toContain('Totals: agree 2, differ 2, not comparable 1')
})

test('a Postman CLI report gives the same legacy verdicts as JUnit', () => {
    const report = [
        'Folder XR-5200',
        'Sub-folder XR-5200-AC08-cancel-accepted-is-cancelled',
        '',
        '  DELETE http://localhost:8444/__calls?vin=T1 [errored]',
        '     Could not read response data.',
        '  POST http://localhost:8080/v1/product-contracts/cancellations [200 OK, 534 B, 65 ms]',
        '  Pass  status 200',
        '  Pass  outcome',
        'Sub-folder XR-5200-AC04-dealer-zip',
        '  Pass  status 200',
        '12. no cancel',
        'Sub-folder XR-5200-AC11-uap-error',
        '  1\u2804 Error in prerequest-script',
        'Sub-folder XR-5200-AC12-text',
        '  Pass  text',
        'Sub-folder XR-5200-AC04-lender & address [env-gated]',
        '-------------------------------------------------',
        ' 12.  AssertionError  no cancel',
        '      inside "XR-5200 / XR-5200-AC12-text"',
    ].join('\n')
    const entries = parity.parseTraceability(traceability)
    const verdicts = (cases: JUnitCase[]) =>
        parity
            .buildComparison(entries, cases, parity.parseJUnit(migratedXml))
            .map((row) => row.legacy)
    expect(verdicts(parity.parseCliReport(report))).toEqual(
        verdicts(parity.parseJUnit(legacyXml))
    )
})

test('parity comparison treats unrun cases as not comparable', () => {
    const entries = parity.parseTraceability(traceability).slice(0, 1)
    const skipped = parity.parseJUnit(
        migratedXml.replace(
            '› TC-8.1 — Accepted cancel is cancelled" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"></testcase>',
            '› TC-8.1 — Accepted cancel is cancelled" classname="cross-product/cr-cancellation/xr-5200-cancel.spec.ts"><skipped/></testcase>'
        )
    )
    expect(
        parity.buildComparison(
            entries,
            parity.parseJUnit(legacyXml),
            skipped
        )[0].verdict
    ).toBe('not comparable (migrated not run)')
    expect(
        parity.buildComparison(entries, [], parity.parseJUnit(migratedXml))[0]
            .verdict
    ).toBe('not comparable (legacy not run)')
})
