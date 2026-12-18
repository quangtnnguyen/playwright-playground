import { test, expect } from '@fixtures'
import type { FullConfig, FullProject } from '@playwright/test'
import { assertDataChangesAllowed, resolveEnvironment } from '@config'
import { local } from '@config/environments/local'
import { validateEnvironment } from '@config/validate'
import { settings } from '@config'
import { trackResource } from '@shared/tracking/resource-tracker'
import globalSetup from '../../global-setup'

test('surface overrides are isolated and do not change availability', () => {
    const base = {
        ...local,
        bindings: {
            ...local.bindings,
            'uap-standard-proxy.config-api': {
                ...local.bindings['uap-standard-proxy.config-api'],
                available: false,
            },
        },
    }
    const resolved = resolveEnvironment(base, {
        UAP_CONFIG_API_URL: 'http://localhost:5999',
        UAP_CONFIG_API_BASE_PATH: 'alternate/v1',
    })
    expect(resolved.bindings['uap-standard-proxy.config-api']).toMatchObject({
        available: false,
        baseUrl: 'http://localhost:5999',
        basePath: 'alternate/v1',
    })
    expect(resolved.bindings['transformer.api']).toEqual(
        base.bindings['transformer.api']
    )
    expect(base.bindings['uap-standard-proxy.config-api'].baseUrl).toBe(
        'http://localhost:5002'
    )
})

test('legacy settings and non-loopback local URLs are rejected', () => {
    const invalid = resolveEnvironment(local, {
        UAP_CONFIG_API_URL: 'http://example.invalid',
    })
    const errors = validateEnvironment(invalid, [], {
        BASE_URL: 'http://localhost:5000',
    })
    expect(errors).toContain(
        'Legacy setting BASE_URL is no longer read; use UAP_CONFIG_API_URL (see .env.example)'
    )
    expect(errors).toContain(
        'Local surface URL must be loopback: uap-standard-proxy.config-api'
    )
    const ipv6 = resolveEnvironment(local, {
        UAP_CONFIG_API_URL: 'http://[::1]:5002',
    })
    expect(validateEnvironment(ipv6, [], {})).toEqual([])
})

test('bypass and write-capable projects are rejected outside allowed environments', () => {
    const remote = { ...local, id: 'shared', allowsDataChanges: false }
    const project = {
        name: 'transformer-api',
        metadata: { product: 'transformer', layer: 'api', requires: [] },
    }
    const errors = validateEnvironment(remote, [project], {})
    expect(errors).toContain(
        'Bypass sign-in is only allowed in local: contracts-routing.api in shared'
    )
    expect(errors).toContain(
        'Data changes are not allowed in shared: transformer-api lacks @read-only coverage'
    )
    const readOnly = {
        ...remote,
        bindings: {
            ...remote.bindings,
            'contracts-routing.api': {
                ...remote.bindings['contracts-routing.api'],
                authMode: 'real' as const,
            },
        },
    }
    expect(
        validateEnvironment(
            readOnly,
            [{ ...project, metadata: { ...project.metadata, readOnly: true } }],
            {}
        )
    ).toEqual([])
})

test('production never permits data changes even when misconfigured', () => {
    const bindings = {
        ...local.bindings,
        'contracts-routing.api': {
            ...local.bindings['contracts-routing.api'],
            authMode: 'real' as const,
        },
    }
    const project = {
        name: 'transformer-api',
        metadata: { product: 'transformer', layer: 'api', requires: [] },
    }
    for (const id of [
        'prod',
        'production',
        'PRODUCTION',
        'prod-us',
        'production-eu',
    ]) {
        const environment = {
            ...local,
            id,
            bindings,
            allowsDataChanges: true,
        }
        expect(validateEnvironment(environment, [project], {})).toContain(
            `Production environment ${id} must not allow data changes`
        )
    }
    const previous = {
        id: settings.environment.id,
        allowsDataChanges: settings.environment.allowsDataChanges,
    }
    try {
        settings.environment.id = 'production'
        settings.environment.allowsDataChanges = true
        expect(() => assertDataChangesAllowed()).toThrow(
            'Data changes are not allowed in production'
        )
        expect(() =>
            trackResource({
                product: 'transformer',
                type: 'transformer',
                id: '1'.repeat(24),
                description: 'test',
            })
        ).toThrow('Data changes are not allowed in production')
    } finally {
        Object.assign(settings.environment, previous)
    }
    const readOnly = {
        ...local,
        id: 'production',
        bindings,
        allowsDataChanges: false,
    }
    expect(
        validateEnvironment(
            readOnly,
            [{ ...project, metadata: { ...project.metadata, readOnly: true } }],
            {}
        )
    ).toEqual([])
})

test('only selected project requirements are checked and simulator passwords are deferred', () => {
    const selected = {
        name: 'transformer-api',
        metadata: {
            product: 'transformer',
            layer: 'api',
            requires: ['PWT_MISSING_SETTING'],
        },
    }
    expect(validateEnvironment(local, [selected], {})).toContain(
        'Missing setting for transformer-api (transformer): PWT_MISSING_SETTING'
    )
    const simulator = {
        name: 'provider-simulator',
        metadata: {
            layer: 'setup',
            requires: ['SIM_ADMIN_URL', 'SIM_PROVIDER_BASE_URL'],
        },
    }
    expect(validateEnvironment(local, [simulator], {})).toEqual([])
})

test('invalid simulator URLs and settings are rejected', () => {
    const errors = validateEnvironment(local, [], {
        SIM_ADMIN_URL: 'not-a-url',
        SIM_PROVIDER_BASE_URL: 'http://localhost:9443',
        SIM_HTTPS_PORT: '70000',
        SIM_AUTOSTART: 'sometimes',
    })
    expect(errors).toContain(
        'SIM_ADMIN_URL must be an HTTP(S) URL without credentials'
    )

    expect(errors).toContain(
        'SIM_PROVIDER_BASE_URL must be an HTTPS URL without credentials'
    )
    expect(errors).toContain('SIM_HTTPS_PORT must be a valid port')
    expect(errors).toContain('SIM_AUTOSTART must be true or false')
    expect(
        validateEnvironment(local, [], {
            SIM_ADMIN_URL: 'https://example.invalid',
        })
    ).toContain('SIM_ADMIN_URL must be loopback in local')
})

test('tracking refuses writes when data changes are disabled', () => {
    const previous = settings.environment.allowsDataChanges
    settings.environment.allowsDataChanges = false
    try {
        expect(() =>
            trackResource({
                product: 'transformer',
                type: 'transformer',
                id: '1'.padStart(24, '0'),
                description: 'test',
            })
        ).toThrow('Data changes are not allowed in local')
    } finally {
        settings.environment.allowsDataChanges = previous
    }
})

test('global setup checks selected projects and transitive dependencies only', async () => {
    const keys = ['PWT_DEPENDENCY_SETTING', 'PWT_UNSELECTED_SETTING']
    const previous = Object.fromEntries(
        keys.map((key) => [key, process.env[key]])
    )
    for (const key of keys) delete process.env[key]
    const make = (name: string, dependencies: string[], requires: string[]) =>
        ({
            name,
            dependencies,
            metadata: { product: 'transformer', layer: 'setup', requires },
        }) as unknown as FullProject
    const dependency = make('dependency', [], ['PWT_DEPENDENCY_SETTING'])
    const selected = make('selected', ['dependency'], [])
    const unselected = make('unselected', [], ['PWT_UNSELECTED_SETTING'])
    const config = {
        projects: [dependency, selected, unselected],
        filteredProjects: [selected],
    } as unknown as FullConfig
    try {
        await expect(globalSetup(config)).rejects.toThrow(
            'Missing setting for dependency (transformer): PWT_DEPENDENCY_SETTING'
        )
        process.env.PWT_DEPENDENCY_SETTING = 'present'
        const cleanup = await globalSetup(config)
        expect(cleanup).toBeInstanceOf(Function)
        await cleanup()
    } finally {
        for (const key of keys) {
            if (previous[key] === undefined) delete process.env[key]
            else process.env[key] = previous[key]
        }
    }
})
