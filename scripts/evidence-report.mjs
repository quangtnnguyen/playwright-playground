#!/usr/bin/env node
// Builds a self-contained HTML evidence report for a cross-product run, from the run's
// test-results/<runId>/results.json: each test with its Contracts Routing requests and responses
// (cr-exchange*.json), provider calls and Contracts Routing log rows, and optional PNG screenshots.
//
// Usage: node scripts/evidence-report.mjs <runId> --out <dir> [--grep <text>]... [--title <text>]
//        [--intro <file.html>] [--images]
// --grep matches a tag or part of a title. Repeat it to add tests; they are shown in that order.
// Only attachments the run recorded are shown; they are redacted when attached.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const runId = args[0]
const option = (name) => {
    const at = args.indexOf(`--${name}`)
    return at > 0 ? args[at + 1] : undefined
}
const out = option('out')
if (!runId || !out) {
    console.error(
        'usage: node scripts/evidence-report.mjs <runId> --out <dir> [--grep <text>]... [--title <text>] [--intro <file.html>] [--images]'
    )
    process.exit(2)
}
const greps = args.flatMap((arg, at) =>
    arg === '--grep' && args[at + 1] ? [args[at + 1]] : []
)
const title = option('title') ?? `Test evidence — run ${runId}`
const intro = option('intro') ? readFileSync(option('intro'), 'utf8') : ''
const resultsFile = path.join('test-results', runId, 'results.json')
if (!existsSync(resultsFile)) {
    console.error(`no results for run ${runId}: ${resultsFile}`)
    process.exit(1)
}
const results = JSON.parse(readFileSync(resultsFile, 'utf8'))

const esc = (value) =>
    String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
const json = (value) =>
    `<pre class="json">${esc(JSON.stringify(value, null, 2))}</pre>`
const short = (text, max = 34) =>
    text.length > max
        ? `${text.slice(0, max - 12)}…${text.slice(-10)} (${text.length})`
        : text

function attachment(item) {
    const raw = item.body
        ? Buffer.from(item.body, 'base64')
        : item.path && existsSync(item.path)
          ? readFileSync(item.path)
          : null
    if (!raw) return null
    try {
        return JSON.parse(raw.toString('utf8'))
    } catch {
        return null
    }
}

const tests = []
function walk(suite, trail) {
    const here =
        suite.title && !suite.title.endsWith('.ts')
            ? [...trail, suite.title]
            : trail
    for (const spec of suite.specs ?? []) {
        for (const item of spec.tests) {
            // The JSON reporter stores tags without their leading '@'.
            const tags = (spec.tags ?? []).map(
                (tag) => `@${tag.replace(/^@/, '')}`
            )
            const order = greps.findIndex(
                (grep) => spec.title.includes(grep) || tags.includes(grep)
            )
            if (greps.length && order < 0) continue
            const result = item.results.at(-1)
            if (!result) continue
            const files = result.attachments ?? []
            const exchanges = files
                .filter((file) => /^cr-exchange(-v\d+)?\.json$/.test(file.name))
                .map((file) => ({ name: file.name, data: attachment(file) }))
                .filter((file) => file.data)
                .sort((a, b) => {
                    const n = (name) => Number(name.match(/-v(\d+)/)?.[1] ?? 0)
                    return n(a.name) - n(b.name)
                })
                .map((file) => file.data)
            const named = (name) => {
                const file = files.find((entry) => entry.name === name)
                return file ? attachment(file) : null
            }
            tests.push({
                order,
                ticket:
                    tags.find((tag) => /^@xr-\d+$/.test(tag))?.slice(1) ?? '',
                group: here.at(-1) ?? '',
                title: spec.title,
                status:
                    item.status === 'expected' ? result.status : item.status,
                outcome: result.status,
                duration: result.duration,
                notes: [
                    ...(item.annotations ?? []),
                    ...(result.annotations ?? []),
                ]
                    .filter((note) =>
                        ['skip', 'blocked', 'known-gap'].includes(note.type)
                    )
                    .map((note) => `${note.type}: ${note.description ?? ''}`),
                errors: (result.errors ?? []).map(
                    (error) => error.message ?? ''
                ),
                exchanges,
                calls: named('provider-calls.json') ?? [],
                scenarios: files
                    .filter((file) => /^[\w-]+-scenario\.json$/.test(file.name))
                    .map(attachment)
                    .filter(Boolean),
                logs: named('cr-logs.json') ?? [],
            })
        }
    }
    for (const child of suite.suites ?? []) walk(child, here)
}
for (const suite of results.suites) walk(suite, [])
tests.sort((a, b) => a.order - b.order)
if (!tests.length) {
    console.error('no tests matched')
    process.exit(1)
}

const counts = tests.reduce((all, test) => {
    all[test.outcome] = (all[test.outcome] ?? 0) + 1
    return all
}, {})
const exchanges = tests.flatMap((test) => test.exchanges)
const byStatus = exchanges.reduce((all, item) => {
    all[item.response.status] = (all[item.response.status] ?? 0) + 1
    return all
}, {})

function headerCell(headers) {
    const name = Object.keys(headers).find(
        (key) => key.toLowerCase() === 'x-api-provider'
    )
    return name === undefined
        ? '<span class="muted">(not sent)</span>'
        : `<code>${esc(JSON.stringify(headers[name]))}</code>`
}
function resultCell(response) {
    const body = response.body ?? {}
    if (response.status === 200)
        return `${esc(body.outcome)} · ${esc(body.reasonCode)} · payee ${esc(body.calculatedPayee)}${body.message ? ` · message: <code>${esc(short(body.message, 120))}</code>` : ''}`
    return `${esc(body.title ?? '')}${body.detail ? ` — ${esc(short(body.detail, 90))}` : ''}${
        body.errors
            ? ` · errors: ${Array.isArray(body.errors) ? body.errors.map((entry) => `<br><code>${esc(entry.errorCode)}</code> ${esc(entry.errorDescription)}`).join('') : esc(Object.keys(body.errors).join(', '))}`
            : ''
    }`
}
const badge = (status) =>
    `<span class="badge ${esc(status)}">${esc(status)}</span>`
const statusClass = (code) => (code < 300 ? 'ok' : code < 500 ? 'warn' : 'bad')

function exchangeTable(test) {
    if (!test.exchanges.length) return ''
    const rows = test.exchanges
        .map((item) => {
            const provider = item.request.body?.providerId
            return `<tr>
<td>${esc(item.label.replace(/^TC-\d+\.\d+ — .*/, 'case request'))}</td>
<td>${headerCell(item.request.headers)}</td>
<td><code>${esc(JSON.stringify(item.request.body?.dealer) ?? '(absent)')}</code></td>
<td><code>${provider === undefined ? '(absent)' : typeof provider === 'string' ? esc(`"${short(provider)}"`) : esc(JSON.stringify(provider))}</code></td>
<td><span class="code ${statusClass(item.response.status)}">${item.response.status}</span></td>
<td>${resultCell(item.response)}</td>
<td class="num">${item.elapsedMs} ms</td></tr>`
        })
        .join('')
    const full = test.exchanges
        .map(
            (
                item,
                index
            ) => `<details class="exchange"><summary>${index ? `Variant ${index}` : 'Case request'}: ${esc(item.label)} → ${item.response.status}</summary>
<div class="pair"><div><h5>Request</h5><p class="line">${esc(item.request.method)} ${esc(item.request.url)}</p>${json(item.request.headers)}${json(item.request.body)}</div>
<div><h5>Response ${item.response.status}</h5>${json(item.response.headers)}${json(item.response.body)}</div></div></details>`
        )
        .join('')
    return `<h4>Contracts Routing requests and responses</h4>
<table class="grid"><thead><tr><th>Request</th><th>X-Api-Provider</th><th>dealer sent</th><th>providerId</th><th>HTTP</th><th>Response</th><th>Time</th></tr></thead><tbody>${rows}</tbody></table>${full}`
}

/**
 * The simulator's reply to a recorded call: the one registered for its VIN, operation and search
 * pass, with the fields WireMock echoes from the request filled in. The journal has no replies.
 */
function providerReply(test, call) {
    const scenario = test.scenarios.find((item) => item.vin === call.body?.vin)
    if (!scenario) return null
    let reply = scenario[call.operation]
    // TMIS searches in two passes, each with its own reply.
    if (reply?.firstPass)
        reply =
            reply[call.body.coreSystems === 'Y' ? 'secondPass' : 'firstPass']
    // The simulator's default answer to a call without a registered reply.
    if (reply === undefined || typeof reply === 'string')
        return { status: 501, body: { error: 'not scripted' } }
    const fill = (value) => {
        if (Array.isArray(value)) return value.map(fill)
        if (value && typeof value === 'object')
            return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [key, fill(item)])
            )
        const path =
            typeof value === 'string' &&
            value.match(
                /^\{\{jsonPath request\.body '\$\.([\w.[\]]+)'\}\}$/
            )?.[1]
        return path
            ? (path
                  .split(/[.[\]]+/)
                  .filter(Boolean)
                  .reduce((item, key) => item?.[key], call.body) ?? '')
            : value
    }
    return { ...reply, body: fill(reply.body) }
}
function replyLabel(reply) {
    if (!reply) return '<span class="muted">not recorded</span>'
    if (reply.fault) return `<span class="code bad">${esc(reply.fault)}</span>`
    return `<span class="code ${statusClass(reply.status)}">${reply.status}</span>${
        reply.delayMs ? ` after ${reply.delayMs} ms` : ''
    }`
}
function replyBody(reply) {
    if (!reply) return '<p class="muted">Not recorded.</p>'
    if (reply.fault) return `<p class="muted">${esc(reply.fault)}</p>`
    return typeof reply.body === 'string'
        ? `<pre class="json">${esc(reply.body)}</pre>`
        : json(reply.body)
}

function callTable(test) {
    if (!test.exchanges.length) return ''
    if (!test.calls.length)
        return '<h4>Provider calls</h4><p class="muted">None: nothing reached the provider for this VIN.</p>'
    const replies = test.calls.map((call) => providerReply(test, call))
    const rows = test.calls
        .map(
            (
                call,
                index
            ) => `<tr><td>${esc(call.operation)}</td><td><code>${esc(call.headers?.['x-tenant-id'] ?? '')}</code></td>
<td><code>${esc(call.headers?.['x-upstream-trace-id'] ?? '')}</code></td><td>${call.authorizationPresent ? 'present' : 'absent'}</td><td>${esc(call.loggedAt ?? '')}</td><td>${replyLabel(replies[index])}</td></tr>`
        )
        .join('')
    return `<h4>Provider calls received by the simulator</h4>
<table class="grid"><thead><tr><th>Operation</th><th>Tenant</th><th>Trace ID (= correlation ID)</th><th>Authorization</th><th>Logged at</th><th>Provider response</th></tr></thead><tbody>${rows}</tbody></table>
${test.calls
    .filter((call) => call.operation === 'cancel')
    .map(
        (call, index) =>
            `<p class="line">Cancel ${index + 1}: <b>payeeDetails</b> <code>${esc(JSON.stringify(call.body?.payeeDetails))}</code></p>`
    )
    .join('')}
${test.calls
    .map(
        (call, index) =>
            `<details class="call"><summary>Provider ${esc(call.operation)} → ${replyLabel(replies[index])}</summary>
<div class="pair"><div><h5>Request</h5>${json(call.body)}</div><div><h5>Response</h5>${replyBody(replies[index])}</div></div></details>`
    )
    .join('')}
<p class="muted small">Provider responses are the simulator replies registered for the test.</p>`
}

function logTable(test) {
    const rows = test.logs.filter((row) =>
        ['cancellation_resolved', 'cancellation_request', 'uap_call'].includes(
            row.message
        )
    )
    if (!rows.length) return ''
    const fields = {
        cancellation_resolved: [
            'providerId',
            'integration',
            'channelId',
            'lenderDefaulted',
            'configRevision',
        ],
        cancellation_request: [
            'http_status',
            'outcome',
            'reason_code',
            'calculated_payee',
            'cancel_call_status',
        ],
        uap_call: ['operation', 'http_status', 'result', 'duration_ms'],
    }
    const body = rows
        .map(
            (row) =>
                `<tr><td><code>${esc(row.message)}</code></td><td>${fields[
                    row.message
                ]
                    .map(
                        (key) =>
                            `${esc(key)}=<code>${esc(JSON.stringify(row[key] ?? null))}</code>`
                    )
                    .join(' ')}</td></tr>`
        )
        .join('')
    return `<h4>Contracts Routing log rows (case request)</h4>
<table class="grid"><thead><tr><th>Entry</th><th>Fields</th></tr></thead><tbody>${body}</tbody></table>`
}

const sections = tests
    .map(
        (test, index) => `<section class="test" id="t${index}">
<h3>${badge(test.outcome)} ${esc(test.title)} <span class="muted small">${test.ticket ? `${esc(test.ticket)} · ` : ''}${esc(test.group)} · ${test.duration} ms</span></h3>
${test.notes.map((note) => `<p class="note">${esc(note)}</p>`).join('')}
${test.errors.map((error) => `<pre class="error">${esc(error)}</pre>`).join('')}
${exchangeTable(test)}${callTable(test)}${logTable(test)}</section>`
    )
    .join('\n')

const summaryRows = tests
    .map(
        (
            test,
            index
        ) => `<tr><td><a href="#t${index}">${esc(test.title)}</a>${test.ticket ? ` <span class="muted small">${esc(test.ticket)}</span>` : ''}</td><td>${badge(test.outcome)}</td>
<td class="num">${test.exchanges.length}</td><td>${test.exchanges
            .map(
                (item) =>
                    `<span class="code ${statusClass(item.response.status)}">${item.response.status}</span>`
            )
            .join(' ')}</td><td class="num">${test.calls.length}</td></tr>`
    )
    .join('')

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--ink:#1d2330;--muted:#667085;--line:#d9dee7;--bg:#f6f7f9;--ok:#127a3f;--okbg:#e3f4ea;--warn:#8a5a00;--warnbg:#fdf1d6;--bad:#b42318;--badbg:#fde7e5}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:1180px;margin:0 auto;padding:28px 24px 60px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 10px}h3{font-size:16px;margin:0 0 8px}h4{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:16px 0 6px}h5{margin:6px 0}
.muted{color:var(--muted)}.small{font-size:12px;font-weight:400}
.card,.test{background:#fff;border:1px solid var(--line);border-radius:8px;padding:16px 18px;margin:14px 0}
.tiles{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.tile{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px 16px;min-width:120px}
.tile b{display:block;font-size:22px}.tile span{color:var(--muted);font-size:12px}
table.grid{width:100%;border-collapse:collapse;font-size:13px}table.grid th,table.grid td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
table.grid th{background:#fafbfc;font-weight:600}.num{text-align:right;white-space:nowrap}
code{font:12px ui-monospace,SFMono-Regular,Consolas,monospace;background:#f2f4f7;padding:1px 4px;border-radius:3px;white-space:pre-wrap}
.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;vertical-align:1px}
.badge.passed{background:var(--okbg);color:var(--ok)}.badge.skipped{background:#eceff3;color:var(--muted)}.badge.failed,.badge.timedOut{background:var(--badbg);color:var(--bad)}
.code{display:inline-block;font:600 12px ui-monospace,Consolas,monospace;padding:0 6px;border-radius:4px}
.code.ok{background:var(--okbg);color:var(--ok)}.code.warn{background:var(--warnbg);color:var(--warn)}.code.bad{background:var(--badbg);color:var(--bad)}
details{margin:6px 0}summary{cursor:pointer;color:#344054}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
pre.json{background:#0f172a;color:#e2e8f0;font:12px/1.45 ui-monospace,Consolas,monospace;padding:10px;border-radius:6px;overflow:auto;max-height:420px}
.call pre.json{max-height:none}.pair>div{min-width:0}
pre.error{background:var(--badbg);color:var(--bad);padding:10px;white-space:pre-wrap}.note{background:#eceff3;padding:6px 10px;border-radius:6px}
.line{font:12px ui-monospace,Consolas,monospace;margin:0}
@media print{details{display:block}details>summary{display:none}details>*{display:block}pre.json{max-height:none}}
</style></head><body><main>
<h1>${esc(title)}</h1>
<p class="muted">Run <code>${esc(runId)}</code> · generated ${esc(new Date().toISOString())} from <code>test-results/${esc(runId)}/results.json</code></p>
<div class="tiles">
<div class="tile"><b>${counts.passed ?? 0}</b><span>passed</span></div>
<div class="tile"><b>${counts.failed ?? 0}</b><span>failed</span></div>
<div class="tile"><b>${counts.skipped ?? 0}</b><span>skipped</span></div>
<div class="tile"><b>${exchanges.length}</b><span>requests to Contracts Routing</span></div>
<div class="tile"><b>${Object.entries(byStatus)
    .map(([code, n]) => `${n}×${code}`)
    .join(' ')}</b><span>responses by HTTP status</span></div>
</div>
${intro ? `<section class="card intro">${intro}</section>` : ''}
<h2>Summary</h2>
<section class="card summary"><table class="grid"><thead><tr><th>Test</th><th>Result</th><th class="num">Requests</th><th>HTTP</th><th class="num">Provider calls</th></tr></thead><tbody>${summaryRows}</tbody></table></section>
<h2>Tests</h2>
${sections}
<p class="muted small">Request and response bodies are as sent and received, redacted for credentials when attached; authorization headers are never recorded. All data is synthetic.</p>
</main></body></html>`

mkdirSync(out, { recursive: true })
const file = path.join(out, 'evidence-report.html')
writeFileSync(file, html)
console.log(
    `wrote ${file} (${tests.length} tests, ${exchanges.length} exchanges)`
)

if (args.includes('--images')) {
    const { chromium } = await import('@playwright/test')
    // Playwright's own Chromium when installed, else the system Edge or Chrome.
    let browser
    for (const channel of [undefined, 'msedge', 'chrome']) {
        try {
            browser = await chromium.launch(channel ? { channel } : {})
            break
        } catch (error) {
            if (channel === 'chrome') throw error
        }
    }
    try {
        const page = await browser.newPage({
            viewport: { width: 1280, height: 900 },
            deviceScaleFactor: 1.5,
        })
        await page.goto(`file://${path.resolve(file)}`)
        const images = path.join(out, 'images')
        mkdirSync(images, { recursive: true })
        const box = await page.locator('section.summary').boundingBox()
        await page.screenshot({
            path: path.join(images, '00-summary.png'),
            clip: {
                x: 0,
                y: 0,
                width: 1280,
                height: Math.ceil(box.y + box.height + 16),
            },
        })
        // Collapsed in the page; an image cannot be expanded, so short cases are opened for it.
        await page.locator('section.test').evaluateAll((sections) => {
            for (const section of sections) {
                const calls = section.querySelectorAll('details.call')
                if (calls.length <= 3)
                    for (const call of calls) call.open = true
            }
        })
        const cards = page.locator('section.test')
        for (let index = 0; index < (await cards.count()); index++) {
            const id =
                tests[index].title.match(/^TC-[\d.]+/)?.[0] ??
                `test-${index + 1}`
            // Suites in one run can share case IDs; later ones get a suffix.
            const repeat = tests
                .slice(0, index)
                .filter((test) => test.title.startsWith(`${id} `)).length
            const name = repeat ? `${id}-${repeat + 1}` : id
            await cards
                .nth(index)
                .screenshot({ path: path.join(images, `${name}.png`) })
        }
        console.log(`wrote ${(await cards.count()) + 1} images to ${images}`)
    } finally {
        await browser.close()
    }
}
