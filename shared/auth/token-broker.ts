import { randomBytes, timingSafeEqual } from 'crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import type { AddressInfo } from 'net'
import { runTokenBroker } from '@config'
import type { IdentityId } from '@products/registry'
import type { TokenRecord } from '@shared/auth/token-manager'

type Resolver = (identity: IdentityId, key: string) => Promise<TokenRecord>

function reply(response: ServerResponse, status: number, body: object): void {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
}

export async function startTokenBroker(resolve: Resolver): Promise<{
    url: string
    capability: string
    close: () => Promise<void>
}> {
    const capability = randomBytes(32).toString('hex')
    const server = createServer((request: IncomingMessage, response) => {
        const supplied = request.headers['x-pwt-token-broker']
        if (
            typeof supplied !== 'string' ||
            !/^[0-9a-f]{64}$/.test(supplied) ||
            !timingSafeEqual(Buffer.from(supplied), Buffer.from(capability))
        ) {
            reply(response, 401, { error: 'unauthorized' })
            return
        }
        if (request.method !== 'POST' || request.url !== '/token') {
            reply(response, 404, { error: 'not found' })
            return
        }
        let body = ''
        request.setEncoding('utf8')
        request.on('data', (chunk: string) => {
            body += chunk
            if (body.length > 4096) request.destroy()
        })
        request.on('end', () => {
            let input: { identity?: unknown; key?: unknown }
            try {
                input = JSON.parse(body) as typeof input
                if (
                    !input ||
                    typeof input.identity !== 'string' ||
                    !/^[a-z0-9-]+$/.test(input.identity) ||
                    typeof input.key !== 'string' ||
                    !/^[0-9a-f]{64}$/.test(input.key)
                ) {
                    throw new Error('invalid request')
                }
            } catch {
                reply(response, 400, { error: 'invalid request' })
                return
            }
            const id = input.identity as IdentityId
            void resolve(id, input.key as string)
                .then((record) => reply(response, 200, record))
                .catch((error: unknown) => {
                    const message = error instanceof Error ? error.message : ''
                    const safe = new RegExp(
                        `^Token request for ${id} (?:failed \\((?:\\d{3}|network error)\\)|returned invalid data)$`
                    ).test(message)
                    reply(response, 502, {
                        error: safe
                            ? message
                            : `Token request for ${id} failed (broker error)`,
                    })
                })
        })
    })
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    const port = (server.address() as AddressInfo).port
    return {
        url: `http://127.0.0.1:${port}/token`,
        capability,
        close: () =>
            new Promise<void>((resolve, reject) => {
                server.close((error) => (error ? reject(error) : resolve()))
            }),
    }
}

export async function tokenFromBroker(
    identity: IdentityId,
    key: string
): Promise<TokenRecord | undefined> {
    const broker = runTokenBroker()
    if (!broker) return undefined
    let response: Response
    try {
        response = await fetch(broker.url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-PWT-Token-Broker': broker.capability,
            },
            body: JSON.stringify({ identity, key }),
            redirect: 'error',
            signal: AbortSignal.timeout(30_000),
        })
    } catch {
        throw new Error(`Token request for ${identity} failed (broker error)`)
    }
    let body: {
        token?: unknown
        expiresAt?: unknown
        refreshAt?: unknown
        error?: unknown
    }
    try {
        body = (await response.json()) as typeof body
        if (!body || typeof body !== 'object') throw new Error('invalid body')
    } catch {
        throw new Error(`Token request for ${identity} failed (broker error)`)
    }
    if (!response.ok) {
        const message = typeof body.error === 'string' ? body.error : ''
        const safe = new RegExp(
            `^Token request for ${identity} (?:failed \\((?:\\d{3}|network error|broker error)\\)|returned invalid data)$`
        ).test(message)
        throw new Error(
            safe
                ? message
                : `Token request for ${identity} failed (broker error)`
        )
    }
    if (
        typeof body.token !== 'string' ||
        !body.token ||
        typeof body.expiresAt !== 'number' ||
        typeof body.refreshAt !== 'number' ||
        !Number.isFinite(body.expiresAt) ||
        !Number.isFinite(body.refreshAt) ||
        body.refreshAt > body.expiresAt ||
        body.expiresAt <= Date.now()
    ) {
        throw new Error(`Token request for ${identity} failed (broker error)`)
    }
    return {
        token: body.token,
        expiresAt: body.expiresAt,
        refreshAt: body.refreshAt,
    }
}
