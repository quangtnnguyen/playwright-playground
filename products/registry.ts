export type ProductId =
    | 'uap-standard-proxy'
    | 'transformer'
    | 'contracts-routing'
    | 'express-recoveries'

export type SurfaceId =
    | 'uap-standard-proxy.config-api'
    | 'uap-standard-proxy.proxy-runtime'
    | 'uap-standard-proxy.config-ui'
    | 'transformer.api'
    | 'contracts-routing.api'
    | 'express-recoveries.api'
    | 'express-recoveries.web'
    | 'express-recoveries.legacy-web'

export type EnvironmentId = 'local' | (string & {})

export type IdentityId =
    | 'uap-config-admin'
    | 'uap-integrator-contracts-routing'
    | 'uap-config-reader'
    | 'transformer-admin'
    | 'contracts-routing-no-cancel-scope'

export interface ProductSurface {
    id: SurfaceId
    product: ProductId
    kind: 'api' | 'ui'
    basePath?: string
    urlVar?: string
    health: { path: string; expectStatus: number; timeoutMs: number }
    alternativeIdentities?: IdentityId[]
    roles?: IdentityId[]
    signIn?: (page: Page, identity: Identity) => Promise<void>
    sessionRejected?: (page: Page) => Promise<boolean>
    pageModels?: (
        page: Page,
        recoverSession: () => Promise<void>
    ) => Record<string, object>
}

export interface Identity {
    id: IdentityId
    product: ProductId
    provider: string
    clientIdVars: string[]
    clientSecretVars: string[]
    scopes: string[]
    role?: string
    tenant?: string
}

export interface IdentityProvider {
    id: string
    tokenUrlVars: string[]
    audienceVars: string[]
    bodyFormat: 'json' | 'form'
}

export interface CleanupStrategy {
    types: Record<
        string,
        {
            collection?: string
            parent?: string
            embedded?: boolean
            softDeleted?: boolean
            deleteSupported?: boolean
        }
    >
    deletionOrder: string[]
}

export interface Product {
    id: ProductId
    name: string
    owner: string
    surfaces: ProductSurface[]
    identities: Identity[]
    cleanup?: CleanupStrategy
}

export interface SurfaceBinding {
    available: boolean
    baseUrl?: string
    basePath?: string
    authMode?: 'real' | 'bypass'
    identity?: IdentityId
    bypassToken?: string
    /**
     * The service answers one request at a time, so concurrent requests queue behind slow ones.
     * Cross-product flows through it run on one worker.
     */
    serialRequests?: boolean
}

export interface CleanupTarget {
    connectionHint: string
    database: string
    collectionPrefix: string
}

export interface SimulatorBinding {
    adminUrl: string
    httpsPort: number
    httpsBind: string
    faultPort: number
    providerBaseUrl: string
    repointFrom: string
    autostart: boolean
}

export interface Environment {
    id: EnvironmentId
    allowsDataChanges: boolean
    bindings: Record<SurfaceId, SurfaceBinding>
    identityProviders: Record<string, IdentityProvider>
    cleanupTargets: Partial<Record<ProductId, CleanupTarget>>
    simulator?: SimulatorBinding
}

export const products: Product[] = [
    uapStandardProxy,
    transformer,
    contractsRouting,
    expressRecoveries,
]

export const surfaces: ProductSurface[] = products.flatMap(
    (product) => product.surfaces
)

export function surface(id: SurfaceId): ProductSurface {
    const result = surfaces.find((item) => item.id === id)
    if (!result) throw new Error(`Unknown surface: ${id}`)
    return result
}

export function productOf(id: SurfaceId): Product {
    const result = products.find((item) => item.id === surface(id).product)
    if (!result) throw new Error(`No product registered for surface: ${id}`)
    return result
}

export function identity(id: IdentityId): Identity {
    const result = products
        .flatMap((item) => item.identities)
        .find((item) => item.id === id)
    if (!result) throw new Error(`Unknown identity: ${id}`)
    return result
}
import { contractsRouting } from '@products/contracts-routing/product'
import { expressRecoveries } from '@products/express-recoveries/product'
import { transformer } from '@products/transformer/product'
import { uapStandardProxy } from '@products/uap-standard-proxy/product'
import type { Page } from '@playwright/test'
