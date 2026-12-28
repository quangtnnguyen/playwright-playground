import { APIRequestContext } from '@playwright/test'
import { assertDataChangesAllowed, routeUrl } from '@config'
import { markCleaned, trackResource } from '@shared/tracking/resource-tracker'
import {
    TransformerHealthResponse,
    GetTransformersResponse,
    CreateTransformerPayload,
    CreateTransformerResponse,
    UpdateTransformerPayload,
    UpdateTransformerResponse,
    EvaluateParams,
    ParseXmlResponse,
} from '@products/transformer/api/transformer.types'

const BASE = routeUrl('transformer.api', '')

// ─── Health ──────────────────────────────────────────────────────────────────

/** GET /transformers/v1/health — no auth required */
export const getTransformerHealth = async (
    ctx: APIRequestContext
): Promise<TransformerHealthResponse> => {
    const res = await ctx.get(`${BASE}/health`)
    if (!res.ok())
        throw new Error(`getTransformerHealth failed (${res.status()})`)
    return res.json()
}

// ─── Configs (CRUD) ──────────────────────────────────────────────────────────

/**
 * GET /transformers/v1/configs
 * @param id Optional ObjectId — returns a single-item list when provided
 */
export const getTransformers = async (
    ctx: APIRequestContext,
    id?: string
): Promise<GetTransformersResponse> => {
    const params = id ? `?id=${encodeURIComponent(id)}` : ''
    const res = await ctx.get(`${BASE}/configs${params}`)
    if (res.status() !== 200)
        throw new Error(`getTransformers failed (${res.status()})`)
    return res.json()
}

/**
 * POST /transformers/v1/configs
 * @param label Optional label for the run's cleanup script.
 */
export const createTransformer = async (
    ctx: APIRequestContext,
    payload: CreateTransformerPayload,
    label?: string
): Promise<CreateTransformerResponse> => {
    assertDataChangesAllowed()
    const res = await ctx.post(`${BASE}/configs`, { data: payload })
    if (!res.ok()) throw new Error(`createTransformer failed (${res.status()})`)
    const result = (await res.json()) as CreateTransformerResponse
    trackResource({
        product: 'transformer',
        id: result.id,
        type: 'transformer',
        description: payload.name,
        label,
    })
    return result
}

/** PUT /transformers/v1/configs/{transformerId} */
export const updateTransformer = async (
    ctx: APIRequestContext,
    transformerId: string,
    payload: UpdateTransformerPayload
): Promise<UpdateTransformerResponse> => {
    assertDataChangesAllowed()
    const res = await ctx.put(`${BASE}/configs/${transformerId}`, {
        data: payload,
    })
    if (!res.ok()) throw new Error(`updateTransformer failed (${res.status()})`)
    return res.json()
}

/**
 * DELETE /transformers/v1/configs/{transformerId}
 * Returns 200 with empty body on success (soft delete).
 * Returns 400 for invalid ObjectId format.
 * Returns 404 for non-existent transformer.
 */
export const deleteTransformer = async (
    ctx: APIRequestContext,
    transformerId: string
): Promise<void> => {
    assertDataChangesAllowed()
    const res = await ctx.delete(`${BASE}/configs/${transformerId}`)
    if (!res.ok() && res.status() !== 404) {
        throw new Error(`deleteTransformer failed (${res.status()})`)
    }
    markCleaned({
        product: 'transformer',
        type: 'transformer',
        id: transformerId,
    })
}

// ─── Evaluate ────────────────────────────────────────────────────────────────

/**
 * POST /transformers/v1/evaluate/{transformerId}
 *
 * Sends a multipart/form-data request with two parts:
 *   - `body`       — the input data to transform (required)
 *   - `parameters` — URL-encoded key=value pairs; `skipValidator` is extracted
 *                    by the API; remaining keys are passed to the expression
 *
 * @returns The raw output string (JSON or XML depending on transformer config).
 *          Callers should check Content-Type header to determine output format.
 */
export const evaluateTransformer = async (
    ctx: APIRequestContext,
    transformerId: string,
    body: string,
    params: EvaluateParams = {}
): Promise<string> => {
    // Build URL-encoded parameters string
    const paramParts: string[] = []
    for (const [key, val] of Object.entries(params)) {
        if (val !== undefined) {
            paramParts.push(
                `${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`
            )
        }
    }
    const parametersValue = paramParts.join('&')

    const res = await ctx.post(`${BASE}/evaluate/${transformerId}`, {
        multipart: {
            body,
            ...(parametersValue ? { parameters: parametersValue } : {}),
        },
    })
    if (!res.ok())
        throw new Error(`evaluateTransformer failed (${res.status()})`)
    return res.text()
}

// ─── XML parse ───────────────────────────────────────────────────────────────

/**
 * POST /transformers/v1/xml/parse
 *
 * Sends raw XML as the request body. The API requires a non-empty body.
 * Returns the parsed JSON representation of the XML.
 */
export const parseXml = async (
    ctx: APIRequestContext,
    xmlContent: string
): Promise<ParseXmlResponse> => {
    const res = await ctx.post(`${BASE}/xml/parse`, {
        data: xmlContent,
        headers: { 'Content-Type': 'text/xml' },
    })
    if (!res.ok()) throw new Error(`parseXml failed (${res.status()})`)
    return res.json()
}
