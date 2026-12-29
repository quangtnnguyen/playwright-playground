import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, readdirSync, rmdirSync } from 'fs'
import path from 'path'
import * as dotenv from 'dotenv'
import { local } from '@config/environments/local'
import {
    surface,
    surfaces,
    type Environment,
    type EnvironmentId,
    type SurfaceBinding,
    type SurfaceId,
} from '@products/registry'
import { PROVIDER_ROUTES } from '@simulator/provider-routes'

dotenv.config({ quiet: true })

export function readVar(name: string): string {
    return process.env[name] ?? ''
}

export function runTokenBroker():
    | { url: string; capability: string }
    | undefined {
    const url = readVar('PWT_RUN_TOKEN_BROKER_URL')
    const capability = readVar('PWT_RUN_TOKEN_BROKER_TOKEN')
    if (!url && !capability) return undefined
    try {
        const parsed = new URL(url)
        if (
            parsed.protocol !== 'http:' ||
            parsed.hostname !== '127.0.0.1' ||
            !parsed.port ||
            parsed.pathname !== '/token' ||
            parsed.search ||
            parsed.hash ||
            parsed.username ||
            parsed.password ||
            !/^[0-9a-f]{64}$/.test(capability)
        )
            throw new Error('invalid broker')
    } catch {
        throw new Error('Invalid run token broker configuration')
    }
    return { url, capability }
}

export function runPreflightSurfaces(): Set<SurfaceId> | undefined {
    const raw = readVar('PWT_RUN_PREFLIGHT_SURFACES')
    if (!raw) return undefined
    try {
        const ids = JSON.parse(raw) as unknown
        if (
            !Array.isArray(ids) ||
            ids.some(
                (id) =>
                    typeof id !== 'string' ||
                    !surfaces.some((item) => item.id === id)
            )
        )
            throw new Error('invalid surfaces')
        return new Set(ids as SurfaceId[])
    } catch {
        throw new Error('Invalid run preflight surface selection')
    }
}

const environments: Record<string, Environment> = { local }
const environmentId = readVar('TEST_ENV') || 'local'
const baseEnvironment = environments[environmentId]
if (!baseEnvironment) {
    throw new Error(
        `Unknown TEST_ENV "${environmentId}". Known: ${Object.keys(environments).join(', ')}`
    )
}

export function resolveEnvironment(
    base: Environment,
    vars: Record<string, string | undefined>
): Environment {
    const bindings = { ...base.bindings }
    for (const item of surfaces) {
        const existing = base.bindings[item.id]
        if (!existing) continue
        const address = item.urlVar ? vars[item.urlVar] : undefined
        bindings[item.id] = {
            ...existing,
            ...(address ? { baseUrl: address } : {}),
            ...(item.id === 'uap-standard-proxy.config-api' &&
            vars.UAP_CONFIG_API_BASE_PATH
                ? { basePath: vars.UAP_CONFIG_API_BASE_PATH }
                : {}),
        }
    }
    return { ...base, bindings }
}

const environment = resolveEnvironment(baseEnvironment, process.env)

function newRunId(): string {
    const now = new Date().toISOString()
    return `${now.slice(0, 10).replace(/-/g, '')}-${now.slice(11, 19).replace(/:/g, '')}-${randomBytes(3).toString('hex')}`
}

function cleanupScriptExists(runId: string): boolean {
    const root = path.resolve('db-cleanup-scripts')
    if (!existsSync(root)) return false
    for (const environment of readdirSync(root, { withFileTypes: true })) {
        if (!environment.isDirectory()) continue
        const environmentDir = path.join(root, environment.name)
        for (const product of readdirSync(environmentDir, {
            withFileTypes: true,
        })) {
            if (!product.isDirectory()) continue
            const productDir = path.join(environmentDir, product.name)
            if (
                readdirSync(productDir).some((file) =>
                    file.endsWith(`-${runId}.js`)
                )
            ) {
                return true
            }
        }
    }
    return false
}

function uiSessionExists(runId: string): boolean {
    const root = path.resolve('.auth')
    if (!existsSync(root)) return false
    return readdirSync(root, { withFileTypes: true }).some(
        (environment) =>
            environment.isDirectory() &&
            existsSync(path.join(root, environment.name, runId))
    )
}

export function reserveRunId(nextId: () => string = newRunId): string {
    const root = path.resolve('.test-runs')
    mkdirSync(root, { recursive: true })
    for (let attempt = 0; attempt < 256; attempt++) {
        const id = nextId()
        if (!/^\d{8}-\d{6}-[0-9a-f]{6}$/.test(id)) {
            throw new Error('Invalid test run ID')
        }
        const reservation = path.join(root, id)
        try {
            mkdirSync(reservation)
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
            throw error
        }
        try {
            if (
                existsSync(path.resolve('test-results', id)) ||
                existsSync(path.resolve('playwright-report', id)) ||
                uiSessionExists(id) ||
                cleanupScriptExists(id)
            ) {
                rmdirSync(reservation)
                continue
            }
            return id
        } catch (error) {
            rmdirSync(reservation)
            throw error
        }
    }
    throw new Error('Could not reserve a unique test run ID')
}

if (!readVar('TEST_WORKER_INDEX')) {
    const id = reserveRunId()
    const reservation = path.resolve('.test-runs', id)
    process.env.TEST_RUN_ID = id
    process.once('exit', () => {
        try {
            rmdirSync(reservation)
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code
            if (code !== 'ENOENT' && code !== 'ENOTEMPTY') {
                console.error('Could not remove empty test run reservation')
            }
        }
    })
} else if (!readVar('TEST_RUN_ID')) {
    throw new Error('TEST_RUN_ID is missing in the Playwright worker')
}

const defaults = environment.simulator
const faultPort = Number(readVar('SIM_FAULT_PORT') || defaults?.faultPort || 0)

export const settings = {
    environment,
    runId: readVar('TEST_RUN_ID'),
    runLabel: readVar('TEST_RUN_LABEL'),
    simulator: defaults
        ? {
              ...defaults,
              adminUrl: readVar('SIM_ADMIN_URL') || defaults.adminUrl,
              httpsPort: Number(
                  readVar('SIM_HTTPS_PORT') || defaults.httpsPort
              ),
              httpsBind: readVar('SIM_HTTPS_BIND') || defaults.httpsBind,
              faultPort,
              faultBaseUrl: `https://host.docker.internal:${faultPort}`,
              faultProbeUrl: `https://127.0.0.1:${faultPort}`,
              providerBaseUrl:
                  readVar('SIM_PROVIDER_BASE_URL') || defaults.providerBaseUrl,
              repointFrom: readVar('SIM_REPOINT_FROM') || defaults.repointFrom,
              autostart:
                  (readVar('SIM_AUTOSTART') || String(defaults.autostart)) ===
                  'true',
              keystorePassword: readVar('SIM_KEYSTORE_PASSWORD'),
              clientId: readVar('TMIS_SIM_CLIENT_ID') || 'mock-client',
              clientSecret: readVar('TMIS_SIM_CLIENT_SECRET') || 'mock-secret',
              // Per provider (<ENV_PREFIX>_SIM_CLIENT_ID/SECRET); clientId/clientSecret above are TMIS's.
              providerCredentials: Object.fromEntries(
                  PROVIDER_ROUTES.map((route) => [
                      route.id,
                      {
                          clientId:
                              readVar(`${route.envPrefix}_SIM_CLIENT_ID`) ||
                              'mock-client',
                          clientSecret:
                              readVar(`${route.envPrefix}_SIM_CLIENT_SECRET`) ||
                              'mock-secret',
                      },
                  ])
              ) as Record<string, { clientId: string; clientSecret: string }>,
          }
        : undefined,
    fisLocalDir: readVar('FIS_LOCAL_DIR'),
    seedMode: readVar('SEED_MODE') || 'apply',
}

export function surfaceBinding(id: SurfaceId): SurfaceBinding {
    const binding = environment.bindings[id]
    if (!binding) throw new Error(`No binding for surface: ${id}`)
    return binding
}

export function routeUrl(id: SurfaceId, path: string): string {
    const binding = surfaceBinding(id)
    const prefix = binding.basePath ?? surface(id).basePath ?? ''
    return `/${[prefix, path]
        .map((part) => part.replace(/^\/+|\/+$/g, ''))
        .filter(Boolean)
        .join('/')}`
}

export function isProductionEnvironment(id: EnvironmentId): boolean {
    return /^(prod|production)(?:$|[-_])/i.test(id.trim())
}

export function assertDataChangesAllowed(): void {
    if (
        !environment.allowsDataChanges ||
        isProductionEnvironment(environment.id)
    ) {
        throw new Error(`Data changes are not allowed in ${environment.id}`)
    }
}

export type { EnvironmentId }
