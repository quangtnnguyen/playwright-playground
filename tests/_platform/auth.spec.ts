import { execFile } from 'child_process'
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import { test, expect } from '@fixtures'
import { request } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl, settings } from '@config'
import { identity } from '@products/registry'
import { requireIdentity, resolveIdentity } from '@shared/auth/identities'
import {
    getAccessToken,
    invalidateToken,
    tokenFailureReason,
} from '@shared/auth/token-manager'
import { startTokenBroker } from '@shared/auth/token-broker'
import { assertSurfaceIdentity, newSurfaceContext } from '@shared/http/contexts'
import { checkSurfaceHealth } from '@shared/preflight/health'
import { redactEvidence } from '@shared/reporting/redact'

async function listen(server: Server): Promise<string> {
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

async function close(server: Server): Promise<void> {
    await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
    )
}

test('identity resolution prefers declared variables and reports missing names', () => {
    const names = [
        'UAP_CONFIG_CLIENT_ID',
        'UAP_CONFIG_CLIENT_SECRET',
        'AUTH_CLIENT_ID',
        'AUTH_CLIENT_SECRET',
        'AUTH0_TOKEN_URL',
        'AUTH_URL',
        'AUTH0_AUDIENCE',
        'AUTH_AUDIENCE',
    ]
    const previous = Object.fromEntries(
        names.map((name) => [name, process.env[name]])
    )
    try {
        for (const name of names) delete process.env[name]
        const missing = resolveIdentity('uap-config-admin')
        expect(missing.status).toBe('missing')
        if (missing.status === 'missing') {
            expect(missing.reason).toContain('UAP_CONFIG_CLIENT_ID')
            expect(missing.reason).toContain('AUTH_CLIENT_ID')
        }
        Object.assign(process.env, {
            UAP_CONFIG_CLIENT_ID: 'canonical-id',
            UAP_CONFIG_CLIENT_SECRET: 'canonical-secret',
            AUTH_CLIENT_ID: 'fallback-id',
            AUTH_CLIENT_SECRET: 'fallback-secret',
            AUTH0_TOKEN_URL: 'http://localhost/token',
            AUTH0_AUDIENCE: 'audience',
        })
        const resolved = resolveIdentity('uap-config-admin')
        expect(resolved.status).toBe('available')
        if (resolved.status === 'available') {
            expect(resolved.credentials.clientId).toBe('canonical-id')
            expect(resolved.credentials.clientSecret).toBe('canonical-secret')
        }
        delete process.env.UAP_CONFIG_CLIENT_ID
        delete process.env.UAP_CONFIG_CLIENT_SECRET
        const fallback = resolveIdentity('uap-config-admin')
        expect(fallback.status).toBe('available')
        if (fallback.status === 'available') {
            expect(fallback.credentials.clientId).toBe('fallback-id')
            expect(fallback.credentials.clientSecret).toBe('fallback-secret')
        }
    } finally {
        for (const name of names) {
            if (previous[name] === undefined) delete process.env[name]
            else process.env[name] = previous[name]
        }
    }
})

test('a missing real-auth case identity is blocked rather than skipped', () => {
    const names = [
        'UAP_CONFIG_READER_CLIENT_ID',
        'UAP_CONFIG_READER_CLIENT_SECRET',
        'AUTH0_TOKEN_URL',
        'AUTH_URL',
        'AUTH0_AUDIENCE',
        'AUTH_AUDIENCE',
    ]
    const previous = Object.fromEntries(
        names.map((name) => [name, process.env[name]])
    )
    const info = test.info()
    const annotationCount = info.annotations.length
    try {
        for (const name of names) delete process.env[name]
        expect(() =>
            requireIdentity('uap-config-reader', { authCase: true })
        ).toThrow(
            /blocked by prerequisite: missing identity uap-standard-proxy\/uap-config-reader/
        )
        expect(info.annotations.slice(annotationCount)).toMatchObject([
            {
                type: 'blocked',
                description: expect.stringContaining('uap-config-reader'),
            },
        ])
        expect(info.expectedStatus).toBe('passed')
        info.annotations.splice(annotationCount)
        Object.assign(process.env, {
            UAP_CONFIG_READER_CLIENT_ID: 'test-reader',
            UAP_CONFIG_READER_CLIENT_SECRET: 'test-secret',
            AUTH0_TOKEN_URL: 'http://localhost/token',
            AUTH0_AUDIENCE: 'test-audience',
        })
        expect(() =>
            requireIdentity('uap-config-reader', { authCase: true })
        ).not.toThrow()
        expect(info.annotations).toHaveLength(annotationCount)
    } finally {
        info.annotations.splice(annotationCount)
        for (const name of names) {
            if (previous[name] === undefined) delete process.env[name]
            else process.env[name] = previous[name]
        }
    }
})

test('token errors omit the response body', async () => {
    const server = createServer((_req, res) => {
        res.writeHead(401)
        res.end('sensitive-fake-error')
    })
    const url = await listen(server)
    try {
        const provider = settings.environment.identityProviders['auth0-dev']
        const error = await getAccessToken(
            identity('uap-config-reader'),
            provider,
            {
                clientId: 'id',
                clientSecret: 'secret',
                tokenUrl: url,
                audience: 'audience',
            }
        ).catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(Error)
        expect(tokenFailureReason(error)).toBe(
            'authentication for uap-config-reader failed (401)'
        )
        expect(
            tokenFailureReason(
                new Error(
                    'Token request for uap-config-reader failed (401) sensitive-fake-error'
                )
            )
        ).toBeUndefined()
    } finally {
        await close(server)
    }
})

test('invalid token responses omit their contents', async () => {
    const server = createServer((_req, res) => {
        res.writeHead(200)
        res.end('sensitive-fake-error')
    })
    const url = await listen(server)
    try {
        const provider = settings.environment.identityProviders['auth0-dev']
        await expect(
            getAccessToken(identity('uap-config-reader'), provider, {
                clientId: 'id',
                clientSecret: 'secret',
                tokenUrl: url,
                audience: 'audience',
            })
        ).rejects.toThrow(
            /^Token request for uap-config-reader returned invalid data$/
        )
    } finally {
        await close(server)
    }
})

test('form tokens are cached per identity', async () => {
    let calls = 0
    let contentType = ''
    let body = ''
    const server = createServer((req, res) => {
        calls++
        contentType = req.headers['content-type'] || ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
                JSON.stringify({ access_token: 'fake-token', expires_in: 3600 })
            )
        })
    })
    const url = await listen(server)
    try {
        invalidateToken('transformer-admin')
        const provider = {
            ...settings.environment.identityProviders['auth0-dev'],
            bodyFormat: 'form' as const,
        }
        const credentials = {
            clientId: 'id',
            clientSecret: 'secret',
            tokenUrl: url,
            audience: 'audience',
        }
        expect(
            await getAccessToken(
                identity('transformer-admin'),
                provider,
                credentials
            )
        ).toBe('fake-token')
        expect(
            await getAccessToken(
                identity('transformer-admin'),
                provider,
                credentials
            )
        ).toBe('fake-token')
        expect(calls).toBe(1)
        expect(contentType).toContain('application/x-www-form-urlencoded')
        expect(new URLSearchParams(body).get('grant_type')).toBe(
            'client_credentials'
        )
    } finally {
        invalidateToken('transformer-admin')
        await close(server)
    }
})

test('concurrent token requests for one identity share one issuance', async () => {
    let calls = 0
    const server = createServer((_req, res) => {
        calls++
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
            JSON.stringify({ access_token: 'fake-token', expires_in: 3600 })
        )
    })
    const url = await listen(server)
    const id = identity('transformer-admin')
    const provider = settings.environment.identityProviders['auth0-dev']
    const credentials = {
        clientId: 'id',
        clientSecret: 'secret',
        tokenUrl: url,
        audience: 'audience',
    }
    try {
        invalidateToken(id.id)
        const tokens = await Promise.all(
            Array.from({ length: 10 }, () =>
                getAccessToken(id, provider, credentials)
            )
        )
        expect(tokens).toEqual(Array(10).fill('fake-token'))
        expect(calls).toBe(1)
    } finally {
        invalidateToken(id.id)
        await close(server)
    }
})

test('token cache separates changed audience and credentials', async () => {
    let calls = 0
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            calls++
            const values = JSON.parse(body) as { audience: string }
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
                JSON.stringify({
                    access_token: `token-for-${values.audience}`,
                    expires_in: 3600,
                })
            )
        })
    })
    const url = await listen(server)
    const id = identity('transformer-admin')
    const provider = settings.environment.identityProviders['auth0-dev']
    const credentials = {
        clientId: 'id',
        clientSecret: 'secret',
        tokenUrl: url,
        audience: 'one',
    }
    try {
        invalidateToken(id.id)
        expect(await getAccessToken(id, provider, credentials)).toBe(
            'token-for-one'
        )
        expect(
            await getAccessToken(id, provider, {
                ...credentials,
                audience: 'two',
            })
        ).toBe('token-for-two')
        expect(
            await getAccessToken(id, provider, {
                ...credentials,
                audience: 'two',
                clientSecret: 'rotated-secret',
            })
        ).toBe('token-for-two')
        expect(calls).toBe(3)
    } finally {
        invalidateToken(id.id)
        await close(server)
    }
})

test('short-lived tokens are reused until their refresh window', async () => {
    let calls = 0
    const issuer = createServer((_req, res) => {
        calls++
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
            JSON.stringify({ access_token: `opaque-${calls}`, expires_in: 20 })
        )
    })
    const url = await listen(issuer)
    const id = identity('transformer-admin')
    const provider = settings.environment.identityProviders['auth0-dev']
    const credentials = {
        clientId: 'id',
        clientSecret: 'secret',
        tokenUrl: url,
        audience: 'audience',
    }
    const realNow = Date.now
    let now = realNow()
    try {
        invalidateToken(id.id)
        Date.now = () => now
        expect(await getAccessToken(id, provider, credentials)).toBe('opaque-1')
        now += 1_000
        expect(await getAccessToken(id, provider, credentials)).toBe('opaque-1')
        now += 18_000
        expect(await getAccessToken(id, provider, credentials)).toBe('opaque-2')
        expect(calls).toBe(2)
    } finally {
        Date.now = realNow
        invalidateToken(id.id)
        await close(issuer)
    }
})

test('a rejected token request is not repeated until invalidated', async () => {
    let calls = 0
    const server = createServer((_req, res) => {
        calls++
        res.writeHead(400)
        res.end('sensitive-fake-error')
    })
    const url = await listen(server)
    const id = identity('transformer-admin')
    const provider = settings.environment.identityProviders['auth0-dev']
    const credentials = {
        clientId: 'id',
        clientSecret: 'secret',
        tokenUrl: url,
        audience: 'audience',
    }
    try {
        invalidateToken(id.id)
        for (let attempt = 0; attempt < 2; attempt++) {
            await expect(
                getAccessToken(id, provider, credentials)
            ).rejects.toThrow(
                'Token request for transformer-admin failed (400)'
            )
        }
        expect(calls).toBe(1)
        invalidateToken(id.id)
        await expect(getAccessToken(id, provider, credentials)).rejects.toThrow(
            'Token request for transformer-admin failed (400)'
        )
        expect(calls).toBe(2)
    } finally {
        invalidateToken(id.id)
        await close(server)
    }
})

test('issued opaque tokens are redacted from evidence', async () => {
    const secret = 'opaque-pwt-issued-value'
    const issuer = createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ access_token: secret, expires_in: 3600 }))
    })
    const url = await listen(issuer)
    const id = identity('transformer-admin')
    try {
        invalidateToken(id.id)
        await getAccessToken(
            id,
            settings.environment.identityProviders['auth0-dev'],
            {
                clientId: 'id',
                clientSecret: 'secret',
                tokenUrl: url,
                audience: 'audience',
            }
        )
        expect(redactEvidence(`value=${secret}`)).toBe('value=[redacted]')
    } finally {
        invalidateToken(id.id)
        await close(issuer)
    }
})

test('run token broker refuses requests without its capability', async () => {
    let resolutions = 0
    const broker = await startTokenBroker(async () => {
        resolutions++
        return {
            token: 'fake-token',
            expiresAt: Date.now() + 60_000,
            refreshAt: Date.now() + 30_000,
        }
    })
    try {
        const denied = await fetch(broker.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                identity: 'transformer-admin',
                key: 'a'.repeat(64),
            }),
        })
        expect(denied.status).toBe(401)
        expect(await denied.text()).not.toContain('fake-token')
        expect(resolutions).toBe(0)
    } finally {
        await broker.close()
    }
})

test('parallel Playwright workers reuse one run-scoped token', async () => {
    let calls = 0
    const issuer = createServer((_req, res) => {
        calls++
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
            JSON.stringify({ access_token: 'fake-token', expires_in: 3600 })
        )
    })
    const url = await listen(issuer)
    const directory = realpathSync(
        mkdtempSync(path.join(os.tmpdir(), 'pwt-token-broker-'))
    )
    const config = path.join(directory, 'playwright.config.cjs')
    const files = ['first', 'second'].map((name) =>
        path.join(directory, `${name}.spec.cjs`)
    )
    const markers = ['first', 'second'].map((name) =>
        path.join(directory, `${name}.pid`)
    )
    const playwright = require.resolve('@playwright/test')
    const identities = path.resolve('shared', 'auth', 'identities.ts')
    const globalSetup = path.resolve('global-setup.ts')
    const cli = path.resolve('node_modules', '@playwright', 'test', 'cli.js')
    const env: NodeJS.ProcessEnv = { ...process.env }
    for (const name of Object.keys(env)) {
        if (
            /(?:_SECRET|_TOKEN|_PASSWORD)$/.test(name) ||
            [
                'TEST_WORKER_INDEX',
                'TEST_PARALLEL_INDEX',
                'TEST_RUN_ID',
            ].includes(name)
        )
            delete env[name]
    }
    Object.assign(env, {
        TEST_ENV: 'local',
        AUTH0_TOKEN_URL: url,
        AUTH0_AUDIENCE: 'fake-audience',
        TRANSFORMER_CLIENT_ID: 'fake-client',
        TRANSFORMER_CLIENT_SECRET: 'fake-secret',
    })
    try {
        writeFileSync(
            config,
            `module.exports = { testDir: ${JSON.stringify(directory)}, testMatch: '**/*.spec.cjs', workers: 2, retries: 0, reporter: 'dot', globalSetup: ${JSON.stringify(globalSetup)}, outputDir: ${JSON.stringify(path.join(directory, 'results'))}, projects: [{ name: 'child', metadata: { layer: 'platform', requires: [] } }] }`
        )
        files.forEach((file, index) => {
            writeFileSync(
                file,
                `const { test, expect } = require(${JSON.stringify(playwright)}); const fs = require('fs'); const { authHeaders } = require(${JSON.stringify(identities)}); test('worker ${index}', async () => { fs.writeFileSync(${JSON.stringify(markers[index])}, String(process.pid)); await expect.poll(() => fs.existsSync(${JSON.stringify(markers[1 - index])}), { timeout: 10000 }).toBe(true); const headers = await authHeaders('transformer-admin'); expect(headers.Authorization).toBe('Bearer fake-token'); });`
            )
        })
        await promisify(execFile)(
            process.execPath,
            [cli, 'test', '--config', config],
            { env, cwd: process.cwd(), timeout: 30_000 }
        )
        expect(existsSync(markers[0])).toBe(true)
        expect(existsSync(markers[1])).toBe(true)
        expect(readFileSync(markers[0], 'utf8')).not.toBe(
            readFileSync(markers[1], 'utf8')
        )
        expect(calls).toBe(1)
    } finally {
        await close(issuer)
        rmSync(directory, { recursive: true, force: true })
    }
})

test('preflight reports an unexpected status as blocked', async () => {
    const server = createServer((_req, res) => {
        res.writeHead(503)
        res.end()
    })
    const url = await listen(server)
    const binding = settings.environment.bindings['transformer.api']
    const previous = binding.baseUrl
    binding.baseUrl = url
    try {
        await expect(checkSurfaceHealth('transformer.api')).rejects.toThrow(
            'blocked by preflight: transformer.api returned 503'
        )
    } finally {
        binding.baseUrl = previous
        await close(server)
    }
})

test('surface contexts send bypass and correlation headers', async () => {
    const info = test.info()
    const annotationCount = info.annotations.length
    let authorization: string | undefined
    let correlation: string | undefined
    const server = createServer((req, res) => {
        authorization = req.headers.authorization
        correlation = req.headers['x-correlation-id'] as string | undefined
        res.writeHead(200)
        res.end()
    })
    const url = await listen(server)
    const binding = settings.environment.bindings['contracts-routing.api']
    const previous = binding.baseUrl
    binding.baseUrl = url
    try {
        const context = await newSurfaceContext(
            request,
            'contracts-routing.api',
            {
                correlationId: 'test-correlation',
            }
        )
        try {
            expect((await context.get('/')).status()).toBe(200)
            expect(authorization).toBe('Bearer local')
            expect(correlation).toBe('test-correlation')
            expect(info.annotations.slice(annotationCount)).toContainEqual({
                type: 'surface-bypass',
                description: 'contracts-routing.api',
            })
        } finally {
            await context.dispose()
        }
    } finally {
        info.annotations.splice(annotationCount)
        binding.baseUrl = previous
        await close(server)
    }
})

test('surface identities allow declared alternatives and reject implicit reuse', async () => {
    expect(() =>
        assertSurfaceIdentity(
            'uap-standard-proxy.proxy-runtime',
            'uap-config-admin'
        )
    ).not.toThrow()
    expect(() =>
        assertSurfaceIdentity(
            'uap-standard-proxy.proxy-runtime',
            'uap-integrator-contracts-routing'
        )
    ).not.toThrow()
    expect(() =>
        assertSurfaceIdentity(
            'uap-standard-proxy.config-api',
            'uap-config-reader'
        )
    ).not.toThrow()
    expect(() =>
        assertSurfaceIdentity(
            'uap-standard-proxy.proxy-runtime',
            'uap-config-reader'
        )
    ).toThrow('not declared for uap-standard-proxy.proxy-runtime')
    let contexts = 0
    const request = {
        newContext: async () => {
            contexts++
            throw new Error('must not create a context')
        },
    }
    await expect(
        newSurfaceContext(request, 'transformer.api', {
            identity: 'uap-config-admin',
        })
    ).rejects.toThrow('not declared for transformer.api')
    expect(contexts).toBe(0)
})

test('long-lived authenticated contexts refresh before a request without replaying writes', async () => {
    let tokens = 0
    const authorizations: string[] = []
    let writes = 0
    const issuer = createServer((_req, res) => {
        tokens++
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
            JSON.stringify({ access_token: `opaque-${tokens}`, expires_in: 60 })
        )
    })
    const service = createServer((req, res) => {
        authorizations.push(req.headers.authorization ?? '')
        if (req.method === 'POST') writes++
        res.writeHead(200)
        res.end()
    })
    const tokenUrl = await listen(issuer)
    const serviceUrl = await listen(service)
    const names = [
        'AUTH0_TOKEN_URL',
        'AUTH0_AUDIENCE',
        'TRANSFORMER_CLIENT_ID',
        'TRANSFORMER_CLIENT_SECRET',
        'PWT_RUN_TOKEN_BROKER_URL',
        'PWT_RUN_TOKEN_BROKER_TOKEN',
    ]
    const previous = Object.fromEntries(
        names.map((name) => [name, process.env[name]])
    )
    const binding = settings.environment.bindings['transformer.api']
    const previousUrl = binding.baseUrl
    const realNow = Date.now
    let now = realNow()
    try {
        Object.assign(process.env, {
            AUTH0_TOKEN_URL: tokenUrl,
            AUTH0_AUDIENCE: 'audience',
            TRANSFORMER_CLIENT_ID: 'client',
            TRANSFORMER_CLIENT_SECRET: 'secret',
        })
        delete process.env.PWT_RUN_TOKEN_BROKER_URL
        delete process.env.PWT_RUN_TOKEN_BROKER_TOKEN
        binding.baseUrl = serviceUrl
        invalidateToken('transformer-admin')
        Date.now = () => now
        const context = await newSurfaceContext(request, 'transformer.api', {
            identity: 'transformer-admin',
        })
        try {
            await context.get('/')
            await context.get('/')
            expect(tokens).toBe(1)
            now += 55_000
            await context.post('/')
            await context.post('/', {
                headers: { Authorization: 'Bearer explicit-override' },
            })
            expect(tokens).toBe(2)
            expect(writes).toBe(2)
            expect(authorizations).toEqual([
                'Bearer opaque-1',
                'Bearer opaque-1',
                'Bearer opaque-2',
                'Bearer explicit-override',
            ])
        } finally {
            await context.dispose()
        }
    } finally {
        Date.now = realNow
        invalidateToken('transformer-admin')
        binding.baseUrl = previousUrl
        for (const name of names) {
            if (previous[name] === undefined) delete process.env[name]
            else process.env[name] = previous[name]
        }
        await close(issuer)
        await close(service)
    }
})

test('routing uses the surface prefix and data-change policy is enforced', () => {
    expect(routeUrl('uap-standard-proxy.config-api', '/providers')).toBe(
        '/proxy-configs/v1/providers'
    )
    expect(routeUrl('contracts-routing.api', '/v1/cancellations')).toBe(
        '/v1/cancellations'
    )
    const previous = settings.environment.allowsDataChanges
    settings.environment.allowsDataChanges = false
    try {
        expect(assertDataChangesAllowed).toThrow(
            'Data changes are not allowed in local'
        )
    } finally {
        settings.environment.allowsDataChanges = previous
    }
})
