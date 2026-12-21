'use strict'

/**
 * Loopback-guarded gateway in front of WireMock for the simulated providers.
 * - One route table (provider-routes.cjs) drives every provider: its business routes are
 *   forwarded with the `x-pwt-authorization-present` marker (never the Authorization value),
 *   and its token endpoint is answered here with the provider's own credentials.
 * - A WireMock reply carrying `X-Pwt-Fault: drop` closes the connection without an answer;
 *   every `X-Pwt-*` header is stripped in both directions. Delayed replies up to
 *   MAX_DELAY_MS are awaited.
 * - The fault listener (container port 8444, published on SIM_FAULT_PORT) answers POST to each
 *   provider's `faultTokenPath` (for TMIS, /tmis-token-fault: the TMISFAULT provider's token
 *   URL) with 401 and anything else with 501.
 */

const http = require('node:http')
const https = require('node:https')
const fs = require('node:fs')
const { createHash, timingSafeEqual } = require('node:crypto')
const { PROVIDER_ROUTES, providersFromEnv } = require('./provider-routes.cjs')

const CAPABILITY = 'pwt-secure-gateway-v1'
const MAX_BODY_BYTES = 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 60_000
const MAX_DELAY_MS = 55_000
const FAULT_HEADER = 'x-pwt-fault'
const AUTH_PRESENT_HEADER = 'x-pwt-authorization-present'
const sensitiveName = /authorization|cookie|secret|password|token|api[-_]?key/i
const privateHeader = /^x-pwt-/i

function equal(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string') return false
    const digest = (value) => createHash('sha256').update(value).digest()
    return timingSafeEqual(digest(left), digest(right))
}

function sensitive(value, secrets) {
    if (Array.isArray(value))
        return value.some((item) => sensitive(item, secrets))
    if (value && typeof value === 'object') {
        return Object.entries(value).some(
            ([key, item]) => sensitiveName.test(key) || sensitive(item, secrets)
        )
    }
    if (typeof value !== 'string') return false
    return Boolean(
        secrets.some((secret) => secret && value.includes(secret)) ||
        /Bearer\s+\S+/i.test(value) ||
        /\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}/.test(value) ||
        /\b[\w-]*(?:secret|password|token|authorization|cookie|api[-_]?key)[\w-]*["']?\s*[:=]/i.test(
            value
        )
    )
}

async function readBody(request) {
    const chunks = []
    let length = 0
    for await (const chunk of request) {
        length += chunk.length
        if (length > MAX_BODY_BYTES) throw new Error('request too large')
        chunks.push(chunk)
    }
    return Buffer.concat(chunks)
}

function headers(source, stripSensitive, secrets) {
    const result = {}
    for (const [name, value] of Object.entries(source)) {
        if (
            value === undefined ||
            /^(host|connection|content-length|transfer-encoding|accept-encoding)$/i.test(
                name
            ) ||
            privateHeader.test(name) ||
            (stripSensitive &&
                (sensitiveName.test(name) || sensitive(value, secrets)))
        )
            continue
        result[name] = Array.isArray(value) ? value.join(', ') : value
    }
    return result
}

function reply(response, status, body) {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
}

async function forward(backendUrl, route, method, requestHeaders, body) {
    const options = {
        method,
        headers: requestHeaders,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }
    if (body.length && method !== 'GET' && method !== 'HEAD')
        options.body = body
    return fetch(new URL(route, backendUrl), options)
}

async function sendUpstream(response, upstream, stripSensitive) {
    if (upstream.headers.get(FAULT_HEADER) === 'drop') {
        await upstream.arrayBuffer().catch(() => undefined)
        response.socket?.destroy()
        response.destroy()
        return
    }
    const outgoing = {}
    for (const [name, value] of upstream.headers) {
        if (
            /^(content-length|content-encoding|transfer-encoding|connection)$/i.test(
                name
            ) ||
            privateHeader.test(name) ||
            (stripSensitive && sensitiveName.test(name))
        )
            continue
        outgoing[name] = value
    }
    response.writeHead(upstream.status, outgoing)
    response.end(Buffer.from(await upstream.arrayBuffer()))
}

function createFaultHandler(routes = PROVIDER_ROUTES) {
    const faultPaths = new Set(routes.map((route) => route.faultTokenPath))
    return async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost')
            await readBody(request)
            if (request.method === 'POST' && faultPaths.has(url.pathname)) {
                reply(response, 401, {
                    errors: [
                        {
                            code: '401',
                            message: 'Token Authentication Failure',
                        },
                    ],
                })
                return
            }
            reply(response, 501, { error: 'not scripted' })
        } catch {
            if (!response.headersSent)
                reply(response, 400, { error: 'invalid request' })
            else response.destroy()
        }
    }
}

/**
 * `providers` are route-table entries with their credentials (see providersFromEnv). Without
 * them, `clientId` and `clientSecret` are the TMIS provider's, as before.
 */
function createGatewayHandler({
    backendUrl,
    providers,
    clientId,
    clientSecret,
    allowAdmin,
}) {
    const configured =
        providers ||
        providersFromEnv({
            TMIS_SIM_CLIENT_ID: clientId,
            TMIS_SIM_CLIENT_SECRET: clientSecret,
        })
    const secrets = configured.flatMap((provider) => [
        provider.clientSecret,
        provider.accessToken,
    ])
    const businessRoutes = new Set(
        configured.flatMap((provider) => provider.businessRoutes)
    )
    const tokenProviders = new Map(
        configured.map((provider) => [provider.tokenPath, provider])
    )
    return async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost')
            if (/%(?:2f|5c|25)/i.test(url.pathname)) {
                reply(response, 404, { error: 'not found' })
                return
            }
            const decodedPath = decodeURIComponent(url.pathname).replace(
                /\\/g,
                '/'
            )
            const isAdmin =
                decodedPath === '/__admin' ||
                decodedPath.startsWith('/__admin/')
            const isPrivate =
                decodedPath === '/__pwt' || decodedPath.startsWith('/__pwt/')
            if (!allowAdmin && (isAdmin || isPrivate)) {
                reply(response, 404, { error: 'not found' })
                return
            }
            if (isPrivate) {
                if (
                    request.method === 'GET' &&
                    url.pathname === '/__pwt/capabilities'
                ) {
                    reply(response, 200, {
                        gateway: CAPABILITY,
                        faultListener: true,
                        maxDelayMs: MAX_DELAY_MS,
                        providers: configured.map((provider) => provider.id),
                    })
                    return
                }
                if (
                    request.method === 'POST' &&
                    url.pathname === '/__pwt/credentials'
                ) {
                    const input = JSON.parse(
                        (await readBody(request)).toString()
                    )
                    const provider = configured.find(
                        (item) => item.id === (input.provider || 'tmis')
                    )
                    if (!provider) {
                        reply(response, 404, { error: 'unknown provider' })
                        return
                    }
                    const valid =
                        equal(input.clientId, provider.clientId) &&
                        equal(input.clientSecret, provider.clientSecret)
                    reply(response, valid ? 200 : 409, { matches: valid })
                    return
                }
                reply(response, 404, { error: 'not found' })
                return
            }
            const body = await readBody(request)
            if (isAdmin) {
                if (
                    [...url.searchParams].some(
                        ([key, value]) =>
                            sensitiveName.test(key) || sensitive(value, secrets)
                    )
                ) {
                    reply(response, 400, { error: 'sensitive request' })
                    return
                }
                if (
                    /^(POST|PUT|PATCH)$/.test(request.method) &&
                    decodedPath.startsWith('/__admin/mappings')
                ) {
                    let mapping
                    try {
                        mapping = JSON.parse(body.toString())
                    } catch {
                        reply(response, 400, { error: 'invalid mapping' })
                        return
                    }
                    if (sensitive(mapping, secrets)) {
                        reply(response, 400, { error: 'sensitive mapping' })
                        return
                    }
                }
                const upstream = await forward(
                    backendUrl,
                    url.pathname + url.search,
                    request.method,
                    headers(request.headers, true, secrets),
                    body
                )
                await sendUpstream(response, upstream, false)
                return
            }
            const tokenProvider = tokenProviders.get(url.pathname)
            if (tokenProvider) {
                let values = {}
                let format = ''
                if (request.method === 'POST') {
                    const contentType = request.headers['content-type'] || ''
                    if (contentType.includes('application/json')) {
                        format = 'json'
                        try {
                            values = JSON.parse(body.toString())
                        } catch {}
                    } else if (
                        contentType.includes(
                            'application/x-www-form-urlencoded'
                        )
                    ) {
                        format = 'form'
                        values = Object.fromEntries(
                            new URLSearchParams(body.toString())
                        )
                    }
                }
                const audit = await forward(
                    backendUrl,
                    tokenProvider.tokenPath,
                    'POST',
                    { 'content-type': 'application/json' },
                    Buffer.from(JSON.stringify({ format }))
                )
                if (!audit.ok) {
                    reply(response, 502, { error: 'simulator unavailable' })
                    return
                }
                if (
                    !format ||
                    !values ||
                    typeof values !== 'object' ||
                    !equal(values.client_id, tokenProvider.clientId) ||
                    !equal(values.client_secret, tokenProvider.clientSecret)
                ) {
                    reply(response, 501, { error: 'not scripted' })
                    return
                }
                reply(response, 200, {
                    token_type: 'Bearer',
                    expires_in: 3600,
                    access_token: tokenProvider.accessToken,
                    scope: tokenProvider.tokenScope,
                })
                return
            }
            if (!allowAdmin && !businessRoutes.has(url.pathname)) {
                reply(response, 501, { error: 'not scripted' })
                return
            }
            if (
                sensitive(url.pathname, secrets) ||
                [...url.searchParams].some(
                    ([key, value]) =>
                        sensitiveName.test(key) || sensitive(value, secrets)
                )
            ) {
                reply(response, 400, { error: 'sensitive request' })
                return
            }
            if (body.length) {
                if (
                    !(request.headers['content-type'] || '').includes(
                        'application/json'
                    )
                ) {
                    reply(response, 415, { error: 'JSON required' })
                    return
                }
                let data
                try {
                    data = JSON.parse(body.toString())
                } catch {
                    reply(response, 400, { error: 'invalid JSON' })
                    return
                }
                if (sensitive(data, secrets)) {
                    reply(response, 400, { error: 'sensitive request' })
                    return
                }
            }
            const upstream = await forward(
                backendUrl,
                url.pathname + url.search,
                request.method,
                {
                    ...headers(request.headers, true, secrets),
                    [AUTH_PRESENT_HEADER]: String(
                        Boolean(request.headers.authorization)
                    ),
                },
                body
            )
            await sendUpstream(response, upstream, true)
        } catch {
            if (!response.headersSent)
                reply(response, 502, { error: 'simulator unavailable' })
            else response.destroy()
        }
    }
}

if (require.main === module) {
    const providers = providersFromEnv(process.env)
    const backendUrl = 'http://wiremock-secure:8080'
    const common = { backendUrl, providers }
    const pfx = fs.readFileSync('/certs/tmis-sim.p12')
    const passphrase = process.env.SIM_KEYSTORE_PASSWORD
    if (!passphrase) throw new Error('SIM_KEYSTORE_PASSWORD is required')
    http.createServer(
        createGatewayHandler({ ...common, allowAdmin: true })
    ).listen(8081, '0.0.0.0')
    https
        .createServer(
            { pfx, passphrase },
            createGatewayHandler({ ...common, allowAdmin: false })
        )
        .listen(8443, '0.0.0.0')
    https
        .createServer({ pfx, passphrase }, createFaultHandler())
        .listen(8444, '0.0.0.0')
}

module.exports = {
    CAPABILITY,
    MAX_DELAY_MS,
    createGatewayHandler,
    createFaultHandler,
}
