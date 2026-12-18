import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import type { APIRequestContext } from '@playwright/test'
import { test, expect } from '@fixtures'
import { settings } from '@config'

test.describe.serial('surface context fixture', () => {
    let server: Server
    let previous: string | undefined
    let context: APIRequestContext

    test.beforeAll(async () => {
        server = createServer((req, res) => {
            res.writeHead(
                req.headers.authorization === 'Bearer local' ? 200 : 401
            )
            res.end()
        })
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject)
            server.listen(0, '127.0.0.1', resolve)
        })
        const binding = settings.environment.bindings['contracts-routing.api']
        previous = binding.baseUrl
        binding.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    })

    test.afterAll(async () => {
        settings.environment.bindings['contracts-routing.api'].baseUrl =
            previous
        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve()))
        )
    })

    test('creates a context for the selected surface', async ({
        surfaceContext,
    }) => {
        context = await surfaceContext('contracts-routing.api')
        expect((await context.get('/')).status()).toBe(200)
    })

    test('disposes contexts at the end of each test', async () => {
        await expect(context.get('/')).rejects.toThrow(/disposed|closed/i)
    })
})
