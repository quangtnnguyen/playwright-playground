import { createServer, type RequestListener, type Server } from 'http'
import type { AddressInfo } from 'net'
import path from 'path'
import { test, expect } from '@fixtures'

const {
    createGatewayHandler,
    createFaultHandler,
    createTokenFaults,
    MAX_DELAY_MS,
    TOKEN_FAULT_TTL_MS,
} = require(path.resolve('simulator', 'gateway.cjs')) as {
    createGatewayHandler(options: {
        backendUrl: string
        clientId?: string
        clientSecret?: string
        providers?: Provider[]
        allowAdmin: boolean
        tokenFaults?: TokenFaults
    }): RequestListener
    createFaultHandler(
        routes?: Provider[],
        tokenFaults?: TokenFaults
    ): RequestListener
    createTokenFaults(now?: () => number): TokenFaults
    MAX_DELAY_MS: number
    TOKEN_FAULT_TTL_MS: number
}

interface TokenFaults {
    set(id: string, status: number): number
    answer(id: string): number
}

interface Provider {
    id: string
    businessRoutes: string[]
    tokenPath: string
    faultTokenPath: string
    accessToken: string
    tokenScope: string
    clientId: string
    clientSecret: string
}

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

test('gateway authenticates JSON and form tokens without forwarding secrets', async () => {
    const recorded: string[] = []
    const backend = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            recorded.push(
                JSON.stringify({ url: req.url, headers: req.headers, body })
            )
            res.writeHead(204)
            res.end()
        })
    })
    const backendUrl = await listen(backend)
    const gateway = createServer(
        createGatewayHandler({
            backendUrl,
            clientId: 'client+id',
            clientSecret: 'simulated-fake-secret',
            allowAdmin: false,
        })
    )
    const url = await listen(gateway)
    try {
        for (const [contentType, body] of [
            [
                'application/json',
                JSON.stringify({
                    client_id: 'client+id',
                    client_secret: 'simulated-fake-secret',
                }),
            ],
            [
                'application/x-www-form-urlencoded',
                new URLSearchParams({
                    client_id: 'client+id',
                    client_secret: 'simulated-fake-secret',
                }).toString(),
            ],
        ]) {
            const response = await fetch(`${url}/tmis-token`, {
                method: 'POST',
                headers: { 'Content-Type': contentType },
                body,
            })
            expect(response.status).toBe(200)
            expect((await response.json()).access_token).toBe('mock-tmis-token')
        }
        const invalid = await fetch(`${url}/tmis-token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_id: 'client+id',
                client_secret: 'wrong-secret',
            }),
        })
        expect(invalid.status).toBe(501)
        const invalidClient = await fetch(`${url}/tmis-token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_id: 'wrong-client',
                client_secret: 'simulated-fake-secret',
            }),
        })
        expect(invalidClient.status).toBe(501)
        const malformed = await fetch(`${url}/tmis-token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: 'null',
        })
        expect(malformed.status).toBe(501)
        expect(recorded).toHaveLength(5)
        const journal = recorded.join('\n')
        expect(journal).not.toContain('simulated-fake-secret')
        expect(journal).not.toContain('wrong-secret')
        expect(journal).not.toContain('wrong-client')
        expect(journal).not.toContain('client+id')
        expect(journal).not.toContain('mock-tmis-token')
    } finally {
        await close(gateway)
        await close(backend)
    }
})

test('gateway keeps admin access private and rejects sensitive business bodies', async () => {
    const recorded: Array<{ url?: string; headers: object; body: string }> = []
    const backend = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            recorded.push({ url: req.url, headers: req.headers, body })
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end('{}')
        })
    })
    const backendUrl = await listen(backend)
    const options = {
        backendUrl,
        clientId: 'client',
        clientSecret: 'simulated-fake-secret',
    }
    const publicGateway = createServer(
        createGatewayHandler({ ...options, allowAdmin: false })
    )
    const adminGateway = createServer(
        createGatewayHandler({ ...options, allowAdmin: true })
    )
    const publicUrl = await listen(publicGateway)
    const adminUrl = await listen(adminGateway)
    try {
        expect((await fetch(`${publicUrl}/__admin/health`)).status).toBe(404)
        expect((await fetch(`${publicUrl}/__admin%2fhealth`)).status).toBe(404)
        expect((await fetch(`${publicUrl}/__admin%252fhealth`)).status).toBe(
            404
        )
        expect((await fetch(`${adminUrl}/__admin/health`)).status).toBe(200)
        for (const [clientSecret, expected] of [
            ['simulated-fake-secret', 200],
            ['wrong-secret', 409],
        ] as const) {
            const checked = await fetch(`${adminUrl}/__pwt/credentials`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clientId: 'client', clientSecret }),
            })
            expect(checked.status).toBe(expected)
        }
        const oldCount = recorded.length
        const unsafeMapping = await fetch(`${adminUrl}/__admin/mappings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                request: {
                    bodyPatterns: [{ equalTo: 'simulated-fake-secret' }],
                },
            }),
        })
        expect(unsafeMapping.status).toBe(400)
        expect(recorded).toHaveLength(oldCount)
        const response = await fetch(`${publicUrl}/tmis-search`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer fake-token',
                'X-Api-Key': 'fake-api-key',
                Cookie: 'session=fake-cookie',
                'X-Custom': 'Bearer hidden-custom-token',
                'X-Unlabelled': 'simulated-fake-secret',
            },
            body: JSON.stringify({ vin: 'PWT12345678901234', coreSystems: '' }),
        })
        expect(response.status).toBe(200)
        const forwarded = recorded.find((item) => item.url === '/tmis-search')!
        expect(forwarded.body).toContain('PWT12345678901234')
        expect(JSON.stringify(forwarded.headers)).not.toContain('fake-token')
        expect(JSON.stringify(forwarded.headers)).not.toContain('fake-api-key')
        expect(JSON.stringify(forwarded.headers)).not.toContain('fake-cookie')
        expect(JSON.stringify(forwarded.headers)).not.toContain(
            'hidden-custom-token'
        )
        expect(JSON.stringify(forwarded.headers)).not.toContain(
            'simulated-fake-secret'
        )
        const before = recorded.length
        const rejected = await fetch(`${publicUrl}/tmis-search`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                vin: 'PWT12345678901234',
                nested: { client_secret: 'unexpected-secret' },
            }),
        })
        expect(rejected.status).toBe(400)
        expect(recorded).toHaveLength(before)
        const secretQuery = await fetch(
            `${publicUrl}/tmis-search?access_token=hidden-token`
        )
        expect(secretQuery.status).toBe(400)
        expect(recorded).toHaveLength(before)
    } finally {
        await close(publicGateway)
        await close(adminGateway)
        await close(backend)
    }
})

test('gateway waits for slow replies, drops on request, and forwards only the auth-presence marker', async () => {
    test.setTimeout(45_000)
    const recorded: Array<{ url?: string; headers: Record<string, unknown> }> =
        []
    const backend = createServer((req, res) => {
        recorded.push({ url: req.url, headers: req.headers })
        req.resume()
        req.on('end', () => {
            if (req.url === '/tmis-quote') {
                setTimeout(() => {
                    res.writeHead(200, { 'Content-Type': 'application/json' })
                    res.end('{"slow":true}')
                }, 15_000)
                return
            }
            if (req.url === '/tmis-cancel') {
                res.writeHead(200, { 'X-Pwt-Fault': 'drop' })
                res.end()
                return
            }
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'X-Pwt-Internal': 'hidden',
            })
            res.end('{"ok":true}')
        })
    })
    const backendUrl = await listen(backend)
    const gateway = createServer(
        createGatewayHandler({
            backendUrl,
            clientId: 'client',
            clientSecret: 'simulated-fake-secret',
            allowAdmin: true,
        })
    )
    const url = await listen(gateway)
    const post = (route: string, headers: Record<string, string> = {}) =>
        fetch(`${url}${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ vin: 'PWT12345678901234' }),
        })
    try {
        const capabilities = await (
            await fetch(`${url}/__pwt/capabilities`)
        ).json()
        expect(capabilities).toEqual({
            gateway: 'pwt-secure-gateway-v1',
            faultListener: true,
            maxDelayMs: MAX_DELAY_MS,
            providers: ['tmis'],
        })
        const withAuth = await post('/tmis-search', {
            Authorization: 'Bearer fake-token',
            'X-Pwt-Authorization-Present': 'false',
        })
        expect(withAuth.status).toBe(200)
        expect(withAuth.headers.get('x-pwt-internal')).toBeNull()
        await post('/tmis-search')
        expect(
            recorded.map((item) => item.headers['x-pwt-authorization-present'])
        ).toEqual(['true', 'false'])
        expect(JSON.stringify(recorded)).not.toContain('fake-token')
        const started = Date.now()
        const slow = await post('/tmis-quote')
        expect(slow.status).toBe(200)
        expect(await slow.json()).toEqual({ slow: true })
        expect(Date.now() - started).toBeGreaterThanOrEqual(14_900)
        await expect(post('/tmis-cancel')).rejects.toThrow()
    } finally {
        gateway.closeAllConnections()
        await close(gateway)
        await close(backend)
    }
})

test('fault listener refuses tokens and exposes no other route', async () => {
    const listener = createServer(createFaultHandler())
    const url = await listen(listener)
    try {
        const token = await fetch(`${url}/tmis-token-fault`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id: 'any', client_secret: 'any' }),
        })
        expect(token.status).toBe(401)
        expect(await token.json()).toEqual({
            errors: [{ code: '401', message: 'Token Authentication Failure' }],
        })
        for (const [method, route] of [
            ['GET', '/tmis-token-fault'],
            ['POST', '/tmis-search'],
            ['GET', '/__admin/health'],
            ['GET', '/__pwt/capabilities'],
            ['POST', '/__admin/mappings'],
        ]) {
            const response = await fetch(`${url}${route}`, { method })
            expect(response.status, `${method} ${route}`).toBe(501)
            expect(await response.json()).toEqual({ error: 'not scripted' })
        }
    } finally {
        await close(listener)
    }
})

test('admin listener switches the fault listener to 503 and back', async () => {
    const tokenFaults = createTokenFaults()
    const options = { backendUrl: 'http://127.0.0.1:1', tokenFaults }
    const admin = createServer(
        createGatewayHandler({ ...options, allowAdmin: true })
    )
    const open = createServer(
        createGatewayHandler({ ...options, allowAdmin: false })
    )
    const faults = createServer(createFaultHandler(undefined, tokenFaults))
    const adminUrl = await listen(admin)
    const openUrl = await listen(open)
    const faultUrl = await listen(faults)
    const change = (url: string, provider: string, status: number) =>
        fetch(`${url}/__pwt/token-fault`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider, status }),
        })
    const token = async () => {
        const response = await fetch(`${faultUrl}/tmis-token-fault`, {
            method: 'POST',
        })
        return { status: response.status, body: await response.json() }
    }
    try {
        expect((await change(openUrl, 'tmis', 503)).status).toBe(404)
        expect((await change(adminUrl, 'other', 503)).status).toBe(404)
        expect((await change(adminUrl, 'tmis', 200)).status).toBe(400)
        expect((await token()).status).toBe(401)
        const armed = await change(adminUrl, 'tmis', 503)
        expect(await armed.json()).toEqual({ served: 0 })
        expect(await token()).toEqual({
            status: 503,
            body: { errors: [{ code: '503', message: 'Service Unavailable' }] },
        })
        const restored = await change(adminUrl, 'tmis', 401)
        expect(await restored.json()).toEqual({ served: 1 })
        expect((await token()).status).toBe(401)
    } finally {
        for (const server of [admin, open, faults]) {
            server.closeAllConnections()
            await close(server)
        }
    }
})

test('a switched token fault expires by itself', () => {
    let now = 0
    const faults = createTokenFaults(() => now)
    faults.set('tmis', 503)
    now = TOKEN_FAULT_TTL_MS - 1
    expect(faults.answer('tmis')).toBe(503)
    now = TOKEN_FAULT_TTL_MS
    expect(faults.answer('tmis')).toBe(401)
})

test('gateway serves several providers from one route table, each with its own credentials', async () => {
    const acme: Provider = {
        id: 'acme',
        businessRoutes: ['/acme-lookup'],
        tokenPath: '/acme-token',
        faultTokenPath: '/acme-token-fault',
        accessToken: 'mock-acme-token',
        tokenScope: 'ACME_Scope',
        clientId: 'acme-client',
        clientSecret: 'acme-fake-secret',
    }
    const tmis: Provider = {
        id: 'tmis',
        businessRoutes: ['/tmis-search'],
        tokenPath: '/tmis-token',
        faultTokenPath: '/tmis-token-fault',
        accessToken: 'mock-tmis-token',
        tokenScope: 'API_Accesstoken',
        clientId: 'tmis-client',
        clientSecret: 'tmis-fake-secret',
    }
    const recorded: string[] = []
    const backend = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            recorded.push(`${req.method} ${req.url} ${body}`)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end('{"ok":true}')
        })
    })
    const backendUrl = await listen(backend)
    const providers = [tmis, acme]
    const gateway = createServer(
        createGatewayHandler({ backendUrl, providers, allowAdmin: true })
    )
    const faults = createServer(createFaultHandler(providers))
    const url = await listen(gateway)
    const faultUrl = await listen(faults)
    const token = (provider: Provider, secret = provider.clientSecret) =>
        fetch(`${url}${provider.tokenPath}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_id: provider.clientId,
                client_secret: secret,
            }),
        })
    try {
        const capabilities = await (
            await fetch(`${url}/__pwt/capabilities`)
        ).json()
        expect(capabilities.providers).toEqual(['tmis', 'acme'])

        const issued = await token(acme)
        expect(issued.status).toBe(200)
        expect(await issued.json()).toMatchObject({
            access_token: 'mock-acme-token',
            scope: 'ACME_Scope',
        })
        // A provider's credentials open only that provider's token endpoint.
        expect((await token(acme, tmis.clientSecret)).status).toBe(501)
        expect((await token(tmis, acme.clientSecret)).status).toBe(501)

        const credentials = (provider: Provider | undefined, secret: string) =>
            fetch(`${url}/__pwt/credentials`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...(provider ? { provider: provider.id } : {}),
                    clientId: provider?.clientId ?? tmis.clientId,
                    clientSecret: secret,
                }),
            })
        expect((await credentials(acme, acme.clientSecret)).status).toBe(200)
        expect((await credentials(acme, tmis.clientSecret)).status).toBe(409)
        expect((await credentials(undefined, tmis.clientSecret)).status).toBe(
            200
        )
        const unknown = await fetch(`${url}/__pwt/credentials`, {
            method: 'POST',
            body: JSON.stringify({
                provider: 'nobody',
                clientId: 'x',
                clientSecret: 'y',
            }),
        })
        expect(unknown.status).toBe(404)

        const business = await fetch(`${url}/acme-lookup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ vin: 'PWT12345678901234' }),
        })
        expect(business.status).toBe(200)
        // Every provider's secret is refused in a business body, not just its own.
        const leaking = await fetch(`${url}/acme-lookup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ note: tmis.clientSecret }),
        })
        expect(leaking.status).toBe(400)

        for (const provider of providers) {
            const refused = await fetch(
                `${faultUrl}${provider.faultTokenPath}`,
                {
                    method: 'POST',
                }
            )
            expect(refused.status, provider.id).toBe(401)
        }
        const other = await fetch(`${faultUrl}/acme-token`, { method: 'POST' })
        expect(other.status).toBe(501)

        const journal = recorded.join('\n')
        expect(journal).not.toContain(acme.clientSecret)
        expect(journal).not.toContain(tmis.clientSecret)
        expect(journal).not.toContain(acme.accessToken)
    } finally {
        await close(faults)
        await close(gateway)
        await close(backend)
    }
})
