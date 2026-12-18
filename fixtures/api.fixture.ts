import { test as base, type APIRequestContext } from '@playwright/test'
import { resolveIdentity } from '@shared/auth/identities'
import { newSurfaceContext } from '@shared/http/contexts'
import {
    attachFlowFailure,
    type FlowAttachmentSink,
} from '@shared/reporting/flow-failure'
import type { IdentityId, SurfaceId } from '@products/registry'

type SurfaceOptions = { identity?: IdentityId; correlationId?: string }

type ApiFixtures = {
    apiRequest: APIRequestContext
    authedRequest: APIRequestContext
    transformerApiRequest: APIRequestContext
    authedTransformerRequest: APIRequestContext
    surfaceContext: (
        surface: SurfaceId,
        options?: SurfaceOptions
    ) => Promise<APIRequestContext>
}

type WorkerFixtures = {
    workerAuthedRequest: APIRequestContext
    workerAuthedTransformerRequest: APIRequestContext
}

export async function disposeSurfaceContexts(
    contexts: Array<{
        surface: SurfaceId
        correlationId?: string
        context: Pick<APIRequestContext, 'dispose'>
    }>,
    info: FlowAttachmentSink
): Promise<void> {
    const results = await Promise.allSettled(
        contexts.map(({ context }) => context.dispose())
    )
    const failures = results.flatMap((result, index) =>
        result.status === 'rejected' ? [contexts[index]] : []
    )
    if (!failures.length) return
    const headers: string[] = []
    const fallbackCorrelation = contexts.find(
        (item) => item.correlationId
    )?.correlationId
    for (const failure of failures) {
        const correlationId = failure.correlationId ?? fallbackCorrelation
        if (correlationId) {
            headers.push(
                await attachFlowFailure(
                    info,
                    `test-runner -> ${failure.surface}`,
                    correlationId
                )
            )
        }
    }
    throw new Error(
        `${headers.length ? `${headers.join('\n')}\n` : ''}API context disposal failed`
    )
}

export const test = base.extend<ApiFixtures, WorkerFixtures>({
    surfaceContext: async ({ playwright }, use, info) => {
        const contexts: Array<{
            surface: SurfaceId
            correlationId?: string
            context: APIRequestContext
        }> = []
        try {
            await use(async (surface, options) => {
                const context = await newSurfaceContext(
                    playwright.request,
                    surface,
                    options
                )
                contexts.push({
                    surface,
                    correlationId: options?.correlationId,
                    context,
                })
                return context
            })
        } finally {
            await disposeSurfaceContexts(contexts, info)
        }
    },
    apiRequest: async ({ surfaceContext }, use) => {
        await use(await surfaceContext('uap-standard-proxy.config-api'))
    },
    authedRequest: async ({ surfaceContext }, use) => {
        await use(
            await surfaceContext('uap-standard-proxy.config-api', {
                identity: 'uap-config-admin',
            })
        )
    },
    transformerApiRequest: async ({ surfaceContext }, use) => {
        await use(await surfaceContext('transformer.api'))
    },
    authedTransformerRequest: async ({ surfaceContext }, use) => {
        await use(
            await surfaceContext('transformer.api', {
                identity: 'transformer-admin',
            })
        )
    },
    workerAuthedRequest: [
        async ({ playwright }, use) => {
            const id = 'uap-config-admin'
            const context = await newSurfaceContext(
                playwright.request,
                'uap-standard-proxy.config-api',
                resolveIdentity(id).status === 'available'
                    ? { identity: id }
                    : {}
            )
            try {
                await use(context)
            } finally {
                await context.dispose()
            }
        },
        { scope: 'worker' },
    ],
    workerAuthedTransformerRequest: [
        async ({ playwright }, use) => {
            const id = 'transformer-admin'
            const context = await newSurfaceContext(
                playwright.request,
                'transformer.api',
                resolveIdentity(id).status === 'available'
                    ? { identity: id }
                    : {}
            )
            try {
                await use(context)
            } finally {
                await context.dispose()
            }
        },
        { scope: 'worker' },
    ],
})
