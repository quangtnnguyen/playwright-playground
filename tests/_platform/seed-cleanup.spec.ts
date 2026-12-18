import { runInNewContext } from 'vm'
import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import { seedIntegratorCleanupScript } from '@products/uap-standard-proxy/seed-cleanup'
import { matchesLocalConfigApi } from '@shared/cleanup/local-mongo'

test('database cleanup requires the running local configuration API binding', () => {
    const ports = [{ HostIp: '127.0.0.1', HostPort: '5002' }]
    expect(matchesLocalConfigApi('http://localhost:5002', ports)).toBe(true)
    expect(matchesLocalConfigApi('http://127.0.0.1:5002', ports)).toBe(true)
    expect(matchesLocalConfigApi('http://localhost:5999', ports)).toBe(false)
    expect(matchesLocalConfigApi('https://localhost:5002', ports)).toBe(false)
    expect(matchesLocalConfigApi('http://example.invalid:5002', ports)).toBe(
        false
    )
    expect(
        matchesLocalConfigApi('http://127.0.0.1:5002', [
            { HostIp: '0.0.0.0', HostPort: '5002' },
        ])
    ).toBe(false)
})

test('seed restore targets only explicitly identified, seed-owned integrators', () => {
    const target = local.cleanupTargets['uap-standard-proxy']!
    const record = {
        id: '1'.padStart(24, '0'),
        name: 'contracts-routing-pwt-example',
        auth0Id: 'test-client-id',
    }
    const script = seedIntegratorCleanupScript(target, record.auth0Id, [record])
    let filter: unknown
    const output: string[] = []
    runInNewContext(script, {
        ObjectId: (id: string) => id,
        print: (line: string) => output.push(line),
        db: {
            getSiblingDB: (database: string) => {
                expect(database).toBe('fis-config')
                return {
                    getCollection: (name: string) => {
                        expect(name).toBe('integrators')
                        return {
                            deleteMany: (value: unknown) => {
                                filter = value
                                return { deletedCount: 1 }
                            },
                            countDocuments: () => 0,
                        }
                    },
                }
            },
        },
        quit: () => {
            throw new Error('unexpected cleanup failure')
        },
    })
    expect(JSON.parse(JSON.stringify(filter))).toEqual({
        $or: [{ _id: record.id, name: record.name, auth0Id: record.auth0Id }],
    })
    expect(output).toEqual(['PWT_SEED_CLEANUP:{"deleted":1,"remaining":0}'])
    expect(() =>
        seedIntegratorCleanupScript(target, record.auth0Id, [
            { ...record, name: 'owned-by-someone-else' },
        ])
    ).toThrow('outside the seed scope')
    expect(() =>
        seedIntegratorCleanupScript(target, 'different-client', [record])
    ).toThrow('outside the seed scope')
    expect(() =>
        seedIntegratorCleanupScript(target, record.auth0Id, [record, record])
    ).toThrow('Duplicate seed integrator IDs')
})
