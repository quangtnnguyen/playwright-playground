import { randomBytes } from 'node:crypto'
import {
    closeSync,
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    renameSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
    constants,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

if (existsSync('.env')) process.loadEnvFile('.env')

const configuredRoot = process.env.FIS_LOCAL_DIR
const password = process.env.SIM_KEYSTORE_PASSWORD
if (!configuredRoot) throw new Error('FIS_LOCAL_DIR is required')
if (!password) throw new Error('SIM_KEYSTORE_PASSWORD is required')
const root = path.resolve(configuredRoot)

const outputDir = path.resolve('simulator', 'certs')
const output = path.join(outputDir, 'tmis-sim.p12')
if (existsSync(output) && !process.argv.includes('--renew')) {
    console.log('Simulator keystore already exists.')
    process.exit(0)
}

const certificate = readFileSync(
    path.join(root, '.certs', 'localhost.pem'),
    'utf8'
)
const yaml = readFileSync(
    path.join(root, '.certs', 'tmis-mock-tls.environment.yaml'),
    'utf8'
)
const match = yaml.match(
    /^\s*-\s*key:\s*tlsKeyPem\s*\r?\n\s*value:\s*("(?:[^"\\]|\\.)*")/m
)
if (!match)
    throw new Error('The fis-local TLS environment does not contain tlsKeyPem')
let key
try {
    key = JSON.parse(match[1])
} catch {
    throw new Error('The fis-local TLS key is not a valid quoted PEM value')
}
if (
    !certificate.includes('BEGIN CERTIFICATE') ||
    typeof key !== 'string' ||
    !key.includes('PRIVATE KEY')
) {
    throw new Error('The fis-local certificate or key is invalid')
}

mkdirSync(outputDir, { recursive: true })
const lock = path.join(outputDir, '.sim-certs.lock')
let locked = false
let temporaryDir = ''
let outputTemp = ''
try {
    try {
        closeSync(openSync(lock, 'wx', 0o600))
        locked = true
    } catch (error) {
        if (error.code === 'EEXIST')
            throw new Error(
                'Simulator certificate generation is already running'
            )
        throw error
    }
    if (existsSync(output) && !process.argv.includes('--renew')) {
        console.log('Simulator keystore already exists.')
    } else {
        temporaryDir = mkdtempSync(path.join(os.tmpdir(), 'pwt-sim-certs-'))
        if (temporaryDir.includes(','))
            throw new Error('Temporary path cannot contain a comma')
        writeFileSync(path.join(temporaryDir, 'certificate.pem'), certificate, {
            mode: 0o600,
        })
        writeFileSync(path.join(temporaryDir, 'key.pem'), key, { mode: 0o600 })
        const result = spawnSync(
            'docker',
            [
                'run',
                '--rm',
                '-e',
                'SIM_KEYSTORE_PASSWORD',
                '--mount',
                `type=bind,src=${temporaryDir},dst=/work`,
                'alpine/openssl:3.5.10',
                'pkcs12',
                '-export',
                '-in',
                '/work/certificate.pem',
                '-inkey',
                '/work/key.pem',
                '-out',
                '/work/tmis-sim.p12',
                '-passout',
                'env:SIM_KEYSTORE_PASSWORD',
            ],
            { env: process.env, encoding: 'utf8' }
        )
        if (result.error || result.status !== 0) {
            throw new Error(
                `Simulator certificate conversion failed (${result.status ?? 'docker unavailable'})`
            )
        }
        outputTemp = path.join(
            outputDir,
            `.tmis-sim-${randomBytes(6).toString('hex')}.tmp`
        )
        copyFileSync(
            path.join(temporaryDir, 'tmis-sim.p12'),
            outputTemp,
            constants.COPYFILE_EXCL
        )
        renameSync(outputTemp, output)
        outputTemp = ''
        console.log('Simulator keystore created.')
    }
} finally {
    if (outputTemp && existsSync(outputTemp)) unlinkSync(outputTemp)
    if (temporaryDir) {
        for (const name of ['certificate.pem', 'key.pem', 'tmis-sim.p12']) {
            const file = path.join(temporaryDir, name)
            if (existsSync(file)) unlinkSync(file)
        }
        rmdirSync(temporaryDir)
    }
    if (locked) unlinkSync(lock)
}
