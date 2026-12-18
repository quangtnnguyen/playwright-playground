import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { spawnSync } from 'child_process'
import { test, expect } from '@fixtures'

test('simulator commands load local settings before invoking Compose', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-compose-test-'))
    const envFile = path.join(root, '.env')
    writeFileSync(envFile, 'SIM_KEYSTORE_PASSWORD=fake-password\n')
    const script = path.resolve('scripts', 'sim-compose.mjs')
    const stub = `
        import child from 'node:child_process'
        import path from 'node:path'
        import { syncBuiltinESMExports } from 'node:module'
        import { pathToFileURL } from 'node:url'
        child.spawnSync = (command, args, options) => {
            if (command !== 'docker' || options.env.SIM_KEYSTORE_PASSWORD !== 'fake-password') throw Error('missing Compose environment')
            const expected = ['compose', '-f', path.join('simulator', 'compose.yaml'), process.env.TEST_ACTION]
            if (process.env.TEST_ACTION === 'up') expected.push('-d', '--wait')
            if (JSON.stringify(args) !== JSON.stringify(expected)) throw Error('unexpected Compose arguments')
            return { status: 0 }
        }
        syncBuiltinESMExports()
        process.argv = [process.execPath, process.env.TEST_SCRIPT, process.env.TEST_ACTION]
        await import(pathToFileURL(process.env.TEST_SCRIPT).href)
    `
    const env: NodeJS.ProcessEnv = { ...process.env, TEST_SCRIPT: script }
    delete env.SIM_KEYSTORE_PASSWORD
    try {
        for (const action of ['up', 'down']) {
            const result = spawnSync(
                process.execPath,
                ['--input-type=module', '-e', stub],
                {
                    cwd: root,
                    env: { ...env, TEST_ACTION: action },
                    encoding: 'utf8',
                }
            )
            expect(result.status, result.stderr).toBe(0)
            expect(result.stdout + result.stderr).not.toContain('fake-password')
        }
    } finally {
        unlinkSync(envFile)
        rmdirSync(root)
    }
})
