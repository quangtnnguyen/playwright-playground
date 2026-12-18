import { createHash } from 'crypto'
import type { Identity, IdentityProvider } from '@products/registry'
import { registerSensitiveValue } from '@shared/reporting/redact'

export interface TokenCredentials {
    clientId: string
    clientSecret: string
    tokenUrl: string
    audience: string
}

export interface TokenRecord {
    token: string
    expiresAt: number
    refreshAt: number
}

const cache = new Map<string, TokenRecord & { identityId: Identity['id'] }>()
const pending = new Map<
    string,
    { identityId: Identity['id']; promise: Promise<TokenRecord> }
>()
const failures = new Map<
    string,
    { identityId: Identity['id']; message: string; retryAt: number }
>()
const generations = new Map<Identity['id'], number>()

export function tokenCacheKey(
    identity: Identity,
    provider: IdentityProvider,
    credentials: TokenCredentials
): string {
    return createHash('sha256')
        .update(
            JSON.stringify([
                identity.id,
                provider.id,
                provider.bodyFormat,
                credentials.clientId,
                credentials.clientSecret,
                credentials.tokenUrl,
                credentials.audience,
            ])
        )
        .digest('hex')
}

export function tokenFailureReason(error: unknown): string | undefined {
    if (!(error instanceof Error)) return undefined
    const match = error.message.match(
        /^Token request for ([a-z0-9-]+) failed \((\d{3}|network error|broker error)\)$/
    )
    return match
        ? `authentication for ${match[1]} failed (${match[2]})`
        : undefined
}

export function invalidateToken(id: Identity['id']): void {
    generations.set(id, (generations.get(id) ?? 0) + 1)
    for (const [key, entry] of cache) {
        if (entry.identityId === id) cache.delete(key)
    }
    for (const [key, entry] of pending) {
        if (entry.identityId === id) pending.delete(key)
    }
    for (const [key, entry] of failures) {
        if (entry.identityId === id) failures.delete(key)
    }
}

export async function getTokenRecord(
    identity: Identity,
    provider: IdentityProvider,
    credentials: TokenCredentials,
    acquire?: () => Promise<TokenRecord>
): Promise<TokenRecord> {
    const key = tokenCacheKey(identity, provider, credentials)
    const cached = cache.get(key)
    const now = Date.now()
    if (cached && cached.refreshAt > now) return cached
    const failure = failures.get(key)
    if (failure && failure.retryAt > now) throw new Error(failure.message)
    if (failure) failures.delete(key)
    const existing = pending.get(key)
    if (existing) return existing.promise
    const generation = generations.get(identity.id) ?? 0
    const promise = (async () => {
        try {
            const result = await (acquire
                ? acquire()
                : requestToken(identity, provider, credentials))
            registerSensitiveValue(result.token)
            if ((generations.get(identity.id) ?? 0) === generation) {
                cache.set(key, { ...result, identityId: identity.id })
            }
            return result
        } catch (error) {
            const message = error instanceof Error ? error.message : ''
            const safe = new RegExp(
                `^Token request for ${identity.id} (?:failed \\((?:\\d{3}|network error|broker error)\\)|returned invalid data)$`
            ).test(message)
            if (safe && (generations.get(identity.id) ?? 0) === generation) {
                failures.set(key, {
                    identityId: identity.id,
                    message,
                    retryAt: Date.now() + 30_000,
                })
            }
            throw error
        }
    })()
    pending.set(key, { identityId: identity.id, promise })
    try {
        return await promise
    } finally {
        if (pending.get(key)?.promise === promise) pending.delete(key)
    }
}

export async function getAccessToken(
    identity: Identity,
    provider: IdentityProvider,
    credentials: TokenCredentials
): Promise<string> {
    return (await getTokenRecord(identity, provider, credentials)).token
}

async function requestToken(
    identity: Identity,
    provider: IdentityProvider,
    credentials: TokenCredentials
): Promise<TokenRecord> {
    const now = Date.now()
    const values = {
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        audience: credentials.audience,
        grant_type: 'client_credentials',
    }
    let response: Response
    try {
        response = await fetch(credentials.tokenUrl, {
            method: 'POST',
            headers: {
                'Content-Type':
                    provider.bodyFormat === 'json'
                        ? 'application/json'
                        : 'application/x-www-form-urlencoded',
            },
            body:
                provider.bodyFormat === 'json'
                    ? JSON.stringify(values)
                    : new URLSearchParams(values).toString(),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        })
    } catch {
        throw new Error(
            `Token request for ${identity.id} failed (network error)`
        )
    }
    if (!response.ok) {
        throw new Error(
            `Token request for ${identity.id} failed (${response.status})`
        )
    }
    let result: { access_token?: unknown; expires_in?: unknown }
    try {
        result = (await response.json()) as typeof result
    } catch {
        throw new Error(
            `Token request for ${identity.id} returned invalid data`
        )
    }
    if (
        !result ||
        typeof result !== 'object' ||
        typeof result.access_token !== 'string' ||
        !result.access_token ||
        typeof result.expires_in !== 'number' ||
        !Number.isFinite(result.expires_in) ||
        result.expires_in <= 0
    ) {
        throw new Error(
            `Token request for ${identity.id} returned invalid data`
        )
    }
    const lifetime = result.expires_in * 1000
    const expiresAt = now + lifetime
    if (!Number.isFinite(expiresAt)) {
        throw new Error(
            `Token request for ${identity.id} returned invalid data`
        )
    }
    return {
        token: result.access_token,
        expiresAt,
        refreshAt: expiresAt - Math.min(30_000, lifetime / 10),
    }
}
