import { randomUUID } from 'crypto'
import {
    mkdirSync,
    readdirSync,
    statSync,
    unlinkSync,
    utimesSync,
    writeFileSync,
} from 'fs'
import path from 'path'
import { expect, test } from '@playwright/test'

/**
 * A machine-wide, first-come-first-served slot for a surface that answers one request at a time.
 * Concurrent runs on the same machine (including containers that mount the repository) share
 * `.test-runs/.slots/<name>/`. Each waiter writes a ticket named by its arrival time and keeps
 * it fresh; the oldest fresh ticket holds the slot, so runs alternate instead of queueing inside
 * the service. A ticket whose owner stopped refreshing it is removed after `staleMs`.
 * The slot is re-entrant within a process: requests made while a test holds it pass through.
 */
export interface SlotOptions {
    directory?: string
    pollMs?: number
    heartbeatMs?: number
    staleMs?: number
    maxWaitMs?: number
}

export interface SlotLease {
    waitedMs: number
    release: () => void
}

const held = new Map<string, number>()

export function slotDirectory(): string {
    return path.resolve('.test-runs', '.slots')
}

function touch(file: string): void {
    const now = new Date()
    try {
        utimesSync(file, now, now)
    } catch {
        writeFileSync(file, `${process.pid}\n`)
    }
}

function remove(file: string): void {
    try {
        unlinkSync(file)
    } catch {
        // already removed by its owner or as stale
    }
}

function fresh(file: string, staleMs: number): boolean {
    try {
        if (statSync(file).mtimeMs >= Date.now() - staleMs) return true
    } catch {
        return false
    }
    remove(file)
    return false
}

export async function acquireSlot(
    name: string,
    options: SlotOptions = {}
): Promise<SlotLease> {
    const depth = held.get(name) ?? 0
    if (depth) {
        held.set(name, depth + 1)
        let released = false
        return {
            waitedMs: 0,
            release: () => {
                if (released) return
                released = true
                held.set(name, (held.get(name) ?? 1) - 1)
            },
        }
    }
    const pollMs = options.pollMs ?? 100
    const heartbeatMs = options.heartbeatMs ?? 2_000
    const staleMs = options.staleMs ?? 20_000
    const maxWaitMs = options.maxWaitMs ?? 300_000
    const directory = path.join(options.directory ?? slotDirectory(), name)
    mkdirSync(directory, { recursive: true })
    const started = Date.now()
    const ticket = `${String(started).padStart(15, '0')}-${randomUUID()}`
    const file = path.join(directory, ticket)
    writeFileSync(file, `${process.pid}\n`, { flag: 'wx' })
    const heartbeat = setInterval(() => touch(file), heartbeatMs)
    heartbeat.unref()
    const abandon = () => {
        clearInterval(heartbeat)
        remove(file)
    }
    try {
        await expect
            .poll(
                () => {
                    const tickets = readdirSync(directory)
                    if (!tickets.includes(ticket)) touch(file)
                    const first = tickets
                        .filter((item) => item !== ticket)
                        .filter((item) =>
                            fresh(path.join(directory, item), staleMs)
                        )
                        .concat(ticket)
                        .sort()[0]
                    return first === ticket
                },
                {
                    timeout: maxWaitMs,
                    intervals: [pollMs],
                    message: `${name}: waited ${maxWaitMs} ms for the serial slot held by another run`,
                }
            )
            .toBe(true)
    } catch (error) {
        abandon()
        throw error
    }
    held.set(name, 1)
    let released = false
    return {
        waitedMs: Date.now() - started,
        release: () => {
            if (released) return
            released = true
            const remaining = (held.get(name) ?? 1) - 1
            held.set(name, remaining)
            if (!remaining) abandon()
        },
    }
}

function currentTest(): ReturnType<typeof test.info> | undefined {
    try {
        return test.info()
    } catch {
        return undefined
    }
}

/**
 * Holds the slot while `action` runs. Inside a test, waiting does not count against the test
 * timeout; the action's own timeouts start only once the slot is held.
 */
export async function withSlot<T>(
    name: string,
    action: () => Promise<T>,
    options?: SlotOptions
): Promise<T> {
    const lease = await acquireWithinTest(name, options)
    try {
        return await action()
    } finally {
        lease.release()
    }
}

export async function acquireWithinTest(
    name: string,
    options?: SlotOptions
): Promise<SlotLease> {
    const info = held.get(name) ? undefined : currentTest()
    const timeout = info?.timeout
    if (info && timeout) info.setTimeout(0)
    let lease: SlotLease | undefined
    try {
        lease = await acquireSlot(name, options)
        return lease
    } finally {
        if (info && timeout) info.setTimeout(timeout + (lease?.waitedMs ?? 0))
    }
}

/** Wraps a request context so each request holds the slot while it is in flight. */
export function serialContext<C extends object>(
    context: C,
    name: string,
    options?: SlotOptions
): C {
    const methods = new Set([
        'delete',
        'fetch',
        'get',
        'head',
        'patch',
        'post',
        'put',
    ])
    return new Proxy(context, {
        get(target, property) {
            const member = Reflect.get(target, property, target) as unknown
            if (typeof member !== 'function') return member
            if (typeof property !== 'string' || !methods.has(property)) {
                return member.bind(target)
            }
            return (...args: unknown[]) =>
                withSlot(
                    name,
                    () => member.apply(target, args) as Promise<unknown>,
                    options
                )
        },
    })
}
