import { randomBytes } from 'crypto'
import {
    existsSync,
    lstatSync,
    mkdirSync,
    readFileSync,
    renameSync,
    rmdirSync,
    unlinkSync,
    writeFileSync,
} from 'fs'
import path from 'path'

export interface TmisOriginRecord {
    id: string
    endpointOrigin: string
    authOrigin: string
}

export interface TmisOriginState {
    version: 1
    environment: 'local'
    database: string
    collectionPrefix: string
    sourceOrigin: string
    simulatorOrigin: string
    status: 'prepared' | 'applied'
    endpoints: TmisOriginRecord[]
}

export interface TmisEndpointOrigin {
    id: string
    endpoint: string
    authRequest?: { url?: string | null } | null
    providerProxyConfig?: { proxyCodeValues?: string[] }
}

function origin(value: string): string {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Invalid TMIS endpoint origin')
    }
    return url.origin
}

function configuredOrigin(value: string): string {
    const url = new URL(value)
    if (url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Invalid configured TMIS origin')
    }
    return origin(value)
}

function statePath(root: string): string {
    return path.join(root, 'tmis-origins.json')
}

function ensureSafeStateDirectory(root: string): void {
    const parent = path.dirname(root)
    if (path.basename(parent) === '.seed-state') {
        mkdirSync(parent, { recursive: true, mode: 0o700 })
        const stat = lstatSync(parent)
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
            throw new Error('Invalid TMIS origin state directory')
        }
    }
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const directories = [root]
    if (path.basename(parent) === '.seed-state') {
        directories.push(parent)
    }
    for (const directory of directories) {
        const stat = lstatSync(directory)
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
            throw new Error('Invalid TMIS origin state directory')
        }
    }
}

export function tmisStateDirectory(): string {
    return path.resolve('.seed-state', 'local')
}

export function captureTmisOrigins(
    endpoints: TmisEndpointOrigin[],
    source: string,
    simulator: string,
    database: string,
    collectionPrefix: string
): TmisOriginState {
    const from = configuredOrigin(source)
    const to = configuredOrigin(simulator)
    if (!database || from === to || !endpoints.length) {
        throw new Error('Invalid TMIS origin capture')
    }
    const seen = new Set<string>()
    const records = endpoints.map((endpoint) => {
        const codes = endpoint.providerProxyConfig?.proxyCodeValues
        if (
            !/^[0-9a-f]{24}$/i.test(endpoint.id) ||
            seen.has(endpoint.id) ||
            !codes ||
            codes.length !== 1 ||
            codes[0] !== 'TMIS' ||
            !endpoint.authRequest?.url
        ) {
            throw new Error('Invalid or shared TMIS endpoint')
        }
        seen.add(endpoint.id)
        const endpointOrigin = origin(endpoint.endpoint)
        const authOrigin = origin(endpoint.authRequest.url)
        if (
            ![from, to].includes(endpointOrigin) ||
            ![from, to].includes(authOrigin)
        ) {
            throw new Error('Unexpected TMIS endpoint origin')
        }
        return { id: endpoint.id, endpointOrigin, authOrigin }
    })
    return {
        version: 1,
        environment: 'local',
        database,
        collectionPrefix,
        sourceOrigin: from,
        simulatorOrigin: to,
        status: 'prepared',
        endpoints: records,
    }
}

export function assertTmisOriginTarget(
    state: TmisOriginState,
    database: string,
    collectionPrefix: string,
    source: string,
    simulator: string
): void {
    if (
        state.database !== database ||
        state.collectionPrefix !== collectionPrefix ||
        state.sourceOrigin !== configuredOrigin(source) ||
        state.simulatorOrigin !== configuredOrigin(simulator)
    ) {
        throw new Error('TMIS origin state does not match the target')
    }
}

export function tmisOriginsMatch(
    state: TmisOriginState,
    endpoints: TmisEndpointOrigin[],
    expected: 'original' | 'simulator'
): boolean {
    const byId = new Map<string, TmisEndpointOrigin>()
    for (const endpoint of endpoints) {
        if (byId.has(endpoint.id)) throw new Error('Duplicate TMIS endpoint')
        byId.set(endpoint.id, endpoint)
    }
    let matches = true
    for (const record of state.endpoints) {
        const endpoint = byId.get(record.id)
        const codes = endpoint?.providerProxyConfig?.proxyCodeValues
        if (
            !endpoint ||
            !codes ||
            codes.length !== 1 ||
            codes[0] !== 'TMIS' ||
            !endpoint.authRequest?.url
        ) {
            throw new Error('Recorded TMIS endpoint is missing or shared')
        }
        const desiredEndpoint =
            expected === 'original'
                ? record.endpointOrigin
                : state.simulatorOrigin
        const desiredAuth =
            expected === 'original' ? record.authOrigin : state.simulatorOrigin
        if (
            origin(endpoint.endpoint) !== desiredEndpoint ||
            origin(endpoint.authRequest.url) !== desiredAuth
        ) {
            matches = false
        }
    }
    return matches
}

function validatedState(value: TmisOriginState): TmisOriginState {
    try {
        if (
            value.version !== 1 ||
            value.environment !== 'local' ||
            typeof value.database !== 'string' ||
            !value.database ||
            typeof value.collectionPrefix !== 'string' ||
            !['prepared', 'applied'].includes(value.status) ||
            origin(value.sourceOrigin) !== value.sourceOrigin ||
            origin(value.simulatorOrigin) !== value.simulatorOrigin ||
            value.sourceOrigin === value.simulatorOrigin ||
            !Array.isArray(value.endpoints) ||
            !value.endpoints.length
        )
            throw new Error('invalid state')
        const seen = new Set<string>()
        for (const endpoint of value.endpoints) {
            if (
                !/^[0-9a-f]{24}$/i.test(endpoint.id) ||
                seen.has(endpoint.id) ||
                origin(endpoint.endpointOrigin) !== endpoint.endpointOrigin ||
                origin(endpoint.authOrigin) !== endpoint.authOrigin ||
                ![value.sourceOrigin, value.simulatorOrigin].includes(
                    endpoint.endpointOrigin
                ) ||
                ![value.sourceOrigin, value.simulatorOrigin].includes(
                    endpoint.authOrigin
                )
            )
                throw new Error('invalid endpoint')
            seen.add(endpoint.id)
        }
    } catch {
        throw new Error(
            'Invalid TMIS origin state; inspect the backup manually'
        )
    }
    return {
        version: 1,
        environment: 'local',
        database: value.database,
        collectionPrefix: value.collectionPrefix,
        sourceOrigin: value.sourceOrigin,
        simulatorOrigin: value.simulatorOrigin,
        status: value.status,
        endpoints: value.endpoints.map((endpoint) => ({
            id: endpoint.id,
            endpointOrigin: endpoint.endpointOrigin,
            authOrigin: endpoint.authOrigin,
        })),
    }
}

export function readTmisOriginState(
    root = tmisStateDirectory()
): TmisOriginState | undefined {
    const file = statePath(root)
    if (!existsSync(file)) return undefined
    try {
        const stat = lstatSync(file)
        if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
            throw new Error('invalid state file')
        }
        return validatedState(
            JSON.parse(readFileSync(file, 'utf8')) as TmisOriginState
        )
    } catch {
        throw new Error(
            'Invalid TMIS origin state; inspect the backup manually'
        )
    }
}

export function writeTmisOriginState(
    state: TmisOriginState,
    create: boolean,
    root = tmisStateDirectory()
): void {
    ensureSafeStateDirectory(root)
    const safe = validatedState(state)
    if (!create) {
        const previous = readTmisOriginState(root)
        if (
            !previous ||
            previous.status !== 'prepared' ||
            safe.status !== 'applied' ||
            JSON.stringify({ ...previous, status: 'applied' }) !==
                JSON.stringify(safe)
        ) {
            throw new Error('Invalid TMIS origin state transition')
        }
    } else if (safe.status !== 'prepared') {
        throw new Error('Invalid TMIS origin state transition')
    }
    const file = statePath(root)
    const data = `${JSON.stringify(safe, null, 2)}\n`
    if (create) {
        writeFileSync(file, data, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
        return
    }
    const temporary = `${file}.${randomBytes(8).toString('hex')}.tmp`
    try {
        writeFileSync(temporary, data, {
            encoding: 'utf8',
            flag: 'wx',
            mode: 0o600,
        })
        renameSync(temporary, file)
    } finally {
        if (existsSync(temporary)) unlinkSync(temporary)
    }
}

export function removeTmisOriginState(root = tmisStateDirectory()): void {
    unlinkSync(statePath(root))
}

export async function withTmisOriginLock<T>(
    action: () => Promise<T>,
    root = tmisStateDirectory()
): Promise<T> {
    ensureSafeStateDirectory(root)
    const lock = path.join(root, 'tmis-origins.lock')
    try {
        mkdirSync(lock, { mode: 0o700 })
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new Error('Another TMIS seed operation holds the origin lock')
        }
        throw error
    }
    try {
        return await action()
    } finally {
        rmdirSync(lock)
    }
}
