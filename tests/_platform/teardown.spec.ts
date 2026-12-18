import {
    mkdtempSync,
    existsSync,
    readFileSync,
    rmdirSync,
    unlinkSync,
} from 'fs'
import os from 'os'
import path from 'path'
import { test, expect } from '@fixtures'
import type { FullConfig } from '@playwright/test'
import { settings } from '@config'
import { trackResource } from '@shared/tracking/resource-tracker'
import globalTeardown from '../../global-teardown'

test('teardown writes a per-run script before removing the tracker', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-teardown-'))
    const previousCwd = process.cwd()
    const previousRun = settings.runId
    const runId = '20261217-120000-abcdef'
    const scripts = path.join(
        root,
        'db-cleanup-scripts',
        'local',
        'transformer'
    )
    let file = ''
    try {
        process.chdir(root)
        settings.runId = runId
        trackResource({
            product: 'transformer',
            type: 'transformer',
            id: '1'.padStart(24, '0'),
            description: 'test transformer',
        })

        const originalLog = console.log
        try {
            console.log = () => {}
            await globalTeardown()
        } finally {
            console.log = originalLog
        }
        file = path.join(
            scripts,
            `${new Date().toISOString().slice(0, 10)}-${runId}.js`
        )
        expect(readFileSync(file, 'utf8')).toContain('xtrans-')
        expect(existsSync(path.join(root, '.test-runs', runId))).toBe(false)
    } finally {
        process.chdir(previousCwd)
        settings.runId = previousRun
        if (file && existsSync(file)) unlinkSync(file)
        const runDir = path.join(root, '.test-runs', runId)
        const tracker = path.join(runDir, 'resources.ndjson')
        if (existsSync(tracker)) unlinkSync(tracker)
        for (const dir of [
            scripts,
            path.dirname(scripts),
            path.dirname(path.dirname(scripts)),
            runDir,
            path.join(root, '.test-runs'),
            root,
        ]) {
            if (existsSync(dir)) rmdirSync(dir)
        }
    }
})

test('seed apply retains its prerequisites instead of generating cleanup scripts', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-seed-teardown-'))
    const previousCwd = process.cwd()
    const previousRun = settings.runId
    const previousMode = settings.seedMode
    const originalLog = console.log
    const runId = '20261217-120000-fedcba'
    try {
        process.chdir(root)
        settings.runId = runId
        settings.seedMode = 'apply'
        trackResource({
            product: 'uap-standard-proxy',
            type: 'integrator',
            id: '1'.padStart(24, '0'),
            description: 'seed prerequisite',
            label: 'seed-prerequisites',
        })
        console.log = () => {}
        await globalTeardown({
            filteredProjects: [{ name: 'seed' }],
        } as unknown as FullConfig)
        expect(existsSync(path.join(root, 'db-cleanup-scripts'))).toBe(false)
        expect(existsSync(path.join(root, '.test-runs', runId))).toBe(false)
    } finally {
        console.log = originalLog
        settings.runId = previousRun
        settings.seedMode = previousMode
        process.chdir(previousCwd)
        const runDir = path.join(root, '.test-runs', runId)
        const tracker = path.join(runDir, 'resources.ndjson')
        if (existsSync(tracker)) unlinkSync(tracker)
        const scriptDir = path.join(
            root,
            'db-cleanup-scripts',
            'local',
            'uap-standard-proxy'
        )
        const script = path.join(
            scriptDir,
            `${new Date().toISOString().slice(0, 10)}-${runId}.js`
        )
        if (existsSync(script)) unlinkSync(script)
        for (const dir of [
            scriptDir,
            path.dirname(scriptDir),
            path.dirname(path.dirname(scriptDir)),
            runDir,
            path.join(root, '.test-runs'),
            root,
        ]) {
            if (existsSync(dir)) rmdirSync(dir)
        }
    }
})
