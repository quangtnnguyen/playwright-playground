import type { APIRequestContext } from '@playwright/test'
import { routeUrl } from '@config'
import type { LocalLogEntry } from '@products/contracts-routing/api/cancellations.types'

export interface LocalConfigSummary {
    table: string
    items: Array<{ PK: string; SK: string }>
    revision: {
        PK: string
        SK: string
        migrationName: string
        revision: string
    } | null
}

export async function getLocalConfig(
    context: APIRequestContext
): Promise<LocalConfigSummary> {
    const response = await context.get(
        routeUrl('contracts-routing.api', '__local/config')
    )
    if (response.status() !== 200)
        throw new Error(`getLocalConfig failed (${response.status()})`)
    return response.json() as Promise<LocalConfigSummary>
}

/** Local log rows for a correlation ID, or the most recent rows when it is left out. */
export async function getLocalLogs(
    context: APIRequestContext,
    correlationId?: string,
    limit = 200
): Promise<LocalLogEntry[]> {
    const query = new URLSearchParams({
        limit: String(limit),
        ...(correlationId === undefined ? {} : { correlationId }),
    })
    const response = await context.get(
        `${routeUrl('contracts-routing.api', '__local/logs')}?${query}`
    )
    if (!response.ok())
        throw new Error(`getLocalLogs failed (${response.status()})`)
    return response.json() as Promise<LocalLogEntry[]>
}
