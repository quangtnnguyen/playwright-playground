import { createHash, randomBytes } from 'crypto'
import { readVar, settings } from '@config'
import type { ProductId } from '../products/registry'

let counter = 0
let vinCounter = 0

export function uid(product: ProductId): string {
    const hash = createHash('sha256')
        .update(product)
        .update(String(process.pid))
        .update(String(counter++))
        .update(randomBytes(16))
        .digest()
    return hash.readBigUInt64BE().toString(36).padStart(12, '0').slice(-12)
}

export function syntheticVin(): string {
    const hash = createHash('sha256')
        .update(settings.runId)
        .update(readVar('TEST_WORKER_INDEX'))
        .update(String(vinCounter++))
        .update(randomBytes(16))
        .digest('hex')
    return `PWT${BigInt(`0x${hash}`).toString(36).toUpperCase().padStart(14, '0').slice(-14)}`
}
