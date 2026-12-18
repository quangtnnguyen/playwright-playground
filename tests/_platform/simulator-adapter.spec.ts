import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import path from 'path'
import { test, expect } from '@fixtures'
import {
    ProviderSimulator,
    toWireMockResponse,
} from '@simulator/provider-simulator'
import { JSON_TOKEN_MAPPING_ID } from '@simulator/tmis/defaults'
import {
    agreement,
    dropped,
    exact,
    found,
    jsonNull,
    quote,
    raw,
    slow,
} from '@simulator/tmis/replies'
import { emptySearch, scenarioFor } from '@simulator/tmis/scenarios'

const { createGatewayHandler } = require(
    path.resolve('simulator', 'gateway.cjs')
)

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

test('default mappings are incomplete when JSON token authentication is missing', async () => {
    let jsonTokenAvailable = false
    const server = createServer((req, res) => {
        if (req.url === '/__pwt/capabilities') {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ gateway: 'pwt-secure-gateway-v1' }))
            return
        }
        res.writeHead(
            req.url?.endsWith(JSON_TOKEN_MAPPING_ID) && !jsonTokenAvailable
                ? 404
                : 200
        )
        res.end()
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        expect(await simulator.hasDefaults()).toBe(false)
        jsonTokenAvailable = true
        expect(await simulator.hasDefaults()).toBe(true)
    } finally {
        await close(server)
    }
})

test('legacy simulator is rejected before mock credentials are sent', async () => {
    const calls: string[] = []
    const server = createServer((req, res) => {
        calls.push(`${req.method} ${req.url}`)
        res.writeHead(404)
        res.end()
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(
            url,
            'fake-client',
            'fake-secret'
        )
        await expect(simulator.ensureDefaults()).rejects.toThrow(
            'Secure simulator gateway is required'
        )
        expect(calls).toEqual(['GET /__pwt/capabilities'])
    } finally {
        await close(server)
    }
})

test('mismatched simulator credentials are refused before changing mappings', async () => {
    const calls: string[] = []
    const server = createServer((req, res) => {
        calls.push(`${req.method} ${req.url}`)
        if (req.url === '/__pwt/capabilities') {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ gateway: 'pwt-secure-gateway-v1' }))
            return
        }
        res.writeHead(409)
        res.end()
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(
            url,
            'fake-client',
            'fake-secret'
        )
        await expect(simulator.ensureDefaults()).rejects.toThrow(
            'Simulator credentials do not match the running gateway'
        )
        expect(calls).toEqual([
            'GET /__pwt/capabilities',
            'POST /__pwt/credentials',
        ])
    } finally {
        await close(server)
    }
})

test('concurrent runs with different credentials cannot replace shared defaults', async () => {
    const imports: string[] = []
    const backend = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            if (req.url === '/__admin/mappings/import') imports.push(body)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end('{}')
        })
    })
    const backendUrl = await listen(backend)
    const gateway = createServer(
        createGatewayHandler({
            backendUrl,
            clientId: 'fake-client',
            clientSecret: 'shared-fake-secret',
            allowAdmin: true,
        })
    )
    const url = await listen(gateway)
    try {
        const valid = new ProviderSimulator(
            url,
            'fake-client',
            'shared-fake-secret'
        )
        const invalid = new ProviderSimulator(
            url,
            'fake-client',
            'other-fake-secret'
        )
        const results = await Promise.allSettled([
            valid.ensureDefaults(),
            invalid.ensureDefaults(),
        ])
        expect(results[0].status).toBe('fulfilled')
        expect(results[1].status).toBe('rejected')
        if (results[1].status === 'rejected') {
            expect(results[1].reason.message).toBe(
                'Simulator credentials do not match the running gateway'
            )
        }
        expect(imports).toHaveLength(1)
        expect(imports[0]).not.toContain('shared-fake-secret')
        expect(imports[0]).not.toContain('other-fake-secret')
    } finally {
        await close(gateway)
        await close(backend)
    }
})

test('simulator credentials are never sent to a remote admin endpoint', async () => {
    const simulator = new ProviderSimulator(
        'https://example.invalid',
        'fake-client',
        'fake-secret'
    )
    await expect(simulator.ensureDefaults()).rejects.toThrow(
        'Simulator admin URL must be loopback'
    )
})

test('failed registration rolls back only its own mapping', async () => {
    const calls: string[] = []
    const server = createServer((req, res) => {
        calls.push(`${req.method} ${req.url}`)
        if (req.method === 'POST' && req.url === '/__admin/mappings') {
            res.writeHead(503)
            res.end('fake-secret-response')
        } else {
            res.writeHead(404)
            res.end()
        }
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        await expect(
            simulator.register(emptySearch('PWT12345678901234'))
        ).rejects.toThrow(/^Simulator register mapping failed \(503\)$/)
        expect(calls).toHaveLength(2)
        expect(calls[0]).toBe('POST /__admin/mappings')
        expect(calls[1]).toMatch(/^DELETE \/__admin\/mappings\/[0-9a-f-]+$/)
    } finally {
        await close(server)
    }
})

test('scenario release attempts all owned cleanup and remains retryable', async () => {
    const deletes: string[] = []
    let removes = 0
    let failOnce = true
    const server = createServer((req, res) => {
        if (req.method === 'POST' && req.url === '/__admin/mappings') {
            let body = ''
            req.on('data', (chunk) => (body += chunk))
            req.on('end', () => {
                res.writeHead(201, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ id: JSON.parse(body).id }))
            })
        } else if (req.method === 'DELETE') {
            deletes.push(req.url ?? '')
            if (failOnce) {
                failOnce = false
                res.writeHead(503)
            } else {
                res.writeHead(204)
            }
            res.end()
        } else if (req.url === '/__admin/requests/remove') {
            removes++
            res.writeHead(200)
            res.end('{}')
        } else {
            res.writeHead(404)
            res.end()
        }
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const scenario = await simulator.register(
            scenarioFor('PWT12345678901234')
        )
        expect(scenario.stubIds).toHaveLength(3)
        await expect(simulator.release(scenario)).rejects.toThrow(
            'Simulator scenario cleanup failed'
        )
        expect(deletes).toHaveLength(3)
        expect(removes).toBe(1)
        await simulator.release(scenario)
        expect(deletes).toHaveLength(6)
        expect(removes).toBe(2)
    } finally {
        await close(server)
    }
})

test('routing probes register, observe, and clean up only their own marker', async () => {
    const calls: Array<{ method: string; url: string; body: string }> = []
    const marker = '12345678-1234-4234-8234-123456789abc'
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            calls.push({ method: req.method ?? '', url: req.url ?? '', body })
            if (req.method === 'POST' && req.url === '/__admin/mappings') {
                res.writeHead(201, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ id: JSON.parse(body).id }))
            } else if (req.url === '/__admin/requests/find') {
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ requests: [{ id: 'one' }] }))
            } else {
                res.writeHead(200)
                res.end('{}')
            }
        })
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const probe = await simulator.registerRoutingProbe(marker)
        expect(await simulator.routingProbeCalls(probe)).toBe(1)
        await simulator.releaseRoutingProbe(probe)
        const mapping = JSON.parse(calls[0].body)
        expect(mapping.request).toMatchObject({
            method: 'GET',
            urlPath: '/tmis-search',
            queryParameters: { pwtRouteProbe: { equalTo: marker } },
        })
        expect(mapping.response.jsonBody).toEqual({ routeProbe: marker })
        const find = JSON.parse(
            calls.find((call) => call.url === '/__admin/requests/find')!.body
        )
        const remove = JSON.parse(
            calls.find((call) => call.url === '/__admin/requests/remove')!.body
        )
        expect(remove).toEqual(find)
        expect(remove.queryParameters.pwtRouteProbe.equalTo).toBe(marker)
        await expect(simulator.releaseRoutingProbe(probe)).rejects.toThrow(
            'Routing probe is not owned'
        )
        await expect(
            simulator.releaseRoutingProbe({
                marker,
                stubId: undefined as unknown as string,
            })
        ).rejects.toThrow('Routing probe is not owned')
    } finally {
        await close(server)
    }
})

test('routing probe cleanup attempts the journal after a mapping failure', async () => {
    let removes = 0
    let fail = true
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            if (req.method === 'POST' && req.url === '/__admin/mappings') {
                res.writeHead(201, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ id: JSON.parse(body).id }))
            } else if (req.method === 'DELETE') {
                res.writeHead(fail ? 503 : 204)
                res.end()
            } else if (req.url === '/__admin/requests/remove') {
                removes++
                res.writeHead(200)
                res.end('{}')
            } else {
                res.writeHead(404)
                res.end()
            }
        })
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const probe = await simulator.registerRoutingProbe(
            '12345678-1234-4234-8234-123456789abc'
        )
        await expect(simulator.releaseRoutingProbe(probe)).rejects.toThrow(
            'Routing probe cleanup failed'
        )
        expect(removes).toBe(1)
        fail = false
        await simulator.releaseRoutingProbe(probe)
        expect(removes).toBe(2)
    } finally {
        await close(server)
    }
})

test('concurrent registration cannot overwrite an owned routing probe', async () => {
    let registrations = 0
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            if (req.method === 'POST' && req.url === '/__admin/mappings') {
                registrations++
                res.writeHead(201, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ id: JSON.parse(body).id }))
            } else {
                res.writeHead(200)
                res.end('{}')
            }
        })
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const marker = '12345678-1234-4234-8234-123456789abc'
        const first = simulator.registerRoutingProbe(marker)
        await expect(simulator.registerRoutingProbe(marker)).rejects.toThrow(
            'Routing probe is already registered'
        )
        const probe = await first
        expect(registrations).toBe(1)
        await simulator.releaseRoutingProbe(probe)
    } finally {
        await close(server)
    }
})

test('recorded calls redact secrets while retaining correlation evidence', async () => {
    const server = createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
            JSON.stringify({
                requests: [
                    {
                        url: '/tmis-search',
                        body: JSON.stringify({
                            vin: 'PWT12345678901234',
                            client_secret: 'hidden',
                        }),
                        headers: {
                            Authorization: 'Bearer hidden',
                            'X-Correlation-ID': 'correlation',
                            'X-Pwt-Authorization-Present': 'true',
                        },
                        loggedDateString: '2026-12-17T12:00:00Z',
                    },
                ],
            })
        )
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const calls = await simulator.calls('PWT12345678901234')
        expect(calls).toHaveLength(1)
        expect(calls[0].headers).toEqual({ 'x-correlation-id': 'correlation' })
        expect(calls[0].authorizationPresent).toBe(true)
        expect(calls[0].body).toMatchObject({ client_secret: '[redacted]' })
        await expect(
            simulator.release({ vin: 'PWT12345678901234', stubIds: [] })
        ).rejects.toThrow('Scenario mappings are not owned by this adapter')
    } finally {
        await close(server)
    }
})

test('each reply kind becomes the expected WireMock response', () => {
    const vin = 'PWT12345678901234'
    const search = toWireMockResponse(found(agreement()), vin)
    expect(search).toMatchObject({
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    })
    expect(search).not.toHaveProperty('transformers')
    expect(
        JSON.parse(search.body as string).agreementsSearchResponses[0]
    ).toMatchObject({ vehicle: { vin } })

    const quoted = toWireMockResponse(
        quote({ totalCustomerRefund: exact('0.50') }),
        vin
    )
    expect(quoted.transformers).toEqual(['response-template'])
    expect(quoted.body).toContain('"refundPercentage":25.0')
    expect(quoted.body).toContain('"totalCustomerRefund":0.50')
    expect(quoted.body).toContain(
        `"agreementNumber":"{{jsonPath request.body '$.agreementCancelQuoteRequests[0].agreementNumber'}}"`
    )
    expect(quoted.body).toContain(
        `"cancelDate":"{{jsonPath request.body '$.agreementCancelQuoteRequests[0].cancelDate'}}"`
    )

    expect(toWireMockResponse(jsonNull(), vin)).toEqual({
        status: 200,
        body: 'null',
        headers: { 'Content-Type': 'application/json' },
    })
    expect(
        toWireMockResponse(raw('<html>not json</html>', 200, 'text/html'), vin)
    ).toEqual({
        status: 200,
        body: '<html>not json</html>',
        headers: { 'Content-Type': 'text/html' },
    })
    expect(toWireMockResponse(raw(''), vin)).toMatchObject({ body: '' })
    expect(toWireMockResponse(dropped(), vin)).toEqual({
        status: 200,
        headers: { 'X-Pwt-Fault': 'drop' },
    })
    expect(
        toWireMockResponse(slow(9000, found(agreement())), vin)
    ).toMatchObject({ fixedDelayMilliseconds: 9000 })
})

test('registration blocks delays the gateway cannot honour before creating mappings', async () => {
    let capabilities: object = { gateway: 'pwt-secure-gateway-v1' }
    let mappings = 0
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            if (req.url === '/__pwt/capabilities') {
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify(capabilities))
                return
            }
            if (req.method === 'POST' && req.url === '/__admin/mappings') {
                mappings++
                res.writeHead(201, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ id: JSON.parse(body).id }))
                return
            }
            res.writeHead(200)
            res.end('{}')
        })
    })
    const url = await listen(server)
    try {
        const simulator = new ProviderSimulator(url)
        const delayed = (vin: string) =>
            scenarioFor(vin, { quote: slow(11_500, quote()) })
        await expect(
            simulator.register(delayed('PWT12345678901234'))
        ).rejects.toThrow(
            'blocked by prerequisite P5: gateway does not support delays'
        )
        capabilities = { gateway: 'pwt-secure-gateway-v1', maxDelayMs: 10_000 }
        await expect(
            simulator.register(delayed('PWT12345678901235'))
        ).rejects.toThrow(
            'blocked by prerequisite P5: delay above gateway maxDelayMs'
        )
        expect(mappings).toBe(0)
        capabilities = { gateway: 'pwt-secure-gateway-v1', maxDelayMs: 55_000 }
        const registered = await simulator.register(
            delayed('PWT12345678901236')
        )
        expect(registered.stubIds).toHaveLength(3)
        const tracked = await simulator.track('PWT12345678901237')
        expect(tracked.stubIds).toEqual([])
        await simulator.release(tracked)
    } finally {
        await close(server)
    }
})
