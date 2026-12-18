import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { spawnSync } from 'child_process'
import { test, expect } from '@fixtures'

const stub = `
    import child from 'node:child_process'
    import path from 'node:path'
    import { syncBuiltinESMExports } from 'node:module'
    import { pathToFileURL } from 'node:url'
    child.spawnSync = (command, args, options) => {
        if (command !== 'docker' || options.env.SIM_KEYSTORE_PASSWORD !== 'fake-password') throw Error('missing Compose environment')
        const compose = ['compose', '-f', path.join('simulator', 'compose.yaml')]
        if (JSON.stringify(args) === JSON.stringify([...compose, 'port', 'gateway', '8444']))
            return { status: process.env.TEST_PUBLISHED ? 0 : 1, stdout: process.env.TEST_PUBLISHED ?? '' }
        const expected = [...compose, process.env.TEST_ACTION]
        if (process.env.TEST_ACTION === 'up') expected.push('-d', '--wait')
        if (JSON.stringify(args) !== JSON.stringify(expected)) throw Error('unexpected Compose arguments')
        console.log('compose ' + process.env.TEST_ACTION)
        return { status: 0 }
    }
    syncBuiltinESMExports()
    process.argv = [process.execPath, process.env.TEST_SCRIPT, process.env.TEST_ACTION]
    await import(pathToFileURL(process.env.TEST_SCRIPT).href)
`

function listen(): Promise<net.Server> {
    return new Promise((resolve) => {
        const server = net.createServer()
        server.listen({ host: '127.0.0.1', port: 0 }, () => resolve(server))
    })
}

test('simulator commands load local settings and refuse a taken fault port', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-compose-test-'))
    const envFile = path.join(root, '.env')
    writeFileSync(envFile, 'SIM_KEYSTORE_PASSWORD=fake-password\n')
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        TEST_SCRIPT: path.resolve('scripts', 'sim-compose.mjs'),
        SIM_HTTPS_BIND: '127.0.0.1',
    }
    delete env.SIM_KEYSTORE_PASSWORD
    delete env.TEST_PUBLISHED
    const run = (extra: NodeJS.ProcessEnv) =>
        spawnSync(process.execPath, ['--input-type=module', '-e', stub], {
            cwd: root,
            env: { ...env, ...extra },
            encoding: 'utf8',
        })
    const taken = await listen()
    const free = await listen()
    const freePort = String((free.address() as net.AddressInfo).port)
    await new Promise((resolve) => free.close(resolve))
    const takenPort = String((taken.address() as net.AddressInfo).port)
    try {
        for (const action of ['up', 'down']) {
            const result = run({
                TEST_ACTION: action,
                SIM_FAULT_PORT: freePort,
            })
            expect(result.status, result.stderr).toBe(0)
            expect(result.stdout).toContain(`compose ${action}`)
            expect(result.stdout + result.stderr).not.toContain('fake-password')
        }
        const conflict = run({ TEST_ACTION: 'up', SIM_FAULT_PORT: takenPort })
        expect(conflict.status).toBe(1)
        expect(conflict.stderr).toContain(
            `Port ${takenPort} (SIM_FAULT_PORT) is already in use, probably by the legacy Postman TMIS mock`
        )
        expect(conflict.stdout).not.toContain('compose up')
        const ours = run({
            TEST_ACTION: 'up',
            SIM_FAULT_PORT: takenPort,
            TEST_PUBLISHED: `127.0.0.1:${takenPort}\n`,
        })
        expect(ours.status, ours.stderr).toBe(0)
        expect(ours.stdout).toContain('compose up')
    } finally {
        await new Promise((resolve) => taken.close(resolve))
        unlinkSync(envFile)
        rmdirSync(root)
    }
})
