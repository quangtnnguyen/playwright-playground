import path from 'path'
import { defineConfig } from '@playwright/test'
import { settings } from '@config'
import { buildProjects } from '@config/selection'

const selection = buildProjects(settings.environment, process.env)
const projects = selection.projects

const outputDir = path.resolve('test-results', settings.runId)

export default defineConfig({
    testDir: './tests',
    testMatch: '**/*.spec.ts',
    projects,
    retries: process.env.CI ? 1 : 0,
    maxFailures: 5,
    workers: process.env.CI ? 2 : undefined,
    timeout: 30_000,
    use: {
        ignoreHTTPSErrors: false,
        actionTimeout: 15_000,
    },
    outputDir,
    reporter: [
        ['list'],
        [
            'html',
            {
                outputFolder: `playwright-report/${settings.runId}`,
                open: 'never',
            },
        ],
        ['json', { outputFile: path.join(outputDir, 'results.json') }],
        ['junit', { outputFile: path.join(outputDir, 'junit.xml') }],
        [
            './shared/reporting/summary-reporter.ts',
            {
                outputDir,
                bypassSurfaces: selection.bypassSurfaces,
                unavailableSurfaces: selection.unavailableSurfaces,
                notYetCovered: selection.notYetCovered,
                notice: selection.notice,
                listOnly:
                    process.argv.includes('--list') ||
                    process.argv.includes('-l'),
            },
        ],
    ],
    globalSetup: './global-setup',
    globalTeardown: './global-teardown',
})
