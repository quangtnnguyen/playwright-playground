import { test, expect } from '@fixtures'
import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, readFileSync, rmdirSync, unlinkSync } from 'fs'
import path from 'path'
import { runInNewContext } from 'vm'
import { settings } from '@config'
import { local } from '@config/environments/local'
import { productOf } from '@products/registry'
import { renderMongoScript } from '@shared/cleanup/mongo-script'
import {
    needingCleanup,
    markCleaned,
    readEvents,
    trackResource,
    type ResourceEvent,
} from '@shared/tracking/resource-tracker'

function event(
    type: string,
    id: string,
    overrides: Partial<ResourceEvent> = {}
): ResourceEvent {
    return {
        event: 'created',
        runId: '20261217-120000-abcdef',
        environment: 'local',
        product: 'uap-standard-proxy',
        type,
        id: id.padStart(24, '0'),
        description: 'test resource',
        label: 'tracker',
        testTitle: 'test',
        createdAt: '2026-12-17T12:00:00.000Z',
        ...overrides,
    }
}

test('tracker appends and reduces run-scoped events', () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const dir = path.resolve('.test-runs', runId)
    const file = path.join(dir, 'resources.ndjson')
    mkdirSync(path.dirname(dir), { recursive: true })
    mkdirSync(dir)
    const previous = settings.runId
    const transformerType =
        productOf('transformer.api').cleanup!.types.transformer
    const previousSoftDelete = transformerType.softDeleted
    transformerType.softDeleted = false
    settings.runId = runId
    try {
        const resource = {
            product: 'transformer' as const,
            type: 'transformer',
            id: '1'.padStart(24, '0'),
            description: 'test resource',
        }
        trackResource(resource)
        markCleaned(resource)
        const events = readEvents(runId)
        expect(events.map((item) => item.event)).toEqual(['created', 'cleaned'])
        expect(events.every((item) => item.runId === runId)).toBe(true)
        expect(needingCleanup(events)).toEqual([])
        expect(() => trackResource({ ...resource, id: 'invalid' })).toThrow(
            'Invalid resource ID'
        )
    } finally {
        transformerType.softDeleted = previousSoftDelete
        settings.runId = previous
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(dir)
    }
})

test('reduction keeps soft deletes and removes hard-cleaned resources', () => {
    const provider = event('provider', '1')
    const transformer = event('transformer', '2', { product: 'transformer' })
    const transformerType =
        productOf('transformer.api').cleanup!.types.transformer
    const previousSoftDelete = transformerType.softDeleted
    transformerType.softDeleted = false
    try {
        expect(
            needingCleanup([
                provider,
                { ...provider, event: 'cleaned' },
                transformer,
                { ...transformer, event: 'cleaned' },
            ])
        ).toEqual([provider])
    } finally {
        transformerType.softDeleted = previousSoftDelete
    }
    expect(
        needingCleanup([transformer, { ...transformer, event: 'cleaned' }])
    ).toEqual([transformer])
})

test('only embedded children disappear with a cleaned parent', () => {
    const types = productOf('uap-standard-proxy.config-api').cleanup!.types
    const oldApi = { ...types['api-config'] }
    const oldMapper = { ...types['mapper-config'] }
    types['api-config'].deleteSupported = true
    types['mapper-config'].softDeleted = false
    try {
        const api = event('api-config', '1')
        const endpoint = event('provider-endpoint', '2', {
            parent: { type: 'api-config', id: api.id },
        })
        const mapper = event('mapper-config', '3')
        const snapshot = event('mapper-snapshot', '4', {
            parent: { type: 'mapper-config', id: mapper.id },
        })
        expect(
            needingCleanup([
                api,
                endpoint,
                { ...api, event: 'cleaned' },
                mapper,
                snapshot,
                { ...mapper, event: 'cleaned' },
            ])
        ).toEqual([snapshot])
    } finally {
        types['api-config'] = oldApi
        types['mapper-config'] = oldMapper
    }
})

test('cleanup scripts remove snapshots first and redact secrets', () => {
    const oldSecret = process.env.TRACKER_TEST_SECRET
    const oldShort = process.env.TRACKER_SHORT_SECRET
    process.env.TRACKER_TEST_SECRET = 'example-sensitive-value'
    process.env.TRACKER_SHORT_SECRET = 'q7'
    try {
        const mapper = event('mapper-config', '1', {
            description: 'q7 example-sensitive-value',
        })
        const snapshot = event('mapper-snapshot', '2', {
            parent: { type: 'mapper-config', id: mapper.id },
        })
        const script = renderMongoScript(
            'uap-standard-proxy',
            'local',
            mapper.runId,
            local.cleanupTargets['uap-standard-proxy']!,
            [mapper, snapshot]
        )
        expect(script).not.toContain('example-sensitive-value')
        expect(script).not.toContain('q7')
        expect(script).toContain('[redacted]')
        expect(script).toContain('mapperConfigId: { $in:')
        expect(script.indexOf('"mapperConfigSnapshots"')).toBeLessThan(
            script.indexOf('"mapperConfigs"')
        )
        expect(script).toContain('db.getSiblingDB(DB_NAME)')
    } finally {
        if (oldSecret === undefined) delete process.env.TRACKER_TEST_SECRET
        else process.env.TRACKER_TEST_SECRET = oldSecret
        if (oldShort === undefined) delete process.env.TRACKER_SHORT_SECRET
        else process.env.TRACKER_SHORT_SECRET = oldShort
    }
})

test('tracker redacts short secrets and artifact-sentinel before persistence', () => {
    const runId = `20261217-120000-${randomBytes(3).toString('hex')}`
    const directory = path.resolve('.test-runs', runId)
    const file = path.join(directory, 'resources.ndjson')
    mkdirSync(directory, { recursive: true })
    const previousRun = settings.runId
    const previousShort = process.env.PWT_TRACKER_SHORT_SECRET
    const previousLong = process.env.PWT_TRACKER_LONG_SECRET
    const definition = productOf('transformer.api').cleanup!.types.transformer
    const previousSoftDelete = definition.softDeleted
    settings.runId = runId
    process.env.PWT_TRACKER_SHORT_SECRET = 'q7'
    process.env.PWT_TRACKER_LONG_SECRET = 'artifact-sentinel'
    definition.softDeleted = false
    try {
        const resource = {
            product: 'transformer' as const,
            type: 'transformer',
            id: '1'.repeat(24),
            description: 'q7 artifact-sentinel',
            label: 'q7 artifact-sentinel',
        }
        trackResource(resource)
        markCleaned(resource)
        const persisted = readFileSync(file, 'utf8')
        expect(persisted).not.toContain('q7')
        expect(persisted).not.toContain('artifact-sentinel')
        const events = readEvents(runId)
        const script = renderMongoScript(
            'transformer',
            'local',
            runId,
            local.cleanupTargets.transformer!,
            [events[0]]
        )
        expect(script).not.toContain('q7')
        expect(script).not.toContain('artifact-sentinel')
    } finally {
        settings.runId = previousRun
        definition.softDeleted = previousSoftDelete
        if (previousShort === undefined)
            delete process.env.PWT_TRACKER_SHORT_SECRET
        else process.env.PWT_TRACKER_SHORT_SECRET = previousShort
        if (previousLong === undefined)
            delete process.env.PWT_TRACKER_LONG_SECRET
        else process.env.PWT_TRACKER_LONG_SECRET = previousLong
        if (existsSync(file)) unlinkSync(file)
        rmdirSync(directory)
    }
})

test('cleanup targets embedded children without deleting a pre-existing parent', () => {
    const endpoint = event('provider-endpoint', '2', {
        parent: { type: 'api-config', id: '1'.padStart(24, '0') },
    })
    const script = renderMongoScript(
        'uap-standard-proxy',
        'local',
        endpoint.runId,
        local.cleanupTargets['uap-standard-proxy']!,
        [endpoint]
    )
    expect(script).toContain('apiVersions.$[version].providerApiEndpoints')
    expect(script).toContain(`ObjectId("${endpoint.parent!.id}")`)
    expect(script).toContain(`ObjectId("${endpoint.id}")`)
    expect(script).not.toContain('.deleteMany(')
})

test('unresolved endpoint cleanup validates exact ownership before deleting', () => {
    const endpoint = event('provider-endpoint', '3', {
        parentCandidates: [
            {
                type: 'api-config',
                id: '1'.padStart(24, '0'),
                versionId: '4'.padStart(24, '0'),
            },
            {
                type: 'api-config',
                id: '2'.padStart(24, '0'),
                versionId: '5'.padStart(24, '0'),
            },
        ],
    })
    const script = renderMongoScript(
        'uap-standard-proxy',
        'local',
        endpoint.runId,
        local.cleanupTargets['uap-standard-proxy']!,
        [endpoint]
    )
    const updates: Array<{ filter: any; update: any }> = []
    let parents = [endpoint.parentCandidates![1].id]
    let duplicate = false
    const collection = {
        find: (filter: any) => {
            expect(filter._id.$in).toEqual(
                endpoint.parentCandidates!.map((parent) => parent.id)
            )
            expect(filter['apiVersions.providerApiEndpoints._id']).toBe(
                endpoint.id
            )
            return {
                toArray: () =>
                    parents.map((_id) => ({
                        _id,
                        apiVersions: [
                            {
                                _id: endpoint.parentCandidates!.find(
                                    (candidate) => candidate.id === _id
                                )!.versionId,
                                providerApiEndpoints: Array.from(
                                    { length: duplicate ? 2 : 1 },
                                    () => ({ _id: endpoint.id })
                                ),
                            },
                        ],
                    })),
            }
        },
        updateOne: (filter: any, update: any) => {
            updates.push({ filter, update })
            return { modifiedCount: 1 }
        },
    }
    const context = {
        ObjectId: (value: string) => value,
        db: { getSiblingDB: () => ({ getCollection: () => collection }) },
    }
    runInNewContext(script, { ...context })
    expect(updates).toHaveLength(1)
    expect(updates[0].filter._id).toBe(endpoint.parentCandidates![1].id)
    expect(
        updates[0].update.$pull['apiVersions.$[version].providerApiEndpoints']
            ._id
    ).toBe(endpoint.id)
    updates.length = 0
    parents = endpoint.parentCandidates!.map((parent) => parent.id)
    expect(() => runInNewContext(script, { ...context })).toThrow(
        'Cannot resolve exactly one parent'
    )
    expect(updates).toHaveLength(0)
    parents = []
    expect(() => runInNewContext(script, { ...context })).toThrow(
        'Cannot resolve exactly one parent'
    )
    expect(updates).toHaveLength(0)
    parents = [endpoint.parentCandidates![1].id]
    duplicate = true
    expect(() => runInNewContext(script, { ...context })).toThrow(
        'Cannot resolve exactly one parent'
    )
    expect(updates).toHaveLength(0)
    expect(() =>
        trackResource({
            product: 'uap-standard-proxy',
            type: 'provider-endpoint',
            id: endpoint.id,
            description: 'invalid candidates',
            parentCandidates: [
                endpoint.parentCandidates![0],
                { ...endpoint.parentCandidates![1], versionId: 'invalid' },
            ],
        })
    ).toThrow('Invalid resource ID')
})

test('transformer cleanup uses the environment collection prefix', () => {
    const transformer = event('transformer', '1', { product: 'transformer' })
    const script = renderMongoScript(
        'transformer',
        'local',
        transformer.runId,
        local.cleanupTargets.transformer!,
        [transformer]
    )
    expect(script).toContain('const COLLECTION_PREFIX = "xtrans-"')
    expect(script).toContain('COLLECTION_PREFIX + "transformers"')
    const deletions: string[] = []
    runInNewContext(script, {
        ObjectId: (id: string) => id,
        db: {
            getSiblingDB: (database: string) => ({
                getCollection: (collection: string) => ({
                    deleteMany: () =>
                        deletions.push(`${database}.${collection}`),
                }),
            }),
        },
    })
    expect(deletions).toEqual(['fis-config.xtrans-transformers'])
})
