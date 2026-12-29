import { readVar, runTokenBroker, settings } from '@config'
import { test } from '@playwright/test'
import {
    identity,
    type IdentityId,
    type IdentityProvider,
} from '@products/registry'
import { annotateAndSkip } from '@shared/reporting/annotations'
import {
    getTokenRecord,
    tokenCacheKey,
    type TokenCredentials,
} from '@shared/auth/token-manager'
import { startTokenBroker, tokenFromBroker } from '@shared/auth/token-broker'

export type ResolvedIdentity =
    | {
          status: 'available'
          credentials: TokenCredentials
          provider: IdentityProvider
      }
    | { status: 'missing'; reason: string }

export function resolveIdentity(id: IdentityId): ResolvedIdentity {
    const descriptor = identity(id)
    const provider = settings.environment.identityProviders[descriptor.provider]
    if (!provider)
        throw new Error(`Unknown identity provider: ${descriptor.provider}`)
    const first = (names: string[]) =>
        names.map(readVar).find((value) => value.length > 0) || ''
    const credentials = {
        clientId: first(descriptor.clientIdVars),
        clientSecret: first(descriptor.clientSecretVars),
        tokenUrl: first(provider.tokenUrlVars),
        audience: first(provider.audienceVars),
    }
    const missing: string[] = []
    if (!credentials.clientId)
        missing.push(descriptor.clientIdVars.join(' or '))
    if (!credentials.clientSecret)
        missing.push(descriptor.clientSecretVars.join(' or '))
    if (!credentials.tokenUrl) missing.push(provider.tokenUrlVars.join(' or '))
    if (!credentials.audience) missing.push(provider.audienceVars.join(' or '))
    if (missing.length) {
        return {
            status: 'missing',
            reason: `missing identity ${descriptor.product}/${id}: set ${missing.join(', ')}`,
        }
    }
    return { status: 'available', credentials, provider }
}

export function requireIdentity(
    id: IdentityId,
    options: { authCase?: boolean } = {}
): void {
    const resolved = resolveIdentity(id)
    if (resolved.status === 'missing') {
        if (options.authCase) {
            const reason = `blocked by prerequisite: ${resolved.reason}`
            test.info().annotations.push({
                type: 'blocked',
                description: reason,
            })
            throw new Error(reason)
        }
        annotateAndSkip('missing-identity', resolved.reason)
    }
}

/** Starts the run's token broker, which issues only for this process's identity configuration. */
export function startIdentityBroker(): ReturnType<typeof startTokenBroker> {
    return startTokenBroker(async (id, key) => {
        const descriptor = identity(id)
        const resolved = resolveIdentity(id)
        if (
            resolved.status !== 'available' ||
            tokenCacheKey(
                descriptor,
                resolved.provider,
                resolved.credentials
            ) !== key
        ) {
            throw new Error('Identity configuration mismatch')
        }
        return getTokenRecord(
            descriptor,
            resolved.provider,
            resolved.credentials
        )
    })
}

export async function authHeaders(
    id: IdentityId
): Promise<Record<string, string>> {
    const resolved = resolveIdentity(id)
    if (resolved.status === 'missing') throw new Error(resolved.reason)
    const descriptor = identity(id)
    const broker = runTokenBroker()
    const record = await getTokenRecord(
        descriptor,
        resolved.provider,
        resolved.credentials,
        broker
            ? async () => {
                  const shared = await tokenFromBroker(
                      id,
                      tokenCacheKey(
                          descriptor,
                          resolved.provider,
                          resolved.credentials
                      )
                  )
                  if (!shared) {
                      throw new Error(
                          `Token request for ${id} failed (broker error)`
                      )
                  }
                  return shared
              }
            : undefined
    )
    return { Authorization: `Bearer ${record.token}` }
}
