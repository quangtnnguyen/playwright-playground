import type { APIRequest, APIRequestContext } from '@playwright/test'
import { surfaceBinding } from '@config'
import { surface, type IdentityId, type SurfaceId } from '@products/registry'
import { authHeaders } from '@shared/auth/identities'
import { recordBypass } from '@shared/auth/auth-mode'
import { serialContext } from '@shared/http/serial-slot'

export function assertSurfaceIdentity(
    id: SurfaceId,
    identity: IdentityId
): void {
    const binding = surfaceBinding(id)
    if (
        binding.identity !== identity &&
        !surface(id).alternativeIdentities?.includes(identity)
    ) {
        throw new Error(`Identity ${identity} is not declared for ${id}`)
    }
}

function refreshAuthentication(
    context: APIRequestContext,
    identity: IdentityId
): APIRequestContext {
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
            return async (
                url:
                    | string
                    | { allHeaders?: () => Promise<Record<string, string>> },
                options?: { headers?: Record<string, string> }
            ) => {
                const inherited =
                    !options?.headers &&
                    typeof url !== 'string' &&
                    typeof url.allHeaders === 'function'
                        ? await url.allHeaders()
                        : {}
                const headers = options?.headers ?? inherited
                if (
                    Object.keys(headers).some(
                        (name) => name.toLowerCase() === 'authorization'
                    )
                ) {
                    return member.call(target, url, options)
                }
                return member.call(target, url, {
                    ...options,
                    headers: { ...headers, ...(await authHeaders(identity)) },
                })
            }
        },
    })
}

export async function newSurfaceContext(
    request: Pick<APIRequest, 'newContext'>,
    id: SurfaceId,
    options: { identity?: IdentityId; correlationId?: string } = {}
): Promise<APIRequestContext> {
    const binding = surfaceBinding(id)
    if (!binding.available || !binding.baseUrl) {
        throw new Error(`Surface is not available: ${id}`)
    }
    if (options.identity) assertSurfaceIdentity(id, options.identity)
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
    }
    if (binding.authMode === 'bypass' && binding.bypassToken) {
        headers.Authorization = `Bearer ${binding.bypassToken}`
    } else if (options.identity) {
        Object.assign(headers, await authHeaders(options.identity))
    }
    if (options.correlationId) {
        headers['X-Correlation-ID'] = options.correlationId
    }
    const context = await request.newContext({
        baseURL: binding.baseUrl,
        extraHTTPHeaders: headers,
    })
    if (binding.authMode === 'bypass') recordBypass(id)
    const authenticated =
        binding.authMode !== 'bypass' && options.identity
            ? refreshAuthentication(context, options.identity)
            : context
    return binding.serialRequests
        ? serialContext(authenticated, id)
        : authenticated
}
