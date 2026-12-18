import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import {
    identity,
    productOf,
    products,
    surface,
    surfaces,
} from '@products/registry'

test('registry has unique, owned surfaces and bindings', () => {
    expect(new Set(products.map((item) => item.id)).size).toBe(products.length)
    expect(new Set(surfaces.map((item) => item.id)).size).toBe(surfaces.length)
    expect(Object.keys(local.bindings).sort()).toEqual(
        surfaces.map((item) => item.id).sort()
    )
    for (const item of surfaces) {
        expect(productOf(item.id).id).toBe(item.product)
        expect(surface(item.id)).toBe(item)
        const binding = local.bindings[item.id]
        if (binding.identity) {
            expect(identity(binding.identity).product).toBe(item.product)
        }
        for (const id of item.alternativeIdentities ?? []) {
            expect(identity(id).product).toBe(item.product)
        }
    }
})

test('cleanup distinguishes embedded resources and standalone snapshots', () => {
    const cleanup = productOf('uap-standard-proxy.config-api').cleanup!
    expect(cleanup.types['provider-endpoint'].embedded).toBe(true)
    expect(cleanup.types['mapper-snapshot']).toMatchObject({
        collection: 'mapperConfigSnapshots',
        parent: 'mapper-config',
        softDeleted: true,
    })
    expect(cleanup.deletionOrder.indexOf('mapper-snapshot')).toBeLessThan(
        cleanup.deletionOrder.indexOf('mapper-config')
    )
    expect(cleanup.types.integrator.deleteSupported).toBe(false)
})
