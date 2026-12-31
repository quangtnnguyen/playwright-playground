import { existsSync, readdirSync, readFileSync } from 'fs'
import path from 'path'
import { test, expect } from '@fixtures'
import type { CancellationCase } from '@tests/cross-product/cr-cancellation/case-table'

const directory = path.resolve('tests', 'cross-product', 'cr-cancellation')

/** Number of acceptance criteria per ticket; for XR-5490, XR-5512 and XR-5540, of suite sections. */
const CRITERIA: Record<string, number> = {
    'XR-5197': 13,
    'XR-5198': 14,
    'XR-5199': 11,
    'XR-5200': 13,
    'XR-5201': 14,
    'XR-5439': 8,
    'XR-5465': 12,
    'XR-5490': 3,
    'XR-5512': 6,
    'XR-5540': 7,
    'XR-5550': 5,
}
const WITH_CASES = [
    'covered',
    'partly covered',
    'known gap',
    'skipped (bypass)',
    'undecided',
]
const WITHOUT_CASES = ['not covered', 'undecided']

interface Entry {
    ticket: string
    ac: string
    cases: string[]
    coverage: string
    note: string
}
interface SuiteCase {
    ac?: string
    knownGap?: string
    auth?: string
}
type Suites = Map<string, Map<string, SuiteCase>>

/** `TC-1.1 to TC-1.3, other-suite TC-2.1` as `<suite> <id>`, ranges expanded. */
function caseRefs(text: string, ownSuite: string): string[] {
    if (!text) return []
    return text.split(',').flatMap((part) => {
        const match =
            /^(?:([a-z0-9-]+) )?TC-(\d+)\.(\d+)(?: to TC-(\d+)\.(\d+))?$/.exec(
                part.trim()
            )
        if (!match) throw new Error(`Invalid case reference: ${part.trim()}`)
        const [, suite = ownSuite, section, first, lastSection, last] = match
        const from = Number(first)
        const to = Number(last ?? first)
        if ((lastSection ?? section) !== section || to < from)
            throw new Error(`Invalid case range: ${part.trim()}`)
        return Array.from(
            { length: to - from + 1 },
            (_, index) => `${suite} TC-${section}.${from + index}`
        )
    })
}

function parseCoverage(
    text: string,
    suiteOf: (ticket: string) => string
): Entry[] {
    const entries: Entry[] = []
    let ticket = ''
    for (const line of text.split(/\r?\n/)) {
        const heading = line.match(/^##\s+(XR-\d+)\s*$/)
        if (heading) ticket = heading[1]
        if (!ticket || !/^\|\s*AC\d/.test(line)) continue
        const [ac, , cases, coverage, note] = line
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((cell) => cell.trim())
        entries.push({
            ticket,
            ac,
            cases: caseRefs(cases, suiteOf(ticket)),
            coverage,
            note,
        })
    }
    return entries
}

function coverageProblems(
    entries: readonly Entry[],
    suites: Suites,
    criteria: Record<string, number>
): string[] {
    const problems: string[] = []
    for (const [ticket, count] of Object.entries(criteria)) {
        const listed = new Set(
            entries
                .filter((entry) => entry.ticket === ticket)
                .map((entry) => entry.ac)
        )
        const expected = Array.from(
            { length: count },
            (_, index) => `AC${String(index + 1).padStart(2, '0')}`
        )
        for (const ac of expected)
            if (!listed.has(ac)) problems.push(`${ticket} ${ac}: not listed`)
        for (const ac of listed)
            if (!expected.includes(ac))
                problems.push(`${ticket} ${ac}: the ticket has no such AC`)
    }
    for (const entry of entries) {
        const at = `${entry.ticket} ${entry.ac}`
        const allowed = entry.cases.length ? WITH_CASES : WITHOUT_CASES
        if (!allowed.includes(entry.coverage))
            problems.push(
                `${at}: "${entry.coverage}" is not valid ${entry.cases.length ? 'with' : 'without'} cases`
            )
        if (entry.coverage !== 'covered' && !entry.note)
            problems.push(`${at}: "${entry.coverage}" needs a note`)
        for (const ref of entry.cases) {
            const [suite, id] = ref.split(' ')
            const item = suites.get(suite)?.get(id)
            if (!item) {
                problems.push(`${at}: ${ref} does not exist`)
                continue
            }
            // A known-gap case proves nothing else, so it may only stand under its own gap.
            const gap =
                entry.coverage === 'known gap'
                    ? entry.note.split(/[\s:;,]/)[0]
                    : undefined
            if (item.knownGap !== gap)
                problems.push(
                    `${at}: ${ref} has known gap ${item.knownGap ?? 'none'}, listed as "${entry.coverage}" with note "${entry.note}"`
                )
            if (item.auth && entry.coverage !== 'skipped (bypass)')
                problems.push(`${at}: ${ref} is skipped on bypass`)
        }
    }
    for (const [suite, cases] of suites) {
        const ticket = suite.match(/^xr-\d+/)?.[0].toUpperCase()
        if (!ticket) continue
        for (const [id, item] of cases) {
            const listed = entries.some(
                (entry) =>
                    entry.ticket === ticket &&
                    (!item.ac || entry.ac === item.ac) &&
                    entry.cases.includes(`${suite} ${id}`)
            )
            if (!listed)
                problems.push(
                    `${suite} ${id}: not listed under ${ticket} ${item.ac ?? ''}`.trim()
                )
        }
    }
    return problems
}

/** Every case of every plan; case-table rows add their AC, known gap, and auth marker. */
function readSuites(): Suites {
    const suites: Suites = new Map()
    for (const file of readdirSync(directory)) {
        if (!file.endsWith('.plan.md')) continue
        const suite = file.replace(/\.plan\.md$/, '')
        const plan = readFileSync(path.join(directory, file), 'utf8')
        const cases = new Map<string, SuiteCase>(
            [...plan.matchAll(/^#{2,6}\s+(TC-\d+\.\d+)\b/gm)].map((match) => [
                match[1],
                {},
            ])
        )
        const table = path.join(directory, `${suite}.cases.ts`)
        if (existsSync(table)) {
            const { rows } = require(table) as {
                rows: readonly CancellationCase[]
            }
            for (const { id, ac, knownGap, auth } of rows)
                cases.set(id, { ac, knownGap, auth })
        }
        suites.set(suite, cases)
    }
    return suites
}

test('every acceptance criterion and every ticket case is in the coverage map', () => {
    const suites = readSuites()
    const suiteOf = (ticket: string) =>
        [...suites.keys()].find((suite) =>
            suite.startsWith(`${ticket.toLowerCase()}-`)
        ) ?? ticket
    const entries = parseCoverage(
        readFileSync(path.join(directory, 'ac-coverage.md'), 'utf8'),
        suiteOf
    )
    expect(coverageProblems(entries, suites, CRITERIA)).toEqual([])
    const tickets = [...suites.keys()].flatMap(
        (suite) => suite.match(/^xr-\d+/)?.[0].toUpperCase() ?? []
    )
    expect(Object.keys(CRITERIA).sort()).toEqual(tickets.sort())
})

test('the coverage check reports a missing AC, a missing case, and a wrong status', () => {
    const suites: Suites = new Map([
        [
            'xr-1-sample',
            new Map<string, SuiteCase>([
                ['TC-1.1', { ac: 'AC01' }],
                ['TC-1.2', { ac: 'AC01', knownGap: 'sample-gap' }],
                ['TC-2.1', { ac: 'AC02' }],
            ]),
        ],
    ])
    const check = (rows: string[]) =>
        coverageProblems(
            parseCoverage(['## XR-1', ...rows].join('\n'), () => 'xr-1-sample'),
            suites,
            { 'XR-1': 2 }
        )
    const good = [
        '| AC01 | a | TC-1.1 | covered | |',
        '| AC01 | b | TC-1.2 | known gap | sample-gap |',
        '| AC02 | c | TC-2.1 | covered | |',
    ]
    expect(check(good)).toEqual([])
    expect(check(good.slice(0, 2))).toEqual([
        'XR-1 AC02: not listed',
        'xr-1-sample TC-2.1: not listed under XR-1 AC02',
    ])
    expect(
        check(['| AC01 | a | TC-1.1 to TC-1.2 | covered | |', good[2]])
    ).toEqual([
        'XR-1 AC01: xr-1-sample TC-1.2 has known gap sample-gap, listed as "covered" with note ""',
    ])
    expect(check([...good, '| AC02 | d | TC-9.9 | covered | |'])).toEqual([
        'XR-1 AC02: xr-1-sample TC-9.9 does not exist',
    ])
    expect(check([...good, '| AC02 | d | | covered | |'])).toEqual([
        'XR-1 AC02: "covered" is not valid without cases',
    ])
    expect(check([...good, '| AC02 | d | | not covered | |'])).toEqual([
        'XR-1 AC02: "not covered" needs a note',
    ])
})
