import type { APIRequestContext, APIResponse } from '@playwright/test'
import { routeUrl } from '@config'
import type { TmisSearchRequest } from '@products/uap-standard-proxy/api/proxy-runtime/tmis.types'

export async function searchTmis(
    context: APIRequestContext,
    payload: TmisSearchRequest,
    correlationId?: string
): Promise<APIResponse> {
    return context.post(
        routeUrl('uap-standard-proxy.proxy-runtime', 'v1/search'),
        {
            data: payload,
            headers: {
                'X-Api-Provider': 'TMIS',
                ...(correlationId ? { 'X-Correlation-ID': correlationId } : {}),
            },
        }
    )
}
