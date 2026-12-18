import {
    mkdtempSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import os from 'os'
import path from 'path'
import { spawnSync } from 'child_process'
import { test, expect } from '@fixtures'

test('certificate conversion handles the fis-local YAML without leaking key material', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-cert-test-'))
    const certs = path.join(root, 'fis-local', '.certs')
    const output = path.join(root, 'simulator', 'certs', 'tmis-sim.p12')
    const calls = path.join(root, 'docker-calls')
    const tempPath = path.join(root, 'temporary-path')
    const certificate =
        '-----BEGIN CERTIFICATE-----\nfake-certificate\n-----END CERTIFICATE-----'
    const key =
        '-----BEGIN PRIVATE KEY-----\nfake-private-material\n-----END PRIVATE KEY-----'
    const script = path.resolve('scripts', 'sim-certs.mjs')
    mkdirSync(certs, { recursive: true })
    writeFileSync(path.join(certs, 'localhost.pem'), certificate)
    writeFileSync(
        path.join(certs, 'tmis-mock-tls.environment.yaml'),
        `values:\n  - key: tlsKeyPem\n    value: ${JSON.stringify(key)}\n    type: secret\n`
    )
    const stub = `
        import fs from 'node:fs'
        import path from 'node:path'
        import child from 'node:child_process'
        import { syncBuiltinESMExports } from 'node:module'
        import { pathToFileURL } from 'node:url'
        child.spawnSync = (command, args) => {
            if (command !== 'docker' || !args.includes('env:SIM_KEYSTORE_PASSWORD')) throw Error('unexpected Docker arguments')
            const mount = args[args.indexOf('--mount') + 1]
            const dir = mount.slice('type=bind,src='.length, -',dst=/work'.length)
            if (!fs.readFileSync(path.join(dir, 'key.pem'), 'utf8').includes('fake-private-material')) throw Error('key was not decoded')
            fs.writeFileSync(process.env.TEST_TEMP_PATH, dir)
            fs.appendFileSync(process.env.TEST_CALLS, 'x')
            fs.writeFileSync(path.join(dir, 'tmis-sim.p12'), 'fake-keystore')
            return { status: 0 }
        }
        syncBuiltinESMExports()
        await import(pathToFileURL(process.env.TEST_SCRIPT).href)
    `
    const env = {
        ...process.env,
        FIS_LOCAL_DIR: 'fis-local',
        SIM_KEYSTORE_PASSWORD: 'fake-password',
        TEST_CALLS: calls,
        TEST_TEMP_PATH: tempPath,
        TEST_SCRIPT: script,
    }
    function run(renew = false) {
        return spawnSync(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                stub,
                '--',
                ...(renew ? ['--renew'] : []),
            ],
            {
                cwd: root,
                env,
                encoding: 'utf8',
            }
        )
    }
    try {
        for (const renew of [false, false, true]) {
            const result = run(renew)
            expect(result.status, result.stderr).toBe(0)
            expect(result.stdout + result.stderr).not.toContain(
                'fake-private-material'
            )
            expect(result.stdout + result.stderr).not.toContain('fake-password')
        }
        expect(readFileSync(output, 'utf8')).toBe('fake-keystore')
        expect(readFileSync(calls, 'utf8')).toBe('xx')
        expect(existsSync(readFileSync(tempPath, 'utf8'))).toBe(false)
    } finally {
        for (const file of [
            output,
            calls,
            tempPath,
            path.join(certs, 'localhost.pem'),
            path.join(certs, 'tmis-mock-tls.environment.yaml'),
        ])
            if (existsSync(file)) unlinkSync(file)
        for (const dir of [
            path.dirname(output),
            path.dirname(path.dirname(output)),
            certs,
            path.dirname(certs),
            root,
        ])
            if (existsSync(dir)) rmdirSync(dir)
    }
})
