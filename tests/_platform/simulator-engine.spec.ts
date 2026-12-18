import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { test, expect } from '@fixtures'
import { fallbackMapping, tokenMappings } from '@simulator/defaults'
import {
    SimulatorEngine,
    type ProviderProfile,
    type MappingSpec,
} from '@simulator/engine'
import type { ProviderRoute } from '@simulator/provider-routes'
import { PROFILES, createSimulator } from '@simulator/registry'
import { syntheticVin } from '@shared/ids'

/** A made-up second provider: the engine must serve it without knowing TMIS. */
const route: ProviderRoute = {
    id: 'acme',
    envPrefix: 'ACME',
    businessRoutes: ['/acme-lookup'],
    tokenPath: '/acme-token',
    faultTokenPath: '/acme-token-fault',
    accessToken: 'mock-acme-token',
    tokenScope: 'ACME_Scope',
}
const TOKEN_IDS = {
    form: 'c0020000-0000-4000-8000-000000000001',
    json: 'c0020000-0000-4000-8000-000000000003',
}

interface AcmeScenario {
    vin: string
    replies: Array<{ status: number }>
}
interface AcmeCall {
    kind: 'lookup'
    vin: string
    authorizationPresent: boolean
    loggedAt: string
}

const acmeProfile: ProviderProfile<AcmeScenario, AcmeCall> = {
    route,
    defaultMappings: () => [
        ...tokenMappings(route, TOKEN_IDS),
        fallbackMapping(),
    ],
    defaultMappingIds: [TOKEN_IDS.form, TOKEN_IDS.json],
    mappings: (scenario): MappingSpec[] =>
        scenario.replies.map((reply, index) => ({
            request: {
                method: 'POST',
                urlPath: '/acme-lookup',
                bodyPatterns: [
                    { matchesJsonPath: `$[?(@.vin == '${scenario.vin}')]` },
                    { matchesJsonPath: `$[?(@.page == ${index})]` },
                ],
            },
            response: { status: reply.status },
        })),
    delays: () => [],
    journalPattern: (vin) => ({
        method: 'POST',
        urlPath: '/acme-lookup',
        bodyPatterns: [{ matchesJsonPath: `$[?(@.vin == '${vin}')]` }],
    }),
    toCall: (entry) =>
        entry.url === '/acme-lookup'
            ? {
                  kind: 'lookup',
                  vin: (entry.body as { vin: string }).vin,
                  authorizationPresent: entry.authorizationPresent,
                  loggedAt: entry.loggedAt,
              }
            : undefined,
}

interface Seen {
    method?: string
    url?: string
    body: string
}

async function fakeAdmin(
    options: { failMappingAt?: number; journal?: object[] } = {}
): Promise<{ url: string; seen: Seen[]; server: Server }> {
    const seen: Seen[] = []
    let mappings = 0
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
            seen.push({ method: req.method, url: req.url, body })
            const send = (status: number, value: unknown = {}) => {
                res.writeHead(status, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify(value))
            }
            if (req.url === '/__pwt/capabilities')
                return send(200, { gateway: 'pwt-secure-gateway-v1' })
            if (req.url === '/__admin/mappings' && req.method === 'POST') {
                mappings += 1
                if (mappings === options.failMappingAt) return send(500)
                return send(201, { id: JSON.parse(body).id })
            }
            if (req.url === '/__admin/requests/find')
                return send(200, { requests: options.journal ?? [] })
            if (
                req.url?.startsWith('/__admin/mappings/') &&
                req.method === 'GET'
            )
                return send(200)
            send(200)
        })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        seen,
        server,
    }
}

const engineFor = (adminUrl: string) =>
    new SimulatorEngine(acmeProfile, {
        adminUrl,
        clientId: 'acme-client',
        clientSecret: 'acme-fake-secret',
        capability: 'pwt-secure-gateway-v1',
    })

test('a second provider profile runs on the shared engine: defaults, scenario, journal, release', async () => {
    const vin = syntheticVin()
    const admin = await fakeAdmin({
        journal: [
            {
                url: '/acme-lookup',
                body: JSON.stringify({ vin, page: 0 }),
                headers: {
                    Authorization: 'Bearer secret',
                    'X-Pwt-Authorization-Present': 'true',
                    'X-Trace': 'abc',
                },
                loggedDateString: '2026-01-01T00:00:01.000Z',
            },
            { url: '/acme-other', body: '{}', headers: {} },
        ],
    })
    try {
        const engine = engineFor(admin.url)
        await engine.ensureDefaults()
        const credentials = admin.seen.find(
            (r) => r.url === '/__pwt/credentials'
        )
        expect(JSON.parse(credentials!.body)).toEqual({
            provider: 'acme',
            clientId: 'acme-client',
            clientSecret: 'acme-fake-secret',
        })
        const imported = JSON.parse(
            admin.seen.find((r) => r.url === '/__admin/mappings/import')!.body
        ).mappings as Array<{ request: { urlPath?: string } }>
        expect(imported.map((m) => m.request.urlPath ?? 'fallback')).toEqual([
            '/acme-token',
            '/acme-token',
            'fallback',
        ])
        expect(await engine.hasDefaults()).toBe(true)

        const registration = await engine.register({
            vin,
            replies: [{ status: 200 }, { status: 404 }],
        })
        expect(registration.stubIds).toHaveLength(2)
        const calls = await engine.calls(vin)
        expect(calls).toEqual([
            {
                kind: 'lookup',
                vin,
                authorizationPresent: true,
                loggedAt: '2026-01-01T00:00:01.000Z',
            },
        ])
        await engine.release(registration)
        const removed = admin.seen.find(
            (r) => r.url === '/__admin/requests/remove'
        )
        expect(JSON.parse(removed!.body)).toMatchObject({
            urlPath: '/acme-lookup',
        })
        expect(
            admin.seen.filter(
                (r) =>
                    r.method === 'DELETE' &&
                    r.url?.startsWith('/__admin/mappings/')
            )
        ).toHaveLength(2)
    } finally {
        admin.server.close()
    }
})

test('a failed registration on any provider removes the stubs it already created', async () => {
    const admin = await fakeAdmin({ failMappingAt: 2 })
    try {
        const engine = engineFor(admin.url)
        await expect(
            engine.register({
                vin: syntheticVin(),
                replies: [{ status: 200 }, { status: 200 }, { status: 200 }],
            })
        ).rejects.toThrow('register mapping failed (500)')
        expect(admin.seen.filter((r) => r.method === 'DELETE')).toHaveLength(2)
    } finally {
        admin.server.close()
    }
})

test('the engine refuses a VIN that is not a synthetic VIN and a routing probe without a profile hook', async () => {
    const admin = await fakeAdmin()
    try {
        const engine = engineFor(admin.url)
        await expect(engine.calls("X' || true || '")).rejects.toThrow(
            'Invalid synthetic VIN'
        )
        await expect(
            engine.registerRoutingProbe('7b2f1a52-3c4d-4e5f-8a6b-1c2d3e4f5a6b')
        ).rejects.toThrow('Provider acme has no routing probe')
    } finally {
        admin.server.close()
    }
})

test('the registry builds the TMIS engine with the TMIS profile', () => {
    expect(Object.keys(PROFILES)).toEqual(['tmis'])
    expect(createSimulator('tmis')).toBeInstanceOf(SimulatorEngine)
})
