import { execFile } from 'child_process'
import path from 'path'
import { promisify } from 'util'
import { test } from '@playwright/test'
import { settings } from '@config'
import { prepareSimulator } from '@shared/preflight/simulator-setup'
import { ProviderSimulator } from '@simulator/provider-simulator'

const execFileAsync = promisify(execFile)

test('provider simulator is ready', async () => {
    const config = settings.simulator
    if (!config)
        throw new Error('blocked by provider-simulator: no simulator binding')
    await prepareSimulator(new ProviderSimulator(), {
        autostart: config.autostart,
        hasKeystorePassword: Boolean(config.keystorePassword),
        start: async () => {
            await execFileAsync(
                'docker',
                [
                    'compose',
                    '-f',
                    path.join('simulator', 'compose.yaml'),
                    'up',
                    '-d',
                    '--wait',
                    '--wait-timeout',
                    '90',
                ],
                { timeout: 100_000, windowsHide: true }
            )
        },
    })
})
