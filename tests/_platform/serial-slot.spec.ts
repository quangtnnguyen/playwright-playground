import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test, expect } from '@fixtures'
import { acquireSlot, serialContext, withSlot } from '@shared/http/serial-slot'

function foreignTicket(directory: string, name: string, at: number): string {
    const folder = path.join(directory, name)
    mkdirSync(folder, { recursive: true })
    const file = path.join(folder, `${String(at).padStart(15, '0')}-foreign`)
    writeFileSync(file, 'other run\n')
    return file
}

test.describe('serial slot', () => {
    let directory: string
    test.beforeEach(() => {
        directory = mkdtempSync(path.join(tmpdir(), 'pwt-slot-'))
    })
    test.afterEach(() => rmSync(directory, { recursive: true, force: true }))

    test('waits for an older ticket from another run and ignores newer ones', async () => {
        const older = foreignTicket(directory, 'cr', Date.now() - 1000)
        setTimeout(() => rmSync(older), 400)
        const lease = await acquireSlot('cr', { directory, pollMs: 20 })
        expect(lease.waitedMs).toBeGreaterThanOrEqual(350)
        lease.release()

        foreignTicket(directory, 'cr', Date.now() + 60_000)
        const next = await acquireSlot('cr', { directory, pollMs: 20 })
        expect(next.waitedMs).toBeLessThan(200)
        next.release()
        expect(readdirSync(path.join(directory, 'cr'))).toHaveLength(1)
    })

    test('removes a stale ticket and is re-entrant within the process', async () => {
        const stale = foreignTicket(directory, 'cr', Date.now() - 1000)
        const outer = await acquireSlot('cr', {
            directory,
            pollMs: 20,
            staleMs: 0,
        })
        expect(existsSync(stale)).toBe(false)
        const inner = await acquireSlot('cr', { directory })
        expect(inner.waitedMs).toBe(0)
        inner.release()
        expect(readdirSync(path.join(directory, 'cr'))).toHaveLength(1)
        outer.release()
        expect(readdirSync(path.join(directory, 'cr'))).toHaveLength(0)
    })

    test('gives up after the maximum wait and leaves no ticket', async () => {
        foreignTicket(directory, 'cr', Date.now() - 1000)
        await expect(
            acquireSlot('cr', { directory, pollMs: 20, maxWaitMs: 100 })
        ).rejects.toThrow(
            'cr: waited 100 ms for the serial slot held by another run'
        )
        expect(readdirSync(path.join(directory, 'cr'))).toHaveLength(1)
    })

    test('waiting does not count against the test timeout', async ({}, info) => {
        const before = info.timeout
        const older = foreignTicket(directory, 'cr', Date.now() - 1000)
        setTimeout(() => rmSync(older), 300)
        await withSlot('cr', async () => undefined, { directory, pollMs: 20 })
        expect(info.timeout).toBeGreaterThanOrEqual(before + 250)
    })

    test('a serial context holds the slot only while a request is in flight', async () => {
        const seen: number[] = []
        const context = serialContext(
            {
                get: async (url: string) => {
                    seen.push(readdirSync(path.join(directory, 'cr')).length)
                    return url
                },
                dispose: async () => 'disposed',
            },
            'cr',
            { directory }
        )
        expect(await context.get('/health')).toBe('/health')
        expect(await context.dispose()).toBe('disposed')
        expect(seen).toEqual([1])
        expect(readdirSync(path.join(directory, 'cr'))).toHaveLength(0)
    })
})
