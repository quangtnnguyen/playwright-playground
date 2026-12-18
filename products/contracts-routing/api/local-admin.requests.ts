import type { APIRequestContext } from '@playwright/test'
import { routeUrl } from '@config'
import type { LocalLogEntry } from './cancellations.types'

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

export async function getLocalLogs(
    context: APIRequestContext,
    correlationId: string
): Promise<LocalLogEntry[]> {
    const query = new URLSearchParams({ limit: '200', correlationId })
    const response = await context.get(
        `${routeUrl('contracts-routing.api', '__local/logs')}?${query}`
    )
    if (!response.ok())
        throw new Error(`getLocalLogs failed (${response.status()})`)
    return response.json() as Promise<LocalLogEntry[]>
}
