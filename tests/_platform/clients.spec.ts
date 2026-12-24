import type { APIRequestContext, APIResponse } from '@playwright/test'
import { test, expect } from '@fixtures'
import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, rmdirSync, unlinkSync } from 'fs'
import path from 'path'
import { runInNewContext } from 'vm'
import { settings } from '@config'
import { local } from '@config/environments/local'
import { renderMongoScript } from '@shared/cleanup/mongo-script'
import { assertProblemStatus } from '@shared/assertions'
import { routingControlReached } from '@shared/preflight/routing-control'
import { readEvents } from '@shared/tracking/resource-tracker'
import {
    createApiConfig,
    createApiVersion,
    createIntegrator,
    createMapperConfig,
    createMapperSnapshot,
    createProvider,
    createProviderEndpoint,
    deleteIntegrator,
    deleteMapperConfig,
    deleteProviderEndpoint,
    hasProviderEndpoint,
    getProviders,
    onboardProvider,
} from '@products/uap-standard-proxy/api'
import {
    createTransformer,
    deleteTransformer,
    getTransformers,
} from '@products/transformer/api'
import {
    assertCancellationError,
    getLocalConfig,
    postCancellation,
} from '@products/contracts-routing/api'

test('cancellation errors are a list of coded entries, or null', () => {
    const entry = (errorDescription: string, errorCode = '400') => ({
        errorCode,
        errorDescription,
    })
    const check = (
        errors: unknown,
        expected: string[] | Record<string, string[]>,
        title = 'General.Validation'
    ) =>
        assertCancellationError(
            { type: 'about:blank', title, status: 400, detail: null, errors },
            { status: 400, errors: expected }
        )
    const city = "'dealer.city': Input should be a valid string"
    const list = [entry("'customer' is required."), entry(city)]
    expect(() => check(list, ['customer', 'dealer.city'])).not.toThrow()
    expect(() => check(list, { 'dealer.city': [city] })).not.toThrow()
    expect(() => check(null, [], 'Provider.NotFound')).not.toThrow()
    expect(() => check(list, ['dealer'])).toThrow()
    expect(() => check(list, { customer: ['other'] })).toThrow()
    expect(() => check({ customer: ['old shape'] }, ['customer'])).toThrow()
    expect(() => check([], [])).toThrow()
    expect(() => check([entry(city, '422')], ['dealer.city'])).toThrow()
    expect(() => check(list, [], 'Provider.NotFound')).toThrow()
})

test('typed mutations refuse data changes before issuing requests', async () => {
    let requests = 0
    const context = {
        post: () => {
            requests++
        },
        delete: () => {
            requests++
        },
    } as unknown as APIRequestContext
    const previous = settings.environment.allowsDataChanges
    settings.environment.allowsDataChanges = false
    try {
        const calls = [
            () => createProvider(context, {} as never),
            () => createIntegrator(context, {} as never),
            () => createApiConfig(context, {} as never),
            () => createApiVersion(context, 'id', {} as never),
            () => createProviderEndpoint(context, 'id', 'id', {} as never),
            () => createMapperConfig(context, {} as never),
            () => createMapperSnapshot(context, 'id', {} as never),
            () => onboardProvider(context, {} as never),
            () => deleteIntegrator(context, 'id'),
            () => createTransformer(context, {} as never),
            () => deleteTransformer(context, 'id'),
            () => postCancellation(context, {} as never, 'correlation'),
        ]
        for (const call of calls) {
            await expect(call()).rejects.toThrow(
                'Data changes are not allowed in local'
            )
        }
        expect(requests).toBe(0)
    } finally {
        settings.environment.allowsDataChanges = previous
    }
})

test('typed client failures do not expose upstream response bodies', async () => {
    let bodyReads = 0
    const response = {
        ok: () => false,
        status: () => 500,
        text: async () => {
            bodyReads++
            return 'sensitive-fake-upstream-body'
        },
    }
    const context = {
        get: async () => response,
        post: async () => response,
        delete: async () => response,
    } as unknown as APIRequestContext
    for (const [operation, call] of [
        ['getProviders', () => getProviders(context)],
        ['createIntegrator', () => createIntegrator(context, {} as never)],
        ['deleteIntegrator', () => deleteIntegrator(context, 'test-id')],
        ['getTransformers', () => getTransformers(context)],
        ['createTransformer', () => createTransformer(context, {} as never)],
    ] as const) {
        await expect(call()).rejects.toThrow(`${operation} failed (500)`)
    }
    expect(bodyReads).toBe(0)
})

test('provider endpoint lookup detects present and absent nested endpoints', () => {
    const groups = [
        { providerApiEndpoints: [{ id: 'endpoint-a' }, { id: 'endpoint-b' }] },
        { providerApiEndpoints: [{ id: 'endpoint-c' }] },
    ]
    expect(hasProviderEndpoint(groups, 'endpoint-b')).toBe(true)
    expect(hasProviderEndpoint(groups, 'missing')).toBe(false)
    expect(() =>
        hasProviderEndpoint([{ id: 'endpoint-b' }], 'endpoint-b')
    ).toThrow('Invalid provider endpoint group')
})

test('a 404 body does not conceal an incorrect HTTP status', async () => {
    const response = {
        status: () => 200,
        url: () => 'http://localhost/proxy',
        json: async () => ({ status: 404 }),
    } as unknown as APIResponse
    expect((await response.json()).status).toBe(404)
    await expect(assertProblemStatus(response, 404)).rejects.toThrow(
        'Expected 404 but got 200'
    )
    const correct = {
        ...response,
        status: () => 404,
    } as APIResponse
    await expect(assertProblemStatus(correct, 404)).resolves.toEqual({
        status: 404,
    })
})

test('routing control requires the unique simulator reply and journal entry', async () => {
    const probe = {
        marker: '12345678-1234-4234-8234-123456789abc',
        stubId: '22345678-1234-4234-8234-123456789abc',
    }
    let status = 200
    let marker = probe.marker
    let calls = 1
    const context = {
        get: async () => ({
            status: () => status,
            json: async () => ({ routeProbe: marker }),
        }),
    } as unknown as APIRequestContext
    const simulator = { routingProbeCalls: async () => calls }
    const check = () =>
        routingControlReached(context, '/route', 'provider', simulator, probe)
    expect(await check()).toBe(true)
    status = 404
    expect(await check()).toBe(false)
    status = 200
    marker = 'other'
    expect(await check()).toBe(false)
    marker = probe.marker
    calls = 0
    expect(await check()).toBe(false)
})

test('typed cleanup exposes the response for exact setup assertions', async () => {
    const response = { ok: () => true, status: () => 200 }
    const context = {
        delete: async () => response,
    } as unknown as APIRequestContext
    const id = '1'.repeat(24)
    await expect(deleteMapperConfig(context, id)).resolves.toBe(response)
    await expect(deleteProviderEndpoint(context, id, id, id)).resolves.toBe(
        response
    )
})

test('onboarding tracks endpoints and mappers under an existing API', async () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    settings.runId = runId
    const id = (value: string) => value.padStart(24, '0')
    let providerReads = 0
    const response = (body: unknown) => ({
        ok: () => true,
        status: () => 200,
        json: async () => body,
    })
    const context = {
        get: async (url: string) => {
            if (url.endsWith('/providers')) {
                providerReads++
                return response(
                    providerReads === 1
                        ? []
                        : [{ id: id('1'), name: 'provider', proxyCode: 'code' }]
                )
            }
            return response([{ id: id('4'), mapperConfigId: id('3') }])
        },
        post: async () =>
            response({
                providerProxyCode: 'code',
                apiEndpoints: [
                    { providerApiEndpointId: id('2'), mapperConfigId: id('3') },
                ],
            }),
    } as unknown as APIRequestContext
    try {
        await onboardProvider(context, {
            provider: { name: 'provider', description: '', proxyCode: 'code' },
            onboardingApiEndpoints: [
                {
                    providerApiEndpoint: {
                        apiId: id('5'),
                        apiVersionId: id('6'),
                    },
                },
            ],
        })
        const events = readEvents(runId)
        expect(events.map((event) => event.type)).toEqual([
            'provider',
            'provider-endpoint',
            'mapper-config',
            'mapper-snapshot',
        ])
        expect(events[1].parent).toEqual({ type: 'api-config', id: id('5') })
        const script = renderMongoScript(
            'uap-standard-proxy',
            'local',
            runId,
            local.cleanupTargets['uap-standard-proxy']!,
            events
        )
        expect(script).toContain('apiVersions.$[version].providerApiEndpoints')
    } finally {
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('onboarding resolves reordered endpoints to their actual API parents', async () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    settings.runId = runId
    const id = (value: string) => value.padStart(24, '0')
    const response = (body: unknown) => ({
        ok: () => true,
        status: () => 200,
        json: async () => body,
    })
    const context = {
        get: async (url: string) => {
            if (url.includes('/api-configs/provider-endpoints')) {
                const apiId = new URL(url, 'http://localhost').searchParams.get(
                    'apiId'
                )
                return response([
                    {
                        providerApiEndpoints: [
                            { id: apiId === id('1') ? id('4') : id('3') },
                        ],
                    },
                ])
            }
            return response([])
        },
        post: async () =>
            response({
                providerProxyCode: null,
                apiEndpoints: [
                    { providerApiEndpointId: id('3') },
                    { providerApiEndpointId: id('4') },
                ],
            }),
    } as unknown as APIRequestContext
    try {
        await onboardProvider(context, {
            onboardingApiEndpoints: [
                {
                    providerApiEndpoint: {
                        apiId: id('1'),
                        apiVersionId: id('7'),
                    },
                },
                {
                    providerApiEndpoint: {
                        apiId: id('2'),
                        apiVersionId: id('8'),
                    },
                },
            ],
        })
        const events = readEvents(runId)
        const parents = Object.fromEntries(
            events.map((event) => [event.id, event.parent?.id])
        )
        expect(parents).toEqual({ [id('3')]: id('2'), [id('4')]: id('1') })
        const script = renderMongoScript(
            'uap-standard-proxy',
            'local',
            runId,
            local.cleanupTargets['uap-standard-proxy']!,
            events
        )
        const updates: Array<{ parent: string; endpoints: string[] }> = []
        runInNewContext(script, {
            ObjectId: (value: string) => value,
            db: {
                getSiblingDB: () => ({
                    getCollection: () => ({
                        updateOne: (filter: any, update: any) => {
                            updates.push({
                                parent: filter._id,
                                endpoints:
                                    update.$pull[
                                        'apiVersions.$[version].providerApiEndpoints'
                                    ]._id.$in,
                            })
                        },
                    }),
                }),
            },
        })
        expect(updates).toEqual(
            expect.arrayContaining([
                { parent: id('1'), endpoints: [id('4')] },
                { parent: id('2'), endpoints: [id('3')] },
            ])
        )
    } finally {
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('onboarding records known resources despite later lookup failures', async () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    settings.runId = runId
    const id = (value: string) => value.padStart(24, '0')
    const response = (body: unknown, status = 200) => ({
        ok: () => status === 200,
        status: () => status,
        json: async () => body,
    })
    let providerReads = 0
    const context = {
        get: async (url: string) => {
            if (url.endsWith('/providers')) {
                providerReads++
                return response([], providerReads === 1 ? 200 : 503)
            }
            if (url.includes(id('5'))) return response([], 503)
            return response([{ id: id('7') }])
        },
        post: async () =>
            response({
                providerProxyCode: 'code',
                apiEndpoints: [
                    { providerApiEndpointId: id('3'), mapperConfigId: id('5') },
                    { providerApiEndpointId: id('4'), mapperConfigId: id('6') },
                ],
            }),
    } as unknown as APIRequestContext
    try {
        await expect(
            onboardProvider(context, {
                provider: {
                    name: 'provider',
                    description: '',
                    proxyCode: 'code',
                },
                onboardingApiEndpoints: [
                    {
                        providerApiEndpoint: {
                            apiId: id('1'),
                            apiVersionId: id('2'),
                        },
                    },
                    {
                        providerApiEndpoint: {
                            apiId: id('1'),
                            apiVersionId: id('2'),
                        },
                    },
                ],
            })
        ).rejects.toThrow('onboardProvider')
        const events = readEvents(runId)
        expect(events.map((event) => event.id).sort()).toEqual(
            [id('3'), id('4'), id('5'), id('6'), id('7')].sort()
        )
        const script = renderMongoScript(
            'uap-standard-proxy',
            'local',
            runId,
            local.cleanupTargets['uap-standard-proxy']!,
            events
        )
        expect(script).toContain(`ObjectId("${id('5')}")`)
        expect(script).toContain(`ObjectId("${id('6')}")`)
    } finally {
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('onboarding records bounded parent candidates when lookup fails', async () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    settings.runId = runId
    const id = (value: string) => value.padStart(24, '0')
    const response = (body: unknown, status = 200) => ({
        ok: () => status === 200,
        status: () => status,
        json: async () => body,
    })
    const context = {
        get: async (url: string) =>
            url.includes('/api-configs/provider-endpoints')
                ? response([], 503)
                : response([]),
        post: async () =>
            response({
                providerProxyCode: null,
                apiEndpoints: [
                    { providerApiEndpointId: id('3'), mapperConfigId: id('5') },
                    { providerApiEndpointId: id('4') },
                ],
            }),
    } as unknown as APIRequestContext
    try {
        const onboarding = onboardProvider(context, {
            onboardingApiEndpoints: [
                {
                    providerApiEndpoint: {
                        apiId: id('1'),
                        apiVersionId: id('7'),
                    },
                },
                {
                    providerApiEndpoint: {
                        apiId: id('2'),
                        apiVersionId: id('8'),
                    },
                },
            ],
        })
        await expect(onboarding).rejects.toThrow(
            'endpoint parent lookup failed'
        )
        await expect(onboarding).rejects.toThrow(
            `endpoint ${id('3')} has unresolved parent among ${id('1')}, ${id('2')}`
        )
        const events = readEvents(runId)
        expect(events.map((event) => [event.type, event.id])).toEqual([
            ['provider-endpoint', id('3')],
            ['mapper-config', id('5')],
            ['provider-endpoint', id('4')],
        ])
        for (const endpoint of events.filter(
            (event) => event.type === 'provider-endpoint'
        )) {
            expect(endpoint.parent).toBeUndefined()
            expect(endpoint.parentCandidates).toEqual([
                { type: 'api-config', id: id('1'), versionId: id('7') },
                { type: 'api-config', id: id('2'), versionId: id('8') },
            ])
        }
    } finally {
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('onboarding refuses to attribute a pre-existing provider to the run', async () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    settings.runId = runId
    const id = (value: string) => value.padStart(24, '0')
    const response = (body: unknown) => ({
        ok: () => true,
        status: () => 200,
        json: async () => body,
    })
    const context = {
        get: async () =>
            response([{ id: id('1'), name: 'provider', proxyCode: 'code' }]),
        post: async () =>
            response({
                providerProxyCode: 'code',
                apiEndpoints: [{ providerApiEndpointId: id('2') }],
            }),
    } as unknown as APIRequestContext
    try {
        await expect(
            onboardProvider(context, {
                provider: {
                    name: 'provider',
                    description: '',
                    proxyCode: 'code',
                },
                onboardingApiEndpoints: [
                    {
                        providerApiEndpoint: {
                            apiId: id('3'),
                            apiVersionId: id('4'),
                        },
                    },
                ],
            })
        ).rejects.toThrow('created provider lookup failed')
        expect(
            readEvents(runId).map((event) => [event.type, event.id])
        ).toEqual([['provider-endpoint', id('2')]])
    } finally {
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('typed smoke reads require the exact 200 contract', async () => {
    const response = { status: () => 201, ok: () => true, text: async () => '' }
    const context = {
        get: async () => response,
    } as unknown as APIRequestContext
    await expect(getProviders(context)).rejects.toThrow(
        'getProviders failed (201)'
    )
    await expect(getTransformers(context)).rejects.toThrow(
        'getTransformers failed (201)'
    )
    await expect(getLocalConfig(context)).rejects.toThrow(
        'getLocalConfig failed (201)'
    )
})
