import { readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'

const root = resolve('playwright-report')
let reports
try {
    reports = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(root, entry.name))
        .filter((dir) => {
            try {
                return statSync(join(dir, 'index.html')).isFile()
            } catch {
                return false
            }
        })
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
} catch (error) {
    if (error.code !== 'ENOENT') throw error
    reports = []
}

if (reports.length === 0) {
    console.error('No Playwright report found.')
    process.exitCode = 1
} else {
    const require = createRequire(import.meta.url)
    const result = spawnSync(
        process.execPath,
        [require.resolve('@playwright/test/cli'), 'show-report', reports[0]],
        { stdio: 'inherit' }
    )
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
}
