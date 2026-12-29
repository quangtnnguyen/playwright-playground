import { spawnSync } from 'child_process'
import path from 'path'
import { surfaceBinding } from '@config'

export function matchesLocalConfigApi(
    baseUrl: string,
    bindings: Array<{ HostIp?: string; HostPort?: string }>
): boolean {
    try {
        const url = new URL(baseUrl)
        const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
        if (
            url.protocol !== 'http:' ||
            !['localhost', '127.0.0.1', '::1'].includes(host) ||
            !url.port ||
            url.pathname !== '/' ||
            url.search ||
            url.hash ||
            url.username ||
            url.password
        ) {
            return false
        }
        return bindings.some(
            (binding) =>
                binding.HostPort === url.port &&
                ['127.0.0.1', '::1'].includes(binding.HostIp ?? '') &&
                (host === 'localhost' || host === binding.HostIp)
        )
    } catch {
        return false
    }
}

function container(service: string): string {
    const found = spawnSync(
        'docker',
        [
            'ps',
            '--filter',
            'label=com.docker.compose.project=fis-local',
            '--filter',
            `label=com.docker.compose.service=${service}`,
            '--format',
            '{{.ID}}',
        ],
        { encoding: 'utf8', timeout: 10_000, windowsHide: true }
    )
    const ids = (found.stdout ?? '').trim().split(/\s+/).filter(Boolean)
    if (
        found.status !== 0 ||
        ids.length !== 1 ||
        !/^[0-9a-f]{12,64}$/i.test(ids[0])
    ) {
        throw new Error(
            `The running fis-local ${service} container is required`
        )
    }
    return ids[0]
}

export function assertLocalMongoTarget(
    database: string,
    projectDir?: string
): void {
    for (const service of ['uap-config-api', 'uap-proxy']) {
        const id = container(service)
        if (service === 'uap-config-api') {
            const inspected = spawnSync(
                'docker',
                ['inspect', id, '--format', '{{json .NetworkSettings.Ports}}'],
                { encoding: 'utf8', timeout: 10_000, windowsHide: true }
            )
            let bindings: Array<{ HostIp?: string; HostPort?: string }> = []
            try {
                const ports = JSON.parse(inspected.stdout ?? '') as Record<
                    string,
                    typeof bindings
                >
                bindings = ports['8080/tcp'] ?? []
            } catch {
                bindings = []
            }
            if (
                inspected.status !== 0 ||
                !Array.isArray(bindings) ||
                !matchesLocalConfigApi(
                    surfaceBinding('uap-standard-proxy.config-api').baseUrl ??
                        '',
                    bindings
                )
            ) {
                throw new Error(
                    'Cannot verify the fis-local configuration API target'
                )
            }
        }
        if (projectDir) {
            const inspected = spawnSync(
                'docker',
                ['inspect', id, '--format', '{{json .Config.Labels}}'],
                { encoding: 'utf8', timeout: 10_000, windowsHide: true }
            )
            let workingDir: string
            try {
                workingDir = JSON.parse(inspected.stdout ?? '')[
                    'com.docker.compose.project.working_dir'
                ]
            } catch {
                workingDir = ''
            }
            if (
                inspected.status !== 0 ||
                !workingDir ||
                path.resolve(workingDir).toLowerCase() !==
                    path.resolve(projectDir).toLowerCase()
            ) {
                throw new Error(
                    `FIS_LOCAL_DIR does not match the running ${service} project`
                )
            }
        }
        const check = spawnSync(
            'docker',
            [
                'exec',
                id,
                'sh',
                '-c',
                'test "$MongoDb__ConnectionString" = "mongodb://mongo:27017/?replicaSet=rs0" && test "$MongoDb__ReplicaSetName" = "rs0" && test "$MongoDb__DatabaseName" = "$1"',
                'pwt-check',
                database,
            ],
            { encoding: 'utf8', timeout: 10_000, windowsHide: true }
        )
        if (check.status !== 0) {
            throw new Error(
                `Cannot verify the fis-local MongoDB target for ${service}`
            )
        }
    }
}

export function runLocalMongoScript(script: string): {
    status: number | null
    stdout: string
} {
    const run = spawnSync(
        'docker',
        [
            'exec',
            '-i',
            container('mongo'),
            'mongosh',
            '--quiet',
            '--file',
            '/dev/stdin',
        ],
        { input: script, encoding: 'utf8', timeout: 30_000, windowsHide: true }
    )
    return { status: run.status, stdout: run.stdout ?? '' }
}
