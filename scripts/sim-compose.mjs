import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

if (existsSync('.env')) process.loadEnvFile('.env')

const action = process.argv[2]
if (action !== 'up' && action !== 'down') {
    throw new Error('Expected simulator action: up or down')
}
const args = ['compose', '-f', path.join('simulator', 'compose.yaml'), action]
if (action === 'up') args.push('-d', '--wait')
const result = spawnSync('docker', args, { stdio: 'inherit', env: process.env })
if (result.error) throw new Error('Could not run Docker Compose')
process.exitCode = result.status ?? 1
