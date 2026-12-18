import {
    mkdtempSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmdirSync,
    unlinkSync,
} from 'fs'
import { writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'
import { test, expect } from '@fixtures'
import type { FullConfig, FullProject, Page } from '@playwright/test'
import { runPreflightSurfaces, settings } from '@config'
import { local } from '@config/environments/local'
import { buildProjects } from '@config/selection'
import { identity, surface } from '@products/registry'
import {
    recoverUiSession,
    signInRole,
    uiSessionPath,
} from '@shared/auth/ui-session'
import globalTeardown from '../../global-teardown'
import globalSetup from '../../global-setup'

function syntheticUiEnvironment() {
    return {
        ...local,
        bindings: {
            ...local.bindings,
            'uap-standard-proxy.config-ui': {
                available: true,
                baseUrl: 'http://localhost:3000',
                authMode: 'real' as const,
            },
            'express-recoveries.web': {
                available: true,
                baseUrl: 'http://localhost:4200',
                authMode: 'bypass' as const,
            },
        },
    }
}

test('UI projects use session setup only for real-auth products', () => {
    const selection = buildProjects(syntheticUiEnvironment(), {})
    const byName = (name: string) =>
        selection.projects.find((project) => project.name === name)
    const session = byName('uap-standard-proxy-ui-session')!
    const uap = byName('uap-standard-proxy-ui')!
    const bypass = byName('express-recoveries-ui')!
    expect(session.default).toBe(false)
    expect(session.dependencies).toEqual(['uap-standard-proxy-preflight'])
    expect(uap.dependencies).toEqual(['uap-standard-proxy-ui-session'])
    expect(bypass.dependencies).toEqual(['express-recoveries-preflight'])
    expect(byName('express-recoveries-ui-session')).toBeUndefined()
    expect(uap.use).toMatchObject({
        browserName: 'chromium',
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
    })
    expect(bypass.use).toMatchObject({ browserName: 'chromium' })
})

test('local and API-only selections do not generate browser projects', () => {
    expect(
        buildProjects(local, {}).projects.some((project) =>
            project.name?.endsWith('-ui')
        )
    ).toBe(false)
    const selection = buildProjects(syntheticUiEnvironment(), {
        TEST_LAYERS: 'api',
    })
    expect(
        selection.projects.some((project) => project.name?.includes('-ui'))
    ).toBe(false)
})

test('API-only preflight excludes an available UI surface and its settings', () => {
    const descriptor = surface('uap-standard-proxy.config-ui')
    const previousUrlVar = descriptor.urlVar
    descriptor.urlVar = 'PWT_UI_URL'
    try {
        const environment = syntheticUiEnvironment()
        environment.bindings['uap-standard-proxy.config-ui'].baseUrl = ''
        const selection = buildProjects(environment, {
            TEST_PRODUCTS: 'uap-standard-proxy',
            TEST_LAYERS: 'api',
        })
        const preflight = selection.projects.find(
            (project) => project.name === 'uap-standard-proxy-preflight'
        )!
        expect(preflight.metadata?.requires).not.toContain('PWT_UI_URL')
        expect(preflight.metadata?.surfaces).toEqual([
            'uap-standard-proxy.config-api',
            'uap-standard-proxy.proxy-runtime',
        ])
        const grep = preflight.grep as RegExp
        expect(
            grep.test(
                'health @preflight:uap-standard-proxy @preflight-surface:uap-standard-proxy.config-api'
            )
        ).toBe(true)
        expect(
            grep.test(
                'health @preflight:uap-standard-proxy @preflight-surface:uap-standard-proxy.config-ui'
            )
        ).toBe(false)
        const flowSelection = buildProjects(environment, {
            TEST_LAYERS: 'cross-product',
        })
        const flowPreflight = flowSelection.projects.find(
            (project) => project.name === 'uap-standard-proxy-preflight'
        )!
        expect(flowPreflight.metadata?.surfaces).toEqual([
            'uap-standard-proxy.config-api',
            'uap-standard-proxy.proxy-runtime',
        ])
        expect(flowPreflight.metadata?.requires).not.toContain('PWT_UI_URL')
    } finally {
        descriptor.urlVar = previousUrlVar
    }
})

test('native project selection narrows shared preflight requirements', async () => {
    const descriptor = surface('uap-standard-proxy.config-ui')
    const previousUrlVar = descriptor.urlVar
    const previousSetting = process.env.PWT_UI_URL
    descriptor.urlVar = 'PWT_UI_URL'
    delete process.env.PWT_UI_URL
    try {
        const environment = syntheticUiEnvironment()
        const selection = buildProjects(environment, {})
        const preflight = selection.projects.find(
            (project) => project.name === 'uap-standard-proxy-preflight'
        )!
        const api = selection.projects.find(
            (project) => project.name === 'uap-standard-proxy-api'
        )!
        expect(preflight.metadata?.requires).toContain('PWT_UI_URL')
        const setup = {
            ...preflight,
            dependencies: preflight.dependencies ?? [],
        } as unknown as FullProject
        const selected = {
            ...api,
            dependencies: api.dependencies ?? [],
        } as unknown as FullProject
        const cleanup = await globalSetup({
            projects: [setup, selected],
            filteredProjects: [selected],
        } as unknown as FullConfig)
        try {
            expect(runPreflightSurfaces()).toEqual(
                new Set([
                    'uap-standard-proxy.config-api',
                    'uap-standard-proxy.proxy-runtime',
                ])
            )
        } finally {
            await cleanup()
        }
    } finally {
        descriptor.urlVar = previousUrlVar
        if (previousSetting === undefined) delete process.env.PWT_UI_URL
        else process.env.PWT_UI_URL = previousSetting
    }
})

test('concurrent runs keep role session files separate', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-ui-runs-'))
    const previousCwd = process.cwd()
    const ids = ['20261217-120000-aaaaaa', '20261217-120000-bbbbbb']
    const files: string[] = []
    try {
        process.chdir(root)
        for (const id of ids) {
            files.push(
                uiSessionPath('local', 'uap-standard-proxy', 'admin', id)
            )
        }
        expect(files[0]).not.toBe(files[1])
        for (const file of files)
            mkdirSync(path.dirname(file), { recursive: true })
        await Promise.all(
            files.map((file, index) => writeFile(file, `run-${index}`))
        )
        expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual([
            'run-0',
            'run-1',
        ])
        expect(() =>
            uiSessionPath('local', 'uap-standard-proxy', 'admin', '../other')
        ).toThrow('Invalid test run ID')
    } finally {
        process.chdir(previousCwd)
        for (const file of new Set(files)) {
            if (existsSync(file)) unlinkSync(file)
            if (existsSync(path.dirname(file))) rmdirSync(path.dirname(file))
        }
        for (const dir of [
            path.join(root, '.auth', 'local'),
            path.join(root, '.auth'),
            root,
        ]) {
            if (existsSync(dir)) rmdirSync(dir)
        }
    }
})

test('role sessions save state and permit only one guarded recovery per run', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pwt-ui-session-'))
    const previousCwd = process.cwd()
    const previousRun = settings.runId
    const id = 'uap-standard-proxy.config-ui'
    const descriptor = surface(id)
    const user = identity('uap-config-admin')
    const binding = settings.environment.bindings[id]
    const previous = {
        roles: descriptor.roles,
        signIn: descriptor.signIn,
        sessionRejected: descriptor.sessionRejected,
        role: user.role,
    }
    let signIns = 0
    let stateFile = ''
    let secondStateFile = ''
    const firstRun = '20261217-120000-abcdef'
    const secondRun = '20261217-120000-abcdea'
    try {
        process.chdir(root)
        settings.runId = firstRun
        settings.environment.bindings[id] = {
            available: true,
            baseUrl: 'http://localhost:3000',
            authMode: 'real',
        }
        descriptor.roles = ['uap-config-admin']
        descriptor.signIn = async () => {
            signIns++
        }
        descriptor.sessionRejected = async () => false
        user.role = 'admin'
        const page = {
            context: () => ({
                storageState: async () => ({ cookies: [], origins: [] }),
            }),
        } as unknown as Page
        stateFile = uiSessionPath(
            'local',
            'uap-standard-proxy',
            'admin',
            settings.runId
        )
        expect(stateFile).toBe(
            path.join(
                root,
                '.auth',
                'local',
                settings.runId,
                'uap-standard-proxy-admin.json'
            )
        )
        await signInRole(page, id, 'uap-config-admin')
        await recoverUiSession(page, id, 'uap-config-admin')
        await expect(
            recoverUiSession(page, id, 'uap-config-admin')
        ).rejects.toThrow(
            'UI session expired again for uap-standard-proxy/admin'
        )
        settings.runId = secondRun
        secondStateFile = uiSessionPath(
            'local',
            'uap-standard-proxy',
            'admin',
            settings.runId
        )
        await signInRole(page, id, 'uap-config-admin')
        await recoverUiSession(page, id, 'uap-config-admin')
        await expect(
            recoverUiSession(page, id, 'uap-config-admin')
        ).rejects.toThrow(
            'UI session expired again for uap-standard-proxy/admin'
        )
        expect(signIns).toBe(4)
        expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual({
            cookies: [],
            origins: [],
        })
        expect(JSON.parse(readFileSync(secondStateFile, 'utf8'))).toEqual({
            cookies: [],
            origins: [],
        })
        await globalTeardown()
        expect(existsSync(path.join(root, '.test-runs', settings.runId))).toBe(
            false
        )
        settings.runId = firstRun
        await globalTeardown()
    } finally {
        if (process.cwd() === root) {
            for (const runId of [firstRun, secondRun]) {
                settings.runId = runId
                await globalTeardown()
            }
        }
        descriptor.roles = previous.roles
        descriptor.signIn = previous.signIn
        descriptor.sessionRejected = previous.sessionRejected
        user.role = previous.role
        settings.environment.bindings[id] = binding
        settings.runId = previousRun
        process.chdir(previousCwd)
        for (const file of [stateFile, secondStateFile]) {
            if (file && existsSync(file)) unlinkSync(file)
        }
        for (const dir of [
            ...(stateFile ? [path.dirname(stateFile)] : []),
            ...(secondStateFile ? [path.dirname(secondStateFile)] : []),
            path.join(root, '.auth', 'local'),
            path.join(root, '.auth'),
            path.join(root, '.test-runs'),
            root,
        ]) {
            if (existsSync(dir)) rmdirSync(dir)
        }
    }
})
