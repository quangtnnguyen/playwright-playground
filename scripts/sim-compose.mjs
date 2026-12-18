import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'

if (existsSync('.env')) process.loadEnvFile('.env')

const action = process.argv[2]
if (action !== 'up' && action !== 'down') {
    throw new Error('Expected simulator action: up or down')
}
const compose = ['compose', '-f', path.join('simulator', 'compose.yaml')]

function portTaken(host, port) {
    return new Promise((resolve) => {
        const server = net.createServer()
        server.once('error', (error) => resolve(error.code === 'EADDRINUSE'))
        server.listen({ host, port, exclusive: true }, () =>
            server.close(() => resolve(false))
        )
    })
}

if (action === 'up') {
    const faultPort = Number(process.env.SIM_FAULT_PORT || 8443)
    const bind = process.env.SIM_HTTPS_BIND || '0.0.0.0'
    if (await portTaken(bind, faultPort)) {
        const published = spawnSync(
            'docker',
            [...compose, 'port', 'gateway', '8444'],
            { encoding: 'utf8', env: process.env }
        )
        const ours =
            published.status === 0 &&
            String(published.stdout ?? '')
                .trim()
                .endsWith(`:${faultPort}`)
        if (!ours) {
            console.error(
                `Port ${faultPort} (SIM_FAULT_PORT) is already in use, probably by the legacy Postman TMIS mock. Stop it, or set SIM_FAULT_PORT to a free port, then run npm run sim:up again.`
            )
            process.exit(1)
        }
    }
}

const args = [...compose, action]
if (action === 'up') args.push('-d', '--wait')
const result = spawnSync('docker', args, { stdio: 'inherit', env: process.env })
if (result.error) throw new Error('Could not run Docker Compose')
process.exitCode = result.status ?? 1
