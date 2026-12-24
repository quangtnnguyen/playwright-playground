import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmdirSync,
    unlinkSync,
} from 'fs'
import os from 'os'
import path from 'path'
import { test, expect } from '@fixtures'
import type {
    FullConfig,
    FullResult,
    Suite,
    TestCase,
    TestResult,
} from '@playwright/test/reporter'
import SummaryReporter from '@shared/reporting/summary-reporter'

let originalLog: typeof console.log
test.beforeEach(() => {
    originalLog = console.log
    console.log = () => {}
})
test.afterEach(() => {
    console.log = originalLog
})

type Project = {
    name: string
    dependencies: string[]
    metadata: Record<string, string>
}

function item(
    id: string,
    project: Project,
    options: {
        outcome?: 'expected' | 'unexpected' | 'flaky' | 'skipped'
        expectedStatus?: 'passed' | 'skipped' | 'failed'
        annotations?: { type: string; description?: string }[]
        tags?: string[]
    } = {}
): TestCase {
    return {
        id,
        title: id,
        parent: { project: () => project },
        annotations: options.annotations ?? [],
        tags: options.tags ?? [],
        expectedStatus: options.expectedStatus ?? 'passed',
        outcome: () => options.outcome ?? 'expected',
    } as unknown as TestCase
}

function attempt(
    status: string,
    annotations: object[] = [],
    message?: string
): TestResult {
    return {
        status,
        annotations,
        errors: message ? [{ message }] : [],
    } as unknown as TestResult
}

function start(
    reporter: SummaryReporter,
    projects: Project[],
    tests: TestCase[]
): void {
    reporter.onBegin(
        { projects } as unknown as FullConfig,
        { allTests: () => tests } as unknown as Suite
    )
}

function result(status: FullResult['status']): FullResult {
    return {
        status,
        startTime: new Date('2026-12-17T12:00:00Z'),
        duration: 123,
    }
}

function readSummary(dir: string): any {
    return JSON.parse(readFileSync(path.join(dir, 'summary.json'), 'utf8'))
}

function clean(dir: string): void {
    unlinkSync(path.join(dir, 'summary.json'))
    rmdirSync(dir)
}

test('summary labels redact tokens and credential assignments', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    const old = process.env.PWT_REPORT_SECRET
    const oldShort = process.env.PWT_SHORT_SECRET
    const oldMultiline = process.env.PWT_MULTILINE_SECRET
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.signature'
    try {
        process.env.PWT_REPORT_SECRET = 'configured-fake-secret'
        process.env.PWT_SHORT_SECRET = 'q7'
        process.env.PWT_MULTILINE_SECRET = 'fake-line-one\nfake-line-two'
        const reporter = new SummaryReporter({
            outputDir: dir,
            label: `run ${jwt} client_secret=other-fake-value password="fake value with spaces" configured-fake-secret q7 fake-line-one\nfake-line-two`,
        })
        start(reporter, [], [])
        await reporter.onEnd(result('passed'))
        const raw = readFileSync(path.join(dir, 'summary.json'), 'utf8')
        expect(raw).not.toContain(jwt)
        expect(raw).not.toContain('other-fake-value')
        expect(raw).not.toContain('fake value with spaces')
        expect(raw).not.toContain('configured-fake-secret')
        expect(raw).not.toContain('q7')
        expect(raw).not.toContain('fake-line-one')
        expect(raw).not.toContain('fake-line-two')
        expect(readSummary(dir).label).toContain('run ')
    } finally {
        if (old === undefined) delete process.env.PWT_REPORT_SECRET
        else process.env.PWT_REPORT_SECRET = old
        if (oldShort === undefined) delete process.env.PWT_SHORT_SECRET
        else process.env.PWT_SHORT_SECRET = oldShort
        if (oldMultiline === undefined) delete process.env.PWT_MULTILINE_SECRET
        else process.env.PWT_MULTILINE_SECRET = oldMultiline
        clean(dir)
    }
})

test('bypass notices include only surfaces used by selected product tests', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    const bypass = 'contracts-routing.api'
    try {
        const transformer: Project = {
            name: 'transformer-api',
            dependencies: [],
            metadata: { product: 'transformer', layer: 'api' },
        }
        const platform: Project = {
            name: 'platform',
            dependencies: [],
            metadata: { layer: 'platform' },
        }
        const reporter = new SummaryReporter({
            outputDir: dir,
            bypassSurfaces: [bypass],
        })
        const transformerTest = item('transformer', transformer)
        const platformTest = item('platform-test', platform)
        start(
            reporter,
            [transformer, platform],
            [transformerTest, platformTest]
        )
        reporter.onTestEnd(transformerTest, attempt('passed'))
        reporter.onTestEnd(
            platformTest,
            attempt('passed', [{ type: 'surface-bypass', description: bypass }])
        )
        await reporter.onEnd(result('passed'))
        expect(readSummary(dir).bypassSurfaces).toEqual([])

        const contracts: Project = {
            name: 'contracts-routing-api',
            dependencies: [],
            metadata: { product: 'contracts-routing', layer: 'api' },
        }
        const used = item('contracts', contracts)
        const second = new SummaryReporter({
            outputDir: dir,
            bypassSurfaces: [bypass],
        })
        start(second, [contracts], [used])
        second.onTestEnd(
            used,
            attempt('passed', [{ type: 'surface-bypass', description: bypass }])
        )
        await second.onEnd(result('passed'))
        expect(readSummary(dir).bypassSurfaces).toEqual([bypass])
    } finally {
        clean(dir)
    }
})

test('undispatched tests distinguish blockers from not-run tests', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const preflight: Project = {
            name: 'transformer-preflight',
            dependencies: [],
            metadata: { layer: 'setup' },
        }
        const setup: Project = {
            name: 'intermediate',
            dependencies: [preflight.name],
            metadata: { layer: 'setup' },
        }
        const blockedProject: Project = {
            name: 'transformer-api',
            dependencies: [setup.name],
            metadata: { product: 'transformer', layer: 'api' },
        }
        const stoppedProject: Project = {
            name: 'contracts-routing-api',
            dependencies: [],
            metadata: { product: 'contracts-routing', layer: 'api' },
        }
        const setupTest = item('preflight', preflight)
        const blockedTest = item('blocked', blockedProject)
        const notRun = item('not-run', stoppedProject)
        const reporter = new SummaryReporter({ outputDir: dir })
        start(
            reporter,
            [preflight, setup, blockedProject, stoppedProject],
            [setupTest, blockedTest, notRun]
        )
        reporter.onTestEnd(
            setupTest,
            attempt(
                'failed',
                [],
                'blocked by preflight: transformer.api unreachable'
            )
        )
        reporter.onTestEnd(notRun, attempt('skipped'))
        expect(await reporter.onEnd(result('passed'))).toEqual({
            status: 'failed',
        })
        const summary = readSummary(dir)
        expect(summary.status).toBe('failed')
        expect(
            summary.groups.find((row: any) => row.product === 'transformer')
                .blocked
        ).toBe(1)
        expect(
            summary.groups.find(
                (row: any) => row.product === 'contracts-routing'
            ).notRun
        ).toBe(1)
        expect(summary.blocked[0].reason).toContain('blocked by preflight')
    } finally {
        clean(dir)
    }
})

test('summary counts skip categories and flaky final outcomes', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const project: Project = {
            name: 'transformer-api',
            dependencies: [],
            metadata: { product: 'transformer', layer: 'api' },
        }
        const unavailable = item('unavailable', project)
        const staticSkip = item('static', project, {
            expectedStatus: 'skipped',
            outcome: 'skipped',
        })
        const categorized = ['missing-identity', 'bypass', 'stub-mode'].map(
            (category) => item(category, project)
        )
        const flaky = item('flaky', project, { outcome: 'flaky' })
        const reporter = new SummaryReporter({ outputDir: dir })
        start(
            reporter,
            [project],
            [unavailable, staticSkip, ...categorized, flaky]
        )
        reporter.onTestBegin(unavailable)
        reporter.onTestEnd(
            unavailable,
            attempt('skipped', [
                { type: 'not-available', description: 'not applicable' },
            ])
        )
        reporter.onTestEnd(staticSkip, attempt('skipped'))
        for (const skipped of categorized) {
            reporter.onTestBegin(skipped)
            reporter.onTestEnd(
                skipped,
                attempt('skipped', [
                    { type: skipped.id, description: skipped.id },
                ])
            )
        }
        reporter.onTestBegin(flaky)
        reporter.onTestEnd(flaky, attempt('failed'))
        reporter.onTestEnd(flaky, attempt('passed'))
        expect(await reporter.onEnd(result('passed'))).toBeUndefined()
        const summary = readSummary(dir)
        expect(summary.status).toBe('passed-with-skips')
        expect(summary.groups[0]).toMatchObject({
            passed: 1,
            skipped: 5,
            flaky: 1,
        })
        expect(
            summary.skipReasons.map((entry: any) => entry.category).sort()
        ).toEqual([
            'bypass',
            'missing-identity',
            'not-available',
            'other',
            'stub-mode',
        ])
    } finally {
        clean(dir)
    }
})

test('known gaps are counted apart from passes and a fixed gap fails', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    const lines: string[] = []
    console.log = (...args: unknown[]) => lines.push(args.join(' '))
    try {
        const project: Project = {
            name: 'cross-product',
            dependencies: [],
            metadata: { layer: 'cross-product' },
        }
        const tags = ['@contracts-routing', '@flow:cr-cancellation']
        const annotations = [
            {
                type: 'known-gap',
                description: 'uap-error-reserved: UAP_ERROR is reserved',
            },
        ]
        const gap = item('TC-5.1', project, {
            expectedStatus: 'failed',
            tags,
            annotations,
        })
        const fixed = item('TC-5.2', project, {
            outcome: 'unexpected',
            tags,
            annotations,
        })
        const otherwiseBroken = item('TC-5.3', project, {
            outcome: 'unexpected',
            tags,
            annotations,
        })
        const skipped = item('TC-1.1', project, { tags })
        const passed = item('TC-1.2', project, { tags })
        const reporter = new SummaryReporter({ outputDir: dir })
        start(
            reporter,
            [project],
            [gap, fixed, otherwiseBroken, skipped, passed]
        )
        for (const [test, status, extra, message] of [
            [gap, 'failed', [], 'reasonCode'],
            [
                fixed,
                'failed',
                [],
                'known gap uap-error-reserved no longer reproduces: remove knownGap',
            ],
            [
                otherwiseBroken,
                'failed',
                [],
                'the case fails for a reason other than known gap uap-error-reserved',
            ],
            [
                skipped,
                'skipped',
                [{ type: 'bypass', description: 'bypass' }],
                undefined,
            ],
            [passed, 'passed', [], undefined],
        ] as const) {
            reporter.onTestBegin(test)
            reporter.onTestEnd(test, attempt(status, [...extra], message))
        }
        await reporter.onEnd(result('failed'))
        const summary = readSummary(dir)
        const flow = summary.groups.find(
            (group: any) => group.flow === 'cr-cancellation'
        )
        expect(flow).toMatchObject({
            passed: 1,
            failed: 2,
            skipped: 1,
            knownGap: 1,
        })
        expect(summary.knownGaps).toEqual([
            {
                id: 'uap-error-reserved',
                description: 'UAP_ERROR is reserved',
                tests: ['TC-5.1'],
            },
        ])
        expect(lines).toContain(
            'known gap uap-error-reserved no longer reproduces: remove knownGap (TC-5.2)'
        )
        expect(summary.knownGapsNoLongerReproducing).toHaveLength(1)
        expect(lines).toContain('not a full pass: 1 skipped, 1 known gap(s)')
        expect(lines).toContain(
            'product / layer | pass | fail | skip | blocked | known gap | not run'
        )

        const onlyGap = new SummaryReporter({ outputDir: dir })
        start(onlyGap, [project], [gap])
        onlyGap.onTestBegin(gap)
        onlyGap.onTestEnd(gap, attempt('failed'))
        lines.length = 0
        expect(await onlyGap.onEnd(result('passed'))).toBeUndefined()
        expect(readSummary(dir).status).toBe('passed-with-known-gaps')
        expect(lines).toContain('not a full pass: 1 known gap(s)')
    } finally {
        clean(dir)
    }
})

test('non-passed statuses are retained and never promoted', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const project: Project = {
            name: 'transformer-api',
            dependencies: [],
            metadata: { product: 'transformer', layer: 'api' },
        }
        const reporter = new SummaryReporter({ outputDir: dir })
        start(reporter, [project], [item('not-run', project)])
        for (const status of ['timedout', 'interrupted', 'failed'] as const) {
            expect(await reporter.onEnd(result(status))).toBeUndefined()
            expect(readSummary(dir).status).toBe(status)
        }
    } finally {
        clean(dir)
    }
})

test('annotated flow blockers count for each product and the flow', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const project: Project = {
            name: 'cross-product',
            dependencies: [],
            metadata: { layer: 'cross-product' },
        }
        const flowTest = item('flow-test', project)
        flowTest.tags.push(
            '@contracts-routing',
            '@uap-standard-proxy',
            '@flow:cr-cancellation'
        )
        const reporter = new SummaryReporter({ outputDir: dir })
        start(reporter, [project], [flowTest])
        reporter.onTestBegin(flowTest)
        reporter.onTestEnd(
            flowTest,
            attempt('skipped', [
                { type: 'blocked', description: 'blocked by prerequisite P4' },
            ])
        )
        expect(await reporter.onEnd(result('passed'))).toEqual({
            status: 'failed',
        })

        const summary = readSummary(dir)
        expect(summary.groups).toHaveLength(3)
        expect(summary.groups.every((group: any) => group.blocked === 1)).toBe(
            true
        )
        expect(summary.blocked).toHaveLength(3)
    } finally {
        clean(dir)
    }
})

test('listing does not treat undispatched tests as failures', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const project: Project = {
            name: 'transformer-api',
            dependencies: [],
            metadata: { product: 'transformer', layer: 'api' },
        }
        const reporter = new SummaryReporter({ outputDir: dir, listOnly: true })
        start(reporter, [project], [item('listed', project)])
        expect(await reporter.onEnd(result('passed'))).toBeUndefined()
        expect(existsSync(path.join(dir, 'summary.json'))).toBe(false)
    } finally {
        rmdirSync(dir)
    }
})

test('seed skips affect overall status without becoming product rows', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pwt-summary-'))
    try {
        const project: Project = {
            name: 'seed',
            dependencies: [],
            metadata: { layer: 'setup' },
        }
        const skipped = item('manual-action', project, { outcome: 'skipped' })
        const reporter = new SummaryReporter({ outputDir: dir })
        start(reporter, [project], [skipped])
        reporter.onTestBegin(skipped)
        reporter.onTestEnd(skipped, attempt('skipped'))
        expect(await reporter.onEnd(result('passed'))).toBeUndefined()
        expect(readSummary(dir)).toMatchObject({
            status: 'passed-with-skips',
            groups: [],
        })
    } finally {
        clean(dir)
    }
})
