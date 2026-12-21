import { test, expect } from '@fixtures'
import { local } from '@config/environments/local'
import { buildProjects } from '@config/selection'
import {
    products,
    type Product,
    type ProductId,
    type SurfaceId,
} from '@products/registry'

test('local projects include only available API surfaces and their preflights', () => {
    const selection = buildProjects(local, {})
    expect(selection.projects.map((project) => project.name)).toEqual([
        'uap-standard-proxy-preflight',
        'uap-standard-proxy-api',
        'transformer-preflight',
        'transformer-api',
        'contracts-routing-preflight',
        'contracts-routing-api',
        'provider-simulator',
        'cross-product',
        'seed',
        'platform',
    ])
    for (const product of [
        'uap-standard-proxy',
        'transformer',
        'contracts-routing',
    ]) {
        const preflight = selection.projects.find(
            (project) => project.name === `${product}-preflight`
        )!
        const api = selection.projects.find(
            (project) => project.name === `${product}-api`
        )!
        expect(preflight.default).toBe(false)
        expect(preflight.metadata).toMatchObject({ product, layer: 'setup' })
        expect(api.default).toBe(true)
        expect(api.dependencies).toEqual([preflight.name])
        expect(api.metadata).toMatchObject({ product, layer: 'api' })
        expect(preflight.grep!.toString()).toContain(`@preflight:${product}`)
    }
    expect(
        selection.projects.find((project) => project.name === 'platform')
            ?.default
    ).toBe(false)
    expect(selection.bypassSurfaces).toEqual(['contracts-routing.api'])
    expect(selection.unavailableSurfaces).toContain('express-recoveries.api')
    expect(selection.unavailableSurfaces).toContain(
        'uap-standard-proxy.config-ui'
    )
})

test('eligible flows add their simulator and all product preflights', () => {
    const selection = buildProjects(local, {})
    const find = (name: string) =>
        selection.projects.find((project) => project.name === name)
    expect(find('provider-simulator')?.default).toBe(false)
    expect(find('provider-simulator')?.metadata?.requires).toEqual([
        'SIM_ADMIN_URL',
        'SIM_PROVIDER_BASE_URL',
    ])
    expect(find('provider-simulator')?.testMatch).toEqual([
        '**/_setup/provider-simulator.setup.ts',
        '**/_setup/tmis-simulator-contract.setup.ts',
    ])
    expect(find('cross-product')?.dependencies).toEqual([
        'provider-simulator',
        'contracts-routing-preflight',
        'uap-standard-proxy-preflight',
        'transformer-preflight',
    ])
    expect(find('cross-product')?.workers).toBe(1)
    const concurrent = {
        ...local,
        bindings: {
            ...local.bindings,
            'contracts-routing.api': {
                ...local.bindings['contracts-routing.api'],
                serialRequests: false,
            },
        },
    }
    expect(
        buildProjects(concurrent, {}).projects.find(
            (project) => project.name === 'cross-product'
        )?.workers
    ).toBeUndefined()
    expect(find('seed')?.default).toBe(false)
    const unavailable = {
        ...local,
        bindings: {
            ...local.bindings,
            'transformer.api': { available: false },
        },
    }
    expect(
        buildProjects(unavailable, {}).projects.some(
            (project) => project.name === 'cross-product'
        )
    ).toBe(false)
})

test('product and layer filters keep only eligible flows', () => {
    const product = buildProjects(local, { TEST_PRODUCTS: 'transformer' })
    expect(
        product.projects.some((project) => project.name === 'cross-product')
    ).toBe(true)
    expect(
        product.projects.some(
            (project) => project.name === 'uap-standard-proxy-api'
        )
    ).toBe(false)
    const apiOnly = buildProjects(local, { TEST_LAYERS: 'api' })
    expect(
        apiOnly.projects.some((project) => project.name === 'cross-product')
    ).toBe(false)
    expect(
        apiOnly.projects.some(
            (project) => project.name === 'provider-simulator'
        )
    ).toBe(false)
    const plannedOnly = buildProjects(local, {
        TEST_PRODUCTS: 'express-recoveries',
        TEST_LAYERS: 'cross-product',
    })
    expect(plannedOnly.projects.map((project) => project.name)).toEqual([
        'empty-selection',
    ])
})

test('a registered product gains projects without changes to existing suites', () => {
    const productId = 'example-product' as ProductId
    const surfaceId = 'example-product.api' as SurfaceId
    const product: Product = {
        id: productId,
        name: 'Example product',
        owner: 'Example',
        identities: [],
        surfaces: [
            {
                id: surfaceId,
                product: productId,
                kind: 'api',
                health: {
                    path: '/health',
                    expectStatus: 200,
                    timeoutMs: 1000,
                },
            },
        ],
    }
    const environment = {
        ...local,
        bindings: {
            ...local.bindings,
            [surfaceId]: {
                available: true,
                baseUrl: 'http://localhost:5003',
            },
        },
    }
    products.push(product)
    try {
        const projects = buildProjects(environment, {
            TEST_PRODUCTS: productId,
            TEST_LAYERS: 'api',
        }).projects
        expect(projects.map((project) => project.name)).toEqual([
            'example-product-preflight',
            'example-product-api',
        ])
        expect(projects[1].dependencies).toEqual(['example-product-preflight'])
        expect(projects[1].testMatch).toBe(
            '**/example-product/api/**/*.spec.ts'
        )
    } finally {
        products.splice(products.indexOf(product), 1)
    }
})
