import { mkdirSync, writeFileSync } from 'fs'
import path from 'path'
import type {
    FullConfig,
    FullResult,
    Reporter,
    Suite,
    TestCase,
    TestResult,
} from '@playwright/test/reporter'
import { settings } from '@config'
import { products } from '@products/registry'
import { redactEvidence } from '@shared/reporting/redact'

type Layer = 'api' | 'ui' | 'cross-product'
type Classification =
    | 'passed'
    | 'failed'
    | 'skipped'
    | 'blocked'
    | 'knownGap'
    | 'notRun'

interface Group {
    product?: string
    layer: Layer
    flow?: string
    products?: string[]
    passed: number
    failed: number
    skipped: number
    blocked: number
    knownGap: number
    notRun: number
    flaky: number
}

interface Options {
    runId?: string
    label?: string
    environment?: string
    outputDir?: string
    bypassSurfaces?: string[]
    unavailableSurfaces?: string[]
    notYetCovered?: string[]
    notice?: string
    listOnly?: boolean
}

const skipCategories = new Set([
    'missing-identity',
    'bypass',
    'not-available',
    'stub-mode',
])

function redact(value: string): string {
    return (redactEvidence(value) as string).replace(/[\r\n]+/g, ' ')
}

export default class SummaryReporter implements Reporter {
    private inventory: TestCase[] = []
    private dependencies = new Map<string, string[]>()
    private results = new Map<string, TestResult[]>()
    private started = new Set<string>()
    private readonly options: Required<Omit<Options, 'notice'>> & {
        notice?: string
    }

    constructor(options: Options = {}) {
        this.options = {
            runId: options.runId ?? settings.runId,
            label: options.label ?? settings.runLabel,
            environment: options.environment ?? settings.environment.id,
            outputDir:
                options.outputDir ??
                path.resolve('test-results', options.runId ?? settings.runId),
            bypassSurfaces: options.bypassSurfaces ?? [],
            unavailableSurfaces: options.unavailableSurfaces ?? [],
            notYetCovered: options.notYetCovered ?? [],
            notice: options.notice,
            listOnly: options.listOnly ?? false,
        }
    }

    onBegin(config: FullConfig, suite: Suite): void {
        this.inventory = suite.allTests()
        this.dependencies = new Map(
            config.projects.map((project) => [
                project.name,
                project.dependencies,
            ])
        )
    }

    onTestBegin(test: TestCase): void {
        this.started.add(test.id)
    }

    onTestEnd(test: TestCase, result: TestResult): void {
        const prior = this.results.get(test.id) ?? []
        prior.push(result)
        this.results.set(test.id, prior)
    }

    async onEnd(result: FullResult): Promise<{ status: 'failed' } | undefined> {
        if (this.options.listOnly) {
            if (this.options.notice) console.log(this.options.notice)
            if (this.options.notYetCovered.length) {
                console.log(
                    `Not yet covered (planned): ${this.options.notYetCovered.join(', ')}`
                )
            }
            return undefined
        }
        const blockers = new Map<string, string>()
        for (const item of this.inventory) {
            const project = item.parent.project()?.name
            if (
                !project ||
                (!project.endsWith('-preflight') &&
                    project !== 'provider-simulator')
            )
                continue
            const attempts = this.results.get(item.id) ?? []
            const final = attempts[attempts.length - 1]
            if (
                final &&
                (final.status === 'failed' || final.status === 'timedOut')
            ) {
                blockers.set(
                    project,
                    redact(
                        final.errors[0]?.message?.match(
                            /blocked by [^\r\n]*/
                        )?.[0] ?? `blocked by ${project}`
                    )
                )
            }
        }

        const groups = new Map<string, Group>()
        const reasons = new Map<
            string,
            {
                category: string
                product: string
                count: number
                examples: string[]
            }
        >()
        const blocked = new Map<
            string,
            { product?: string; flow?: string; reason: string; tests: number }
        >()
        const totals = {
            passed: 0,
            failed: 0,
            skipped: 0,
            blocked: 0,
            knownGap: 0,
            notRun: 0,
        }
        const knownGaps = new Map<
            string,
            { id: string; description: string; tests: string[] }
        >()
        const reproducedNoLonger: string[] = []
        const usedBypass = new Set<string>()

        for (const item of this.inventory) {
            const project = item.parent.project()
            const layer = project?.metadata.layer as Layer | undefined
            if (
                !project ||
                !layer ||
                !['api', 'ui', 'cross-product'].includes(layer)
            ) {
                if (
                    project &&
                    (project.name === 'seed' ||
                        project.metadata.layer === 'platform')
                ) {
                    const attempts = this.results.get(item.id) ?? []
                    if (attempts[attempts.length - 1]?.status === 'skipped') {
                        totals.skipped++
                    }
                }
                continue
            }
            const attempts = this.results.get(item.id) ?? []
            for (const attempt of attempts) {
                for (const annotation of attempt.annotations ?? []) {
                    if (
                        annotation.type === 'surface-bypass' &&
                        annotation.description &&
                        this.options.bypassSurfaces.includes(
                            annotation.description
                        )
                    ) {
                        usedBypass.add(annotation.description)
                    }
                }
            }
            const final = attempts[attempts.length - 1]
            const annotations = [
                ...item.annotations,
                ...(final?.annotations ?? []),
            ]
            const blockAnnotation = annotations.find(
                (annotation) => annotation.type === 'blocked'
            )
            const blocker = this.firstBlocker(project.name, blockers)
            const gapText = annotations.find(
                (annotation) => annotation.type === 'known-gap'
            )?.description
            const gap = gapText
                ? {
                      id: gapText.split(':')[0].trim(),
                      description: redact(
                          gapText.slice(gapText.indexOf(':') + 1).trim()
                      ),
                  }
                : undefined
            let classification: Classification
            let reason = ''
            if (blockAnnotation) {
                classification = 'blocked'
                reason = blockAnnotation.description ?? 'blocked'
            } else if (
                !final ||
                (final.status === 'skipped' &&
                    !this.started.has(item.id) &&
                    item.expectedStatus !== 'skipped' &&
                    !annotations.some((annotation) =>
                        skipCategories.has(annotation.type)
                    ))
            ) {
                classification = blocker ? 'blocked' : 'notRun'
                reason = blocker ?? ''
            } else if (final.status === 'skipped') {
                classification = 'skipped'
            } else if (final.status === 'interrupted') {
                classification = 'notRun'
            } else if (
                item.outcome() === 'unexpected' ||
                ((final.status === 'failed' || final.status === 'timedOut') &&
                    final.status !== item.expectedStatus)
            ) {
                classification = 'failed'
                if (
                    gap &&
                    (final.status === 'passed' ||
                        (final.errors ?? []).some((error) =>
                            error.message?.includes(
                                `known gap ${gap.id} no longer reproduces`
                            )
                        ))
                )
                    reproducedNoLonger.push(
                        `known gap ${gap.id} no longer reproduces: remove knownGap (${redact(item.title)})`
                    )
            } else if (
                gap &&
                item.expectedStatus === 'failed' &&
                final.status === 'failed'
            ) {
                classification = 'knownGap'
                const current = knownGaps.get(gap.id) ?? { ...gap, tests: [] }
                current.tests.push(redact(item.title))
                knownGaps.set(gap.id, current)
            } else {
                classification = 'passed'
            }
            totals[classification]++
            const tags = item.tags ?? []
            const owners =
                layer === 'cross-product'
                    ? products
                          .filter((p) => tags.includes(`@${p.id}`))
                          .map((p) => p.id)
                    : [String(project.metadata.product)]
            const flow = tags.find((tag) => tag.startsWith('@flow:'))?.slice(6)
            const rows: Group[] = owners.map((product) =>
                this.group(groups, `${product}/${layer}`, { product, layer })
            )
            if (flow) {
                rows.push(
                    this.group(groups, `flow/${flow}`, {
                        flow,
                        layer,
                        products: owners,
                    })
                )
            }
            for (const row of rows) {
                row[classification]++
                if (item.outcome() === 'flaky') row.flaky++
                if (classification === 'blocked') {
                    const safeReason = redact(reason)
                    const groupKey = `${row.product ?? row.flow}:${safeReason}`
                    const current = blocked.get(groupKey) ?? {
                        product: row.product,
                        flow: row.flow,
                        reason: safeReason,
                        tests: 0,
                    }
                    current.tests++
                    blocked.set(groupKey, current)
                }
            }
            if (classification === 'skipped') {
                const annotation = annotations.find((entry) =>
                    skipCategories.has(entry.type)
                )
                const category = annotation?.type ?? 'other'
                for (const product of owners) {
                    const key = `${product}:${category}`
                    const current = reasons.get(key) ?? {
                        category,
                        product,
                        count: 0,
                        examples: [],
                    }
                    current.count++
                    const example = redact(
                        annotation?.description ?? item.title
                    )
                    if (
                        current.examples.length < 3 &&
                        !current.examples.includes(example)
                    )
                        current.examples.push(example)
                    reasons.set(key, current)
                }
            }
        }

        const status =
            result.status === 'interrupted' || result.status === 'timedout'
                ? result.status
                : result.status === 'failed' ||
                    totals.failed ||
                    totals.blocked ||
                    totals.notRun
                  ? 'failed'
                  : totals.skipped
                    ? 'passed-with-skips'
                    : totals.knownGap
                      ? 'passed-with-known-gaps'
                      : 'passed'
        const summary = {
            runId: this.options.runId,
            label: redact(this.options.label),
            environment: this.options.environment,
            startedAt: result.startTime.toISOString(),
            durationMs: result.duration,
            status,
            groups: [...groups.values()],
            skipReasons: [...reasons.values()],
            blocked: [...blocked.values()],
            knownGaps: [...knownGaps.values()],
            knownGapsNoLongerReproducing: reproducedNoLonger,
            bypassSurfaces: this.options.bypassSurfaces.filter((surface) =>
                usedBypass.has(surface)
            ),
            unavailableSurfaces: this.options.unavailableSurfaces,
            notYetCovered: this.options.notYetCovered,
        }
        mkdirSync(this.options.outputDir, { recursive: true })
        writeFileSync(
            path.join(this.options.outputDir, 'summary.json'),
            JSON.stringify(summary, null, 2) + '\n'
        )
        console.log(
            `\nRun ${summary.runId} - env ${summary.environment} - ${status.toUpperCase()}`
        )
        if (this.options.notice) console.log(this.options.notice)
        console.log(
            'product / layer | pass | fail | skip | blocked | known gap | not run'
        )
        for (const row of summary.groups) {
            console.log(
                `${row.product ?? `flow ${row.flow}`} / ${row.layer} | ${row.passed} | ${row.failed} | ${row.skipped} | ${row.blocked} | ${row.knownGap} | ${row.notRun}`
            )
        }
        for (const gap of summary.knownGaps)
            console.log(
                `Known gap ${gap.id} (${gap.tests.length}): ${gap.description}`
            )
        for (const message of reproducedNoLonger) console.log(message)
        const partial = [
            ...(totals.skipped ? [`${totals.skipped} skipped`] : []),
            ...(totals.knownGap ? [`${totals.knownGap} known gap(s)`] : []),
        ]
        if (partial.length)
            console.log(`not a full pass: ${partial.join(', ')}`)
        if (summary.bypassSurfaces.length)
            console.log(`Bypass surfaces: ${summary.bypassSurfaces.join(', ')}`)
        if (summary.unavailableSurfaces.length)
            console.log(
                `Not available in ${summary.environment}: ${summary.unavailableSurfaces.join(', ')}`
            )
        if (summary.notYetCovered.length)
            console.log(
                `Not yet covered (planned): ${summary.notYetCovered.join(', ')}`
            )
        return result.status === 'passed' &&
            (totals.blocked > 0 || totals.notRun > 0)
            ? { status: 'failed' }
            : undefined
    }

    private group(
        groups: Map<string, Group>,
        key: string,
        data: Pick<Group, 'product' | 'flow' | 'products' | 'layer'>
    ): Group {
        let group = groups.get(key)
        if (!group) {
            group = {
                ...data,
                passed: 0,
                failed: 0,
                skipped: 0,
                blocked: 0,
                knownGap: 0,
                notRun: 0,
                flaky: 0,
            }
            groups.set(key, group)
        }
        return group
    }

    private firstBlocker(
        project: string,
        blockers: Map<string, string>
    ): string | undefined {
        const visited = new Set<string>()
        const queue = [...(this.dependencies.get(project) ?? [])]
        while (queue.length) {
            const dependency = queue.shift()!
            if (visited.has(dependency)) continue
            visited.add(dependency)
            const reason = blockers.get(dependency)
            if (reason) return reason
            queue.push(...(this.dependencies.get(dependency) ?? []))
        }
        return undefined
    }
}
