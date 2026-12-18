import {
    existsSync,
    mkdtempSync,
    realpathSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import os from 'os'
import path from 'path'
import { runInNewContext } from 'vm'
import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import {
    capturedTmisOriginScript,
    tmisRepointScript,
} from '@products/uap-standard-proxy/seed-repoint'
import {
    assertTmisOriginTarget,
    captureTmisOrigins,
    readTmisOriginState,
    removeTmisOriginState,
    withTmisOriginLock,
    writeTmisOriginState,
} from '@products/uap-standard-proxy/seed-origins'

const from = 'https://host.docker.internal:8443'
const to = 'https://host.docker.internal:9443'
const id = '1'.padStart(24, '0')

function run(script: string, codes: string[], endpointOrigin = from) {
    const updates: Array<{
        filter: unknown
        update: unknown
        options: unknown
    }> = []
    const output: string[] = []
    const collection = {
        find: (_filter: unknown, projection: Record<string, unknown>) => {
            expect(JSON.stringify(projection)).not.toContain('fieldValues')
            return [
                {
                    _id: 'parent',
                    apiVersions: [
                        {
                            _id: 'version',
                            providerApiEndpoints: [
                                {
                                    _id: id,
                                    endpoint: `${endpointOrigin}/tmis-search`,
                                    authRequest: {
                                        url: `${endpointOrigin}/tmis-token`,
                                    },
                                    providerProxyConfig: {
                                        proxyCodeValues: codes,
                                    },
                                    isDeleted: false,
                                },
                            ],
                        },
                    ],
                },
            ]
        },
        updateOne: (filter: unknown, update: unknown, options: unknown) => {
            updates.push({ filter, update, options })
            return { modifiedCount: 1 }
        },
    }
    runInNewContext(script, {
        ObjectId: (value: string) => value,
        print: (line: string) => output.push(line),
        db: { getSiblingDB: () => ({ getCollection: () => collection }) },
    })
    return { updates, output }
}

test('TMIS repoint updates only explicitly selected, exclusive endpoints', () => {
    const script = tmisRepointScript(
        local.cleanupTargets['uap-standard-proxy']!,
        [id],
        from,
        to
    )
    const result = run(script, ['TMIS'])
    expect(result.updates).toHaveLength(1)
    expect(JSON.stringify(result.updates[0].update)).toContain(
        `${to}/tmis-search`
    )
    expect(JSON.stringify(result.updates[0].options)).toContain(
        '"endpoint.providerProxyConfig.proxyCodeValues":["TMIS"]'
    )
    expect(result.output).toEqual([
        'PWT_TMIS_REPOINT:{"matched":1,"updated":1}',
    ])
    expect(run(script, ['TMIS'], to).updates).toHaveLength(0)
})

test('TMIS repoint refuses shared endpoints and unexpected origins before writing', () => {
    const script = tmisRepointScript(
        local.cleanupTargets['uap-standard-proxy']!,
        [id],
        from,
        to
    )
    expect(() => run(script, ['TMIS', 'OTHER'])).toThrow(
        'not exclusively active TMIS'
    )
    expect(() => run(script, ['TMIS'], 'https://other.invalid')).toThrow(
        'Unexpected endpoint origin'
    )
    expect(() =>
        tmisRepointScript(
            local.cleanupTargets['uap-standard-proxy']!,
            [id, id],
            from,
            to
        )
    ).toThrow('Invalid TMIS endpoint selection')
})

test('captured mixed origins restore only the original endpoint fields', () => {
    const ids = ['1', '2', '3'].map((value) => value.padStart(24, '0'))
    const endpoint = (
        index: number,
        endpointOrigin: string,
        authOrigin: string
    ) => ({
        id: ids[index],
        endpoint: `${endpointOrigin}/search`,
        authRequest: { url: `${authOrigin}/token` },
        providerProxyConfig: { proxyCodeValues: ['TMIS'] },
    })
    const sensitiveEndpoint = {
        ...endpoint(0, from, from),
        authRequest: {
            url: `${from}/token?credential=not-stored`,
            fieldValues: [{ value: 'sensitive-fake-value' }],
        },
    }
    const state = captureTmisOrigins(
        [sensitiveEndpoint, endpoint(1, to, from), endpoint(2, to, to)],
        from,
        to,
        'fis-config',
        ''
    )
    expect(JSON.stringify(state)).not.toContain('/token')
    expect(JSON.stringify(state)).not.toContain('sensitive-fake-value')
    expect(JSON.stringify(state)).not.toContain('not-stored')
    function runCaptured(
        script: string,
        origins: Array<[string, string]>,
        updates: Array<{ update: unknown; options: unknown }> = []
    ) {
        const collection = {
            find: () => [
                {
                    _id: 'parent',
                    apiVersions: [
                        {
                            _id: 'version',
                            providerApiEndpoints: origins.map(
                                ([endpointOrigin, authOrigin], index) => ({
                                    _id: ids[index],
                                    endpoint: `${endpointOrigin}/search`,
                                    authRequest: { url: `${authOrigin}/token` },
                                    providerProxyConfig: {
                                        proxyCodeValues: ['TMIS'],
                                    },
                                })
                            ),
                        },
                    ],
                },
            ],
            updateOne: (
                _filter: unknown,
                update: unknown,
                options: unknown
            ) => {
                updates.push({ update, options })
                return { modifiedCount: 1 }
            },
        }
        runInNewContext(script, {
            ObjectId: (value: string) => value,
            print: () => {},
            db: { getSiblingDB: () => ({ getCollection: () => collection }) },
        })
        return updates
    }
    const target = local.cleanupTargets['uap-standard-proxy']!
    const apply = capturedTmisOriginScript(target, state, false)
    expect(
        runCaptured(apply, [
            [from, from],
            [to, from],
            [to, to],
        ])
    ).toHaveLength(2)
    const restore = capturedTmisOriginScript(
        target,
        { ...state, status: 'applied' },
        true
    )
    const restored = runCaptured(restore, [
        [to, to],
        [to, to],
        [to, to],
    ])
    expect(restored).toHaveLength(2)
    expect(JSON.stringify(restored[0].update)).toContain(`${from}/search`)
    expect(JSON.stringify(restored[1].update)).toContain(`${to}/search`)
    expect(JSON.stringify(restored[1].update)).toContain(`${from}/token`)
    const unsafeUpdates: Array<{ update: unknown; options: unknown }> = []
    expect(() =>
        runCaptured(
            restore,
            [
                [to, to],
                ['https://other.invalid', to],
                [to, to],
            ],
            unsafeUpdates
        )
    ).toThrow('Unexpected endpoint origin')
    expect(unsafeUpdates).toEqual([])
})

test('origin state is exclusive and refuses uncertain or shared endpoints', async () => {
    const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'pwt-seed-')))
    const endpoint = {
        id,
        endpoint: `${from}/search`,
        authRequest: { url: `${to}/token` },
        providerProxyConfig: { proxyCodeValues: ['TMIS'] },
    }
    const state = captureTmisOrigins([endpoint], from, to, 'fis-config', '')
    try {
        await withTmisOriginLock(async () => {
            await expect(
                withTmisOriginLock(async () => {}, root)
            ).rejects.toThrow('holds the origin lock')
            writeTmisOriginState(state, true, root)
            expect(readTmisOriginState(root)).toEqual(state)
            expect(() => writeTmisOriginState(state, true, root)).toThrow()
            expect(() =>
                writeTmisOriginState(
                    {
                        ...state,
                        status: 'applied',
                        endpoints: [
                            {
                                ...state.endpoints[0],
                                endpointOrigin: 'https://other.invalid',
                            },
                        ],
                    },
                    false,
                    root
                )
            ).toThrow('Invalid TMIS origin state')
            expect(readTmisOriginState(root)?.status).toBe('prepared')
            writeTmisOriginState({ ...state, status: 'applied' }, false, root)
            expect(readTmisOriginState(root)?.status).toBe('applied')
            expect(() =>
                assertTmisOriginTarget(state, 'other-db', '', from, to)
            ).toThrow('does not match the target')
            removeTmisOriginState(root)
            writeFileSync(path.join(root, 'tmis-origins.json'), '{')
            expect(() => readTmisOriginState(root)).toThrow(
                'Invalid TMIS origin state'
            )
            unlinkSync(path.join(root, 'tmis-origins.json'))
        }, root)
        expect(() =>
            captureTmisOrigins(
                [
                    {
                        ...endpoint,
                        providerProxyConfig: {
                            proxyCodeValues: ['TMIS', 'OTHER'],
                        },
                    },
                ],
                from,
                to,
                'fis-config',
                ''
            )
        ).toThrow('Invalid or shared TMIS endpoint')
        expect(() =>
            captureTmisOrigins(
                [{ ...endpoint, endpoint: 'https://other.invalid/search' }],
                from,
                to,
                'fis-config',
                ''
            )
        ).toThrow('Unexpected TMIS endpoint origin')
        expect(() =>
            capturedTmisOriginScript(
                local.cleanupTargets['uap-standard-proxy']!,
                state,
                true
            )
        ).toThrow('does not match the target')
    } finally {
        const file = path.join(root, 'tmis-origins.json')
        const lock = path.join(root, 'tmis-origins.lock')
        if (existsSync(file)) unlinkSync(file)
        if (existsSync(lock)) rmdirSync(lock)
        rmdirSync(root)
    }
})
