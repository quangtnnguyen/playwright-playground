import { spawn } from 'child_process'
import {
    mkdtempSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import os from 'os'
import path from 'path'
import { test, expect } from '@fixtures'
import { reserveRunId } from '@config'
import { local } from '@config/environments/local'
import { renderMongoScript } from '@shared/cleanup/mongo-script'
import { readEvents } from '@shared/tracking/resource-tracker'

test('concurrent runs keep tracker records and scripts separate', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-concurrency-'))
    const previousCwd = process.cwd()
    const cli = require.resolve('@playwright/test/cli')
    const playwright = require.resolve('@playwright/test')
    const tracker = path.resolve('shared', 'tracking', 'resource-tracker.ts')
    const config = path.join(root, 'playwright.config.cjs')
    const spec = path.join(root, 'child.spec.cjs')
    const prefixes = ['a', 'b']
    writeFileSync(
        config,
        `const path = require('path'); module.exports = { testDir: ${JSON.stringify(root)}, testMatch: 'child.spec.cjs', workers: 1, reporter: 'dot', outputDir: path.join(${JSON.stringify(root)}, 'output-' + process.env.PWT_PREFIX) };`
    )
    writeFileSync(
        spec,
        `const fs = require('fs'); const path = require('path'); const { test, expect } = require(${JSON.stringify(playwright)}); const { trackResource } = require(${JSON.stringify(tracker)}); test('write resources', async () => { const prefix = process.env.PWT_PREFIX; fs.writeFileSync(path.join(${JSON.stringify(root)}, 'ready-' + prefix), ''); await expect.poll(() => fs.existsSync(path.join(${JSON.stringify(root)}, 'ready-' + (prefix === 'a' ? 'b' : 'a')))).toBe(true); for (let i=0;i<50;i++) { trackResource({product:'transformer',type:'transformer',id:prefix+i.toString(16).padStart(23,'0'),description:'concurrency test'}); await new Promise(setImmediate); } });`
    )
    function runChild(prefix: string): Promise<void> {
        const env: NodeJS.ProcessEnv = { ...process.env }
        for (const key of Object.keys(env)) {
            if (/^(?:AUTH|UAP_|TRANSFORMER_|SIM_|TMIS_|FIS_|TEST_)/.test(key))
                delete env[key]
        }
        env.PWT_PREFIX = prefix
        return new Promise((resolve, reject) => {
            const child = spawn(
                process.execPath,
                [cli, 'test', '--config', config],
                {
                    cwd: root,
                    env,
                    windowsHide: true,
                    signal: AbortSignal.timeout(30_000),
                }
            )
            let output = ''
            child.stdout.on('data', (chunk) => {
                output += chunk
            })

            child.stderr.on('data', (chunk) => {
                output += chunk
            })
            let spawnError: Error | undefined
            child.once('error', (error) => {
                spawnError = error
            })
            child.once('close', (code) => {
                if (spawnError) reject(spawnError)
                else if (code === 0) resolve()
                else
                    reject(
                        new Error(
                            `Child test failed (${code}): ${output.slice(-2000)}`
                        )
                    )
            })
        })
    }
    try {
        const outcomes = await Promise.allSettled(prefixes.map(runChild))
        const failed = outcomes.find((outcome) => outcome.status === 'rejected')
        if (failed?.status === 'rejected') throw failed.reason
        process.chdir(root)
        const ids = readdirSync(path.join(root, '.test-runs'))
        expect(ids).toHaveLength(2)
        const runs = ids.map((id) => ({ id, events: readEvents(id) }))
        for (const run of runs) {
            expect(run.events).toHaveLength(50)
            expect(new Set(run.events.map((event) => event.id)).size).toBe(50)
            expect(run.events.every((event) => event.runId === run.id)).toBe(
                true
            )
        }
        const first = runs.find((run) =>
            run.events.every((event) => event.id.startsWith('a'))
        )
        const second = runs.find((run) =>
            run.events.every((event) => event.id.startsWith('b'))
        )
        expect(first).toBeDefined()
        expect(second).toBeDefined()
        for (const [own, other] of [
            [first!, second!],
            [second!, first!],
        ]) {
            const script = renderMongoScript(
                'transformer',
                'local',
                own.id,
                local.cleanupTargets.transformer!,
                own.events
            )
            for (const event of own.events) expect(script).toContain(event.id)
            for (const event of other.events)
                expect(script).not.toContain(event.id)
        }
    } finally {
        process.chdir(previousCwd)
        for (const prefix of prefixes) {
            const ready = path.join(root, `ready-${prefix}`)
            if (existsSync(ready)) unlinkSync(ready)
            const outputDir = path.join(root, `output-${prefix}`)
            if (existsSync(outputDir)) rmSync(outputDir, { recursive: true })
        }
        const trackers = path.join(root, '.test-runs')
        if (existsSync(trackers)) rmSync(trackers, { recursive: true })
        if (existsSync(spec)) unlinkSync(spec)
        if (existsSync(config)) unlinkSync(config)
        rmdirSync(root)
    }
})

test('run ID reservation skips active and previously used artifacts', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-run-id-'))
    const previousCwd = process.cwd()
    const ids = [
        '20261217-120000-aaaaaa',
        '20261217-120000-bbbbbb',
        '20261217-120000-cccccc',
        '20261217-120000-dddddd',
        '20261217-120000-eeeeee',
        '20261217-120000-ffffff',
    ]
    try {
        process.chdir(root)
        const active = path.join(root, '.test-runs', ids[0])
        const results = path.join(root, 'test-results', ids[1])
        const report = path.join(root, 'playwright-report', ids[2])
        const scripts = path.join(
            root,
            'db-cleanup-scripts',
            'local',
            'transformer'
        )
        const session = path.join(root, '.auth', 'local', ids[4])
        for (const dir of [active, results, report, scripts, session]) {
            mkdirSync(dir, { recursive: true })
        }
        writeFileSync(path.join(active, 'guard'), 'active')
        writeFileSync(path.join(results, 'guard'), 'results')
        writeFileSync(path.join(report, 'guard'), 'report')
        writeFileSync(path.join(session, 'guard'), 'session')
        const script = path.join(scripts, `2026-12-17-${ids[3]}.js`)
        writeFileSync(script, 'cleanup')
        let next = 0
        expect(reserveRunId(() => ids[next++])).toBe(ids[5])
        expect(readFileSync(path.join(active, 'guard'), 'utf8')).toBe('active')
        expect(readFileSync(path.join(results, 'guard'), 'utf8')).toBe(
            'results'
        )
        expect(readFileSync(path.join(report, 'guard'), 'utf8')).toBe('report')
        expect(readFileSync(path.join(session, 'guard'), 'utf8')).toBe(
            'session'
        )
        expect(readFileSync(script, 'utf8')).toBe('cleanup')
        expect(() => reserveRunId(() => '../unsafe')).toThrow(
            'Invalid test run ID'
        )
    } finally {
        process.chdir(previousCwd)
        for (const dir of [
            '.test-runs',
            '.auth',
            'test-results',
            'playwright-report',
            'db-cleanup-scripts',
        ]) {
            const target = path.join(root, dir)
            if (existsSync(target)) rmSync(target, { recursive: true })
        }
        rmdirSync(root)
    }
})
