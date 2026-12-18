import { createServer, type RequestListener, type Server } from 'http'
import type { AddressInfo } from 'net'
import path from 'path'
import { test, expect } from '@fixtures'

const { createGatewayHandler, createFaultHandler, MAX_DELAY_MS } = require(
    path.resolve('simulator', 'gateway.cjs')
) as {
    createGatewayHandler(options: {
        backendUrl: string
        clientId: string
        clientSecret: string
        allowAdmin: boolean
    }): RequestListener
    createFaultHandler(): RequestListener
    MAX_DELAY_MS: number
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
