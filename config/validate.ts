import { surfaces, type Environment } from '@products/registry'
import { isProductionEnvironment } from '@config'

export interface RequiredProject {
    name: string
    metadata?: {
        product?: unknown
        layer?: unknown
        requires?: unknown
        readOnly?: unknown
    }
}

const legacySettings: Record<string, string> = {
    BASE_URL: 'UAP_CONFIG_API_URL',
    PROXY_BASE_URL: 'UAP_PROXY_RUNTIME_URL',
    TRANSFORMER_BASE_URL: 'TRANSFORMER_API_URL',
    CONFIG_API_BASE_PATH: 'UAP_CONFIG_API_BASE_PATH',
}

export function validateEnvironment(
    environment: Environment,
    projects: RequiredProject[],
    vars: Record<string, string | undefined>
): string[] {
    const errors: string[] = []
    if (
        isProductionEnvironment(environment.id) &&
        environment.allowsDataChanges
    ) {
        errors.push(
            `Production environment ${environment.id} must not allow data changes`
        )
    }
    for (const [oldName, replacement] of Object.entries(legacySettings)) {
        if (vars[oldName]) {
            errors.push(
                `Legacy setting ${oldName} is no longer read; use ${replacement} (see .env.example)`
            )
        }
    }
    for (const item of surfaces) {
        const binding = environment.bindings[item.id]
        if (!binding) continue
        if (binding.authMode === 'bypass' && environment.id !== 'local') {
            errors.push(
                `Bypass sign-in is only allowed in local: ${item.id} in ${environment.id}`
            )
        }
        if (environment.id === 'local' && binding.baseUrl) {
            try {
                const url = new URL(binding.baseUrl)
                const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
                if (
                    !['http:', 'https:'].includes(url.protocol) ||
                    !['localhost', '127.0.0.1', '::1'].includes(host) ||
                    url.username ||
                    url.password
                ) {
                    throw new Error('not a loopback URL')
                }
            } catch {
                errors.push(`Local surface URL must be loopback: ${item.id}`)
            }
        }
    }
    const simulatorDefaults: Record<string, string | undefined> = {
        SIM_ADMIN_URL: environment.simulator?.adminUrl,
        SIM_PROVIDER_BASE_URL: environment.simulator?.providerBaseUrl,
        SIM_REPOINT_FROM: environment.simulator?.repointFrom,
    }
    for (const project of projects) {
        if (
            project.name === 'seed' &&
            vars.SEED_MODE &&
            !['apply', 'restore'].includes(vars.SEED_MODE)
        ) {
            errors.push('SEED_MODE must be apply or restore')
        }
        const requires = project.metadata?.requires
        if (requires !== undefined && !Array.isArray(requires)) {
            errors.push(`Invalid requirements for ${project.name}`)
            continue
        }
        for (const name of (requires ?? []) as string[]) {
            const registered = surfaces.find((item) => item.urlVar === name)
            const value =
                vars[name] ||
                (registered && environment.bindings[registered.id]?.baseUrl) ||
                simulatorDefaults[name]
            if (!value) {
                errors.push(
                    `Missing setting for ${project.name} (${String(project.metadata?.product ?? project.name)}): ${name}`
                )
            }
        }
        if (
            !environment.allowsDataChanges &&
            project.metadata?.layer !== 'platform' &&
            (project.metadata?.layer !== 'setup' || project.name === 'seed') &&
            project.metadata?.readOnly !== true
        ) {
            errors.push(
                `Data changes are not allowed in ${environment.id}: ${project.name} lacks @read-only coverage`
            )
        }
    }
    if (environment.simulator) {
        try {
            const admin = new URL(
                vars.SIM_ADMIN_URL || simulatorDefaults.SIM_ADMIN_URL || ''
            )
            if (
                !['http:', 'https:'].includes(admin.protocol) ||
                admin.username ||
                admin.password
            ) {
                throw new Error('invalid admin URL')
            }
            if (
                environment.id === 'local' &&
                !['localhost', '127.0.0.1', '::1'].includes(
                    admin.hostname.replace(/^\[|\]$/g, '').toLowerCase()
                )
            ) {
                errors.push('SIM_ADMIN_URL must be loopback in local')
            }
        } catch {
            errors.push(
                'SIM_ADMIN_URL must be an HTTP(S) URL without credentials'
            )
        }
        for (const name of ['SIM_PROVIDER_BASE_URL', 'SIM_REPOINT_FROM']) {
            const value = vars[name] || simulatorDefaults[name]
            try {
                const url = new URL(value ?? '')
                if (url.protocol !== 'https:' || url.username || url.password) {
                    throw new Error('not HTTPS')
                }
            } catch {
                errors.push(`${name} must be an HTTPS URL without credentials`)
            }
        }
        const port = vars.SIM_HTTPS_PORT
        if (
            port &&
            (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
        ) {
            errors.push('SIM_HTTPS_PORT must be a valid port')
        }
        const faultPort = vars.SIM_FAULT_PORT
        if (
            faultPort &&
            (!/^\d+$/.test(faultPort) ||
                Number(faultPort) < 1 ||
                Number(faultPort) > 65535)
        ) {
            errors.push('SIM_FAULT_PORT must be a valid port')
        }
        if (
            Number(faultPort || environment.simulator.faultPort) ===
            Number(port || environment.simulator.httpsPort)
        ) {
            errors.push('SIM_FAULT_PORT must differ from SIM_HTTPS_PORT')
        }
        if (
            vars.SIM_AUTOSTART &&
            !['true', 'false'].includes(vars.SIM_AUTOSTART)
        ) {
            errors.push('SIM_AUTOSTART must be true or false')
        }
    }
    return errors
}
