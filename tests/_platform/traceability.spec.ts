import { existsSync, readdirSync, readFileSync } from 'fs'
import path from 'path'
import { test, expect } from '@fixtures'
import type { CancellationCase } from '@tests/cross-product/cr-cancellation/case-table'
import { knownGaps } from '@tests/cross-product/cr-cancellation/known-gaps'

const directory = path.resolve('tests', 'cross-product', 'cr-cancellation')
const TICKETS = ['XR-5197', 'XR-5198', 'XR-5199', 'XR-5200', 'XR-5201']
const STATUSES = new Set([
    'migrated',
    'migrated (rewritten)',
    'known gap',
    'skipped (bypass)',
    'excluded',
])

interface Entry {
    ticket: string
    legacy: string
    caseRef: string
    status: string
    note: string
}

function cells(line: string): string[] {
    return line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim().replace(/^`|`$/g, ''))
}

/** Rows of the per-ticket tables and of the out-of-scope table. */
function parseTraceability(text: string): {
    entries: Entry[]
    outOfScope: string[][]
    sections: string[]
} {
    const entries: Entry[] = []
    const outOfScope: string[][] = []
    const sections: string[] = []
    let section = ''
    for (const line of text.split(/\r?\n/)) {
        const heading = line.match(/^##\s+(.+?)\s*$/)
        if (heading) {
            section = heading[1]
            sections.push(section)
            continue
        }
        if (!line.trim().startsWith('|') || /^\|\s*-/.test(line.trim()))
            continue
        const row = cells(line)
        if (row[0] === 'Legacy request' || row[0] === 'Ticket') continue
        if (section.startsWith('Out of scope')) outOfScope.push(row)
        else if (TICKETS.includes(section)) {
            const [legacy, caseRef, status, note = ''] = row
            entries.push({ ticket: section, legacy, caseRef, status, note })
        }
    }
    return { entries, outOfScope, sections }
}

function legacyRequests(): string[] {
    return readFileSync(path.join(directory, 'legacy-requests.txt'), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
}

function caseTables(): { suite: string; rows: readonly CancellationCase[] }[] {
    return readdirSync(directory)
        .filter((file) => file.endsWith('.cases.ts'))
        .map((file) => ({
            suite: file.replace(/\.cases\.ts$/, ''),
            rows: (
                require(path.join(directory, file)) as {
                    rows: readonly CancellationCase[]
                }
            ).rows,
        }))
}

function migratedTickets(): string[] {
    const specs = readdirSync(directory).filter((file) =>
        file.endsWith('.spec.ts')
    )
    return TICKETS.filter((ticket) =>
        specs.some((file) => file.startsWith(`${ticket.toLowerCase()}-`))
    )
}

test('traceability lists legacy requests once, under their ticket, with valid statuses', () => {
    const legacy = legacyRequests()
    expect(legacy).toHaveLength(169)
    expect(new Set(legacy).size).toBe(legacy.length)
    const { entries, outOfScope, sections } = parseTraceability(
        readFileSync(path.join(directory, 'traceability.md'), 'utf8')
    )
    expect(sections).toEqual(
        expect.arrayContaining([
            ...TICKETS,
            'Out of scope (Not a Postman check)',
        ])
    )
    const seen = new Set<string>()
    for (const entry of entries) {
        expect(legacy, `unknown legacy request: ${entry.legacy}`).toContain(
            entry.legacy
        )
        expect(entry.legacy.startsWith(`${entry.ticket}-`), entry.legacy).toBe(
            true
        )
        expect(seen.has(entry.legacy), `listed twice: ${entry.legacy}`).toBe(
            false
        )
        seen.add(entry.legacy)
        expect(
            STATUSES.has(entry.status),
            `${entry.legacy}: ${entry.status}`
        ).toBe(true)
        if (entry.status === 'excluded')
            expect(
                entry.note,
                `${entry.legacy}: excluded without a note`
            ).not.toBe('')
        if (entry.status !== 'excluded')
            expect(entry.caseRef, entry.legacy).toMatch(
                /^[a-z0-9-]+ TC-\d+\.\d+$/
            )
    }
    for (const row of outOfScope) {
        expect(row[0], row.join(' | ')).toMatch(/^XR-\d{4}$/)
        expect(row[1], row.join(' | ')).toMatch(/^AC\d{2}$/)
        expect(row[2], row.join(' | ')).not.toBe('')
    }
    for (const ticket of migratedTickets()) {
        const missing = legacy.filter(
            (name) => name.startsWith(`${ticket}-`) && !seen.has(name)
        )
        expect(
            missing,
            `${ticket}: legacy requests missing from traceability`
        ).toEqual([])
    }
})

test('case-table legacy names appear in traceability with their case ID', () => {
    const { entries } = parseTraceability(
        readFileSync(path.join(directory, 'traceability.md'), 'utf8')
    )
    const byName = new Map(entries.map((entry) => [entry.legacy, entry]))
    for (const { suite, rows } of caseTables()) {
        for (const row of rows) {
            for (const name of [row.legacy].flat()) {
                expect(
                    byName.get(name)?.caseRef,
                    `${suite} ${row.id}: ${name}`
                ).toBe(`${suite} ${row.id}`)
            }
        }
    }
    for (const entry of entries.filter((item) => item.status !== 'excluded')) {
        const [suite, id] = entry.caseRef.split(' ')
        const plan = path.join(directory, `${suite}.plan.md`)
        expect(existsSync(plan), `${entry.legacy}: no plan for ${suite}`).toBe(
            true
        )
        expect(
            new RegExp(`^#{2,6}\\s+${id.replace('.', '\\.')}\\b`, 'm').test(
                readFileSync(plan, 'utf8')
            ),
            `${entry.legacy}: ${entry.caseRef} not in its plan`
        ).toBe(true)
    }
})

test('known gap, auth, and hook rows carry their traceability status', () => {
    const { entries } = parseTraceability(
        readFileSync(path.join(directory, 'traceability.md'), 'utf8')
    )
    const byCase = new Map(entries.map((entry) => [entry.caseRef, entry]))
    for (const { suite, rows } of caseTables()) {
        for (const row of rows) {
            const entry = byCase.get(`${suite} ${row.id}`)
            if (row.knownGap) {
                expect(Object.keys(knownGaps), `${suite} ${row.id}`).toContain(
                    row.knownGap
                )
            }
            // A ticket-sourced row (`legacy: []`) has no traceability entry to mark.
            if (row.knownGap && [row.legacy].flat().length)
                expect(entry, `${suite} ${row.id}`).toMatchObject({
                    status: 'known gap',
                    note: row.knownGap,
                })
            if (row.auth && [row.legacy].flat().length)
                expect(entry?.status, `${suite} ${row.id}`).toBe(
                    'skipped (bypass)'
                )
            if (row.hook && !row.knownGap && [row.legacy].flat().length)
                expect(entry?.note, `${suite} ${row.id}`).toContain(
                    'requires P8'
                )
        }
    }
    for (const entry of entries.filter((item) => item.status === 'known gap'))
        expect(Object.keys(knownGaps), entry.legacy).toContain(entry.note)
})

test('executable cases cover at least 95% of the comparable legacy requests (SC-002)', () => {
    const { entries } = parseTraceability(
        readFileSync(path.join(directory, 'traceability.md'), 'utf8')
    )
    const legacy = legacyRequests()
    const excluded = entries.filter((entry) => entry.status === 'excluded')
    const executable = entries.filter(
        (entry) => !['excluded', 'skipped (bypass)'].includes(entry.status)
    )
    const ratio = executable.length / (legacy.length - excluded.length)
    console.log(
        `SC-002: ${executable.length} executable / ${legacy.length - excluded.length} comparable legacy requests = ${(ratio * 100).toFixed(1)}%`
    )
    expect(entries).toHaveLength(legacy.length)
    expect(ratio).toBeGreaterThanOrEqual(0.95)
})

test('traceability parsing reads ticket rows and out-of-scope rows', () => {
    const parsed = parseTraceability(
        [
            '## XR-5200',
            '| Legacy request | Case | Status | Note |',
            '|---|---|---|---|',
            '| `XR-5200-AC01-a` | xr-5200-cancel TC-1.1 | migrated | |',
            '| XR-5200-AC04-b | — | excluded | lender without address |',
            '## Out of scope (Not a Postman check)',
            '| Ticket | AC | Reason |',
            '|---|---|---|',
            '| XR-5200 | AC13 | not checked |',
        ].join('\n')
    )
    expect(parsed.entries).toEqual([
        {
            ticket: 'XR-5200',
            legacy: 'XR-5200-AC01-a',
            caseRef: 'xr-5200-cancel TC-1.1',
            status: 'migrated',
            note: '',
        },
        {
            ticket: 'XR-5200',
            legacy: 'XR-5200-AC04-b',
            caseRef: '—',
            status: 'excluded',
            note: 'lender without address',
        },
    ])
    expect(parsed.outOfScope).toEqual([['XR-5200', 'AC13', 'not checked']])
})
