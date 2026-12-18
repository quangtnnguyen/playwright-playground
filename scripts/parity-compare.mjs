/**
 * Compares a legacy Postman run with a migrated Playwright run of the cancellation flow and writes
 * specs/002-cancellation-e2e-migration/parity/comparison.md (contracts/reporting-and-parity.md).
 *
 *   node scripts/parity-compare.mjs [.parity/legacy.txt] [.parity/migrated.xml]
 *
 * The legacy run is the Postman CLI `cli` report (JUnit is unavailable for multi-protocol
 * collections); a `.xml` legacy file is read as JUnit.
 *
 * Exits 1 when a `differ` row has no note in its traceability row.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const TICKETS = ['XR-5197', 'XR-5198', 'XR-5199', 'XR-5200', 'XR-5201']

function decode(text) {
    return text
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
}

function attribute(tag, name) {
    const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`))
    return match ? decode(match[1]) : ''
}

/** Test cases of a JUnit file: suite name, case name, and pass, fail, or skip. */
export function parseJUnit(xml) {
    const cases = []
    const suites = xml.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)
    for (const [, suiteTag, body] of suites) {
        const suite = attribute(suiteTag, 'name')
        const tests = body.matchAll(
            /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g
        )
        for (const [, caseTag, content = ''] of tests) {
            const status = /<(failure|error)\b/.test(content)
                ? 'fail'
                : /<skipped\b/.test(content)
                  ? 'skip'
                  : 'pass'
            cases.push({
                suite,
                classname: attribute(caseTag, 'classname'),
                name: attribute(caseTag, 'name'),
                status,
            })
        }
    }
    return cases
}

/**
 * Assertions of a Postman CLI `cli` report, in the JUnit case shape: suite `<folder> / <sub-folder>`.
 * `Pass  <title>` passes; `<n>. <title>` (a failed assertion) and `<n>\u2804 <error>` (a script or
 * request error) fail. Parsing stops at the run summary table.
 */
export function parseCliReport(text) {
    const cases = []
    let folder = ''
    let suite = ''
    for (const line of text.split(/\r?\n/)) {
        if (/^-{20,}\s*$/.test(line)) break
        const heading = line.match(/^(Sub-folder|Folder) (.+?)\s*$/)
        if (heading) {
            if (heading[1] === 'Folder') folder = heading[2]
            suite =
                heading[1] === 'Folder' ? folder : `${folder} / ${heading[2]}`
            continue
        }
        const passed = line.match(/^\s+Pass\s+(.+?)\s*$/)
        const failed = line.match(/^\s*\d+[.\u2804]\s+(.+?)\s*$/)
        if (passed || failed)
            cases.push({
                suite,
                classname: '',
                name: (passed ?? failed)[1],
                status: passed ? 'pass' : 'fail',
            })
    }
    return cases
}

/** Reads a report written by PowerShell redirection (UTF-16) or a tool (UTF-8). */
export function readReport(file) {
    const bytes = readFileSync(file)
    return bytes[0] === 0xff && bytes[1] === 0xfe
        ? bytes.subarray(2).toString('utf16le')
        : bytes.toString('utf8').replace(/^\uFEFF/, '')
}

/** One row per legacy request of the per-ticket tables. */
export function parseTraceability(text) {
    const entries = []
    let section = ''
    for (const line of text.split(/\r?\n/)) {
        const heading = line.match(/^##\s+(.+?)\s*$/)
        if (heading) {
            section = heading[1]
            continue
        }
        if (!TICKETS.includes(section) || !line.trim().startsWith('|')) continue
        if (/^\|\s*-/.test(line.trim())) continue
        const cells = line
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((cell) => cell.trim())
        if (cells[0] === 'Legacy request') continue
        const [legacy, caseRef, status, note = ''] = cells
        entries.push({ ticket: section, legacy, caseRef, status, note })
    }
    return entries
}

/** The legacy verdict of a request: every assertion passed, any failed, or not run. */
export function legacyVerdict(cases, name) {
    const own = cases.filter(
        (item) =>
            item.suite === name ||
            item.suite.endsWith(`/ ${name}`) ||
            item.suite.endsWith(` ${name}`)
    )
    if (!own.length || own.every((item) => item.status === 'skip'))
        return 'not run'
    return own.some((item) => item.status === 'fail') ? 'fail' : 'pass'
}

/** The migrated verdict of `<suite> TC-x.y`; a known gap is an expected failure. */
export function migratedVerdict(cases, entry) {
    const [suite, id] = entry.caseRef.split(' ')
    const title = new RegExp(`(^|› )${id.replace('.', '\\.')} —`)
    const own = cases.filter(
        (item) =>
            (item.suite.includes(`${suite}.spec.ts`) ||
                item.classname.includes(`${suite}.spec.ts`)) &&
            title.test(item.name)
    )
    if (!own.length || own.every((item) => item.status === 'skip'))
        return 'not run'
    if (own.some((item) => item.status === 'fail')) return 'fail'
    return entry.status === 'known gap' ? 'fail (known gap)' : 'pass'
}

/** agree, differ (with or without its recorded note), or not comparable. */
export function compare(entry, legacy, migrated) {
    if (entry.status === 'excluded')
        return { verdict: `not comparable (excluded: ${entry.note})` }
    if (legacy === 'not run' || migrated === 'not run')
        return {
            verdict: `not comparable (${legacy === 'not run' ? 'legacy' : 'migrated'} not run)`,
        }
    const same = legacy === migrated.replace(' (known gap)', '')
    if (same) return { verdict: 'agree' }
    return entry.note
        ? { verdict: `differ (legacy defect: ${entry.note})` }
        : { verdict: 'differ', unexplained: true }
}

export function buildComparison(entries, legacyCases, migratedCases) {
    return entries.map((entry) => {
        const legacy = legacyVerdict(legacyCases, entry.legacy)
        const migrated =
            entry.status === 'excluded'
                ? 'not run'
                : migratedVerdict(migratedCases, entry)
        return { entry, legacy, migrated, ...compare(entry, legacy, migrated) }
    })
}

export function renderComparison(rows, builds, date) {
    const lines = [
        '# Cancellation e2e parity comparison',
        '',
        `Date: ${date}`,
        `Contracts Routing image: ${builds.cr}`,
        `UAP proxy image: ${builds.uap}`,
        '',
        '| Legacy request | Legacy verdict | Case | Migrated verdict | Comparison |',
        '|---|---|---|---|---|',
        ...rows.map(
            ({ entry, legacy, migrated, verdict }) =>
                `| ${entry.legacy} | ${legacy} | ${entry.caseRef} | ${migrated} | ${verdict} |`
        ),
        '',
    ]
    const counts = {}
    for (const { verdict } of rows) {
        const key = verdict.split(' (')[0]
        counts[key] = (counts[key] ?? 0) + 1
    }
    lines.push(
        `Totals: ${Object.entries(counts)
            .map(([key, count]) => `${key} ${count}`)
            .join(', ')}`,
        ''
    )
    return lines.join('\n')
}

function image(container) {
    try {
        return execFileSync(
            'docker',
            ['inspect', container, '--format', '{{.Config.Image}} {{.Image}}'],
            { encoding: 'utf8' }
        ).trim()
    } catch {
        return 'unknown'
    }
}

function main() {
    const [
        legacyFile = '.parity/legacy.txt',
        migratedFile = '.parity/migrated.xml',
    ] = process.argv.slice(2)
    for (const file of [legacyFile, migratedFile]) {
        if (!existsSync(file)) {
            console.error(`Missing ${file}; see quickstart "Parity run".`)
            process.exit(1)
        }
    }
    const entries = parseTraceability(
        readFileSync(
            path.join(
                'tests',
                'cross-product',
                'cr-cancellation',
                'traceability.md'
            ),
            'utf8'
        )
    )
    const rows = buildComparison(
        entries,
        legacyFile.endsWith('.xml')
            ? parseJUnit(readReport(legacyFile))
            : parseCliReport(readReport(legacyFile)),
        parseJUnit(readReport(migratedFile))
    )
    const builds = {
        cr: process.env.PARITY_CR_IMAGE || image('fis-local-cr-api'),
        uap: process.env.PARITY_UAP_IMAGE || image('fis-local-uap-proxy'),
    }
    const output = path.join(
        'specs',
        '002-cancellation-e2e-migration',
        'parity',
        'comparison.md'
    )
    mkdirSync(path.dirname(output), { recursive: true })
    writeFileSync(
        output,
        renderComparison(rows, builds, new Date().toISOString().slice(0, 10))
    )
    const unexplained = rows.filter((row) => row.unexplained)
    console.log(`Wrote ${output} (${rows.length} rows)`)
    if (unexplained.length) {
        console.error(
            `Unexplained differences: ${unexplained.map((row) => row.entry.legacy).join(', ')}`
        )
        process.exit(1)
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    main()
