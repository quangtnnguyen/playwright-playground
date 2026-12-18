import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'fs'
import path from 'path'
import { test } from '@playwright/test'
import { assertDataChangesAllowed, settings } from '@config'
import { products, type ProductId } from '@products/registry'
import { redactEvidence } from '@shared/reporting/redact'

export interface ResourceInput {
    product: ProductId
    type: string
    id: string
    description: string
    parent?: { type: string; id: string }
    parentCandidates?: Array<{ type: string; id: string; versionId: string }>
    label?: string
}

export interface ResourceEvent extends ResourceInput {
    event: 'created' | 'cleaned'
    runId: string
    environment: string
    testTitle: string
    createdAt: string
}

type ResourceKey = Pick<ResourceInput, 'product' | 'type' | 'id'>

function typeDefinition(product: ProductId, type: string) {
    const definition = products.find((item) => item.id === product)?.cleanup
        ?.types[type]
    if (!definition) throw new Error(`Unknown cleanup type: ${product}/${type}`)
    return definition
}

function validateId(id: string): void {
    if (!/^[0-9a-f]{24}$/i.test(id)) throw new Error('Invalid resource ID')
}

function trackerPath(runId: string): string {
    if (!/^\d{8}-\d{6}-[0-9a-f]{6}$/.test(runId)) {
        throw new Error('Invalid test run ID')
    }
    return path.resolve('.test-runs', runId, 'resources.ndjson')
}

function writeEvent(event: ResourceEvent): void {
    const file = trackerPath(event.runId)
    mkdirSync(path.dirname(file), { recursive: true })
    const safe: ResourceEvent = {
        product: event.product,
        type: event.type,
        id: event.id,
        ...(event.parent
            ? {
                  parent: {
                      type: event.parent.type,
                      id: event.parent.id,
                  },
              }
            : {}),
        ...(event.parentCandidates
            ? {
                  parentCandidates: event.parentCandidates.map((parent) => ({
                      type: parent.type,
                      id: parent.id,
                      versionId: parent.versionId,
                  })),
              }
            : {}),
        description: String(redactEvidence(event.description)),
        ...(event.label === undefined
            ? {}
            : { label: String(redactEvidence(event.label)) }),
        event: event.event,
        runId: event.runId,
        environment: event.environment,
        testTitle: String(redactEvidence(event.testTitle)),
        createdAt: event.createdAt,
    }
    appendFileSync(file, `${JSON.stringify(safe)}\n`, 'utf8')
}

export function trackResource(input: ResourceInput): void {
    assertDataChangesAllowed()
    const definition = typeDefinition(input.product, input.type)
    validateId(input.id)
    const candidates = input.parentCandidates
    const validCandidates =
        input.product === 'uap-standard-proxy' &&
        input.type === 'provider-endpoint' &&
        definition.embedded &&
        candidates &&
        candidates.length > 1 &&
        candidates.every((parent) => parent.type === definition.parent) &&
        new Set(candidates.map((parent) => `${parent.id}:${parent.versionId}`))
            .size === candidates.length
    if (
        (input.parent && candidates) ||
        (!validCandidates && definition.parent !== input.parent?.type) ||
        (candidates && !validCandidates)
    ) {
        throw new Error(`Invalid parent for ${input.product}/${input.type}`)
    }
    if (input.parent) validateId(input.parent.id)
    if (candidates) {
        for (const candidate of candidates) {
            validateId(candidate.id)
            validateId(candidate.versionId)
        }
    }
    const info = test.info()
    writeEvent({
        ...input,
        label:
            input.label ?? path.basename(info.file).replace(/\.spec\.ts$/, ''),
        event: 'created',
        runId: settings.runId,
        environment: settings.environment.id,
        testTitle: info.title,
        createdAt: new Date().toISOString(),
    })
}

export function markCleaned(input: ResourceKey): void {
    const definition = typeDefinition(input.product, input.type)
    validateId(input.id)
    if (definition.softDeleted || definition.deleteSupported === false) return
    const info = test.info()
    writeEvent({
        ...input,
        description: '',
        event: 'cleaned',
        runId: settings.runId,
        environment: settings.environment.id,
        testTitle: info.title,
        createdAt: new Date().toISOString(),
    })
}

export function readEvents(runId: string = settings.runId): ResourceEvent[] {
    const file = trackerPath(runId)
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ResourceEvent)
}

function key(resource: ResourceKey): string {
    return `${resource.product}:${resource.type}:${resource.id}`
}

export function needingCleanup(events: ResourceEvent[]): ResourceEvent[] {
    const created = new Map<string, ResourceEvent>()
    const cleaned = new Set<string>()
    for (const event of events) {
        const definition = typeDefinition(event.product, event.type)
        const id = key(event)
        if (event.event === 'created') {
            created.set(id, event)
            cleaned.delete(id)
        } else if (
            !definition.softDeleted &&
            definition.deleteSupported !== false
        ) {
            cleaned.add(id)
        }
    }
    return [...created.values()].filter((item) => {
        if (cleaned.has(key(item))) return false
        const definition = typeDefinition(item.product, item.type)
        return !(
            definition.embedded &&
            item.parent &&
            cleaned.has(key({ product: item.product, ...item.parent }))
        )
    })
}
