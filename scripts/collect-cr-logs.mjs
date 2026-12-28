#!/usr/bin/env node
// Saves the Contracts Routing log rows of a cross-product run, found by the correlation IDs in the
// run's test-results/<runId>/results.json. Local stack only: rows come from GET /__local/logs.
//
// Usage: node scripts/collect-cr-logs.mjs <runId> --out <file.json>
// Run it right after the tests: the service keeps a limited number of rows, and none after a restart.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const runId = args[0]
const outAt = args.indexOf('--out')
const out = outAt > 0 ? args[outAt + 1] : undefined
if (!runId || !out) {
    console.error(
        'usage: node scripts/collect-cr-logs.mjs <runId> --out <file.json>'
    )
    process.exit(2)
}
const resultsFile = path.join('test-results', runId, 'results.json')
if (!existsSync(resultsFile)) {
    console.error(`no results for run ${runId}: ${resultsFile}`)
    process.exit(1)
}
const baseUrl = new URL(
    process.env.CONTRACTS_ROUTING_API_URL || 'http://localhost:8080'
)
if (!['localhost', '127.0.0.1', '[::1]'].includes(baseUrl.hostname)) {
    console.error(`refusing a URL that is not loopback: ${baseUrl.origin}`)
    process.exit(2)
}

const correlationIds = new Set()
function walk(suite) {
    for (const spec of suite.specs ?? [])
        for (const test of spec.tests)
            for (const file of test.results.at(-1)?.attachments ?? []) {
                if (!/^cr-exchange.*\.json$/.test(file.name) || !file.body)
                    continue
                const exchange = JSON.parse(
                    Buffer.from(file.body, 'base64').toString('utf8')
                )
                const header = Object.entries(
                    exchange.request?.headers ?? {}
                ).find(([name]) => name.toLowerCase() === 'x-correlation-id')
                if (header?.[1]) correlationIds.add(header[1])
            }
    for (const child of suite.suites ?? []) walk(child)
}
for (const suite of JSON.parse(readFileSync(resultsFile, 'utf8')).suites)
    walk(suite)
if (!correlationIds.size) {
    console.error(`run ${runId} recorded no Contracts Routing requests`)
    process.exit(1)
}

const rows = []
const missing = []
for (const id of correlationIds) {
    const url = new URL('/__local/logs', baseUrl)
    url.searchParams.set('limit', '200')
    url.searchParams.set('correlationId', id)
    const response = await fetch(url).catch((error) => {
        console.error(
            `cannot reach ${baseUrl.origin}: ${error.cause?.code ?? error.message}`
        )
        process.exit(1)
    })
    if (!response.ok) {
        console.error(`GET /__local/logs answered ${response.status}`)
        process.exit(1)
    }
    const found = await response.json()
    if (found.length) rows.push(...found)
    else missing.push(id)
}
if (!rows.length) {
    console.error(`no log rows left for run ${runId}; nothing written`)
    process.exit(1)
}
mkdirSync(path.dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify(rows, null, 2))
console.log(
    `wrote ${out} (${rows.length} rows for ${correlationIds.size - missing.length} of ${correlationIds.size} correlation IDs)`
)
if (missing.length) console.log(`no rows for: ${missing.join(', ')}`)
