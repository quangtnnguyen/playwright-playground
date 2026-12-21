import type { Environment } from '../../products/registry'

export const local: Environment = {
    id: 'local',
    allowsDataChanges: true,
    bindings: {
        'uap-standard-proxy.config-api': {
            available: true,
            baseUrl: 'http://localhost:5002',
            authMode: 'real',
            identity: 'uap-config-admin',
        },
        'uap-standard-proxy.proxy-runtime': {
            available: true,
            baseUrl: 'http://localhost:5176',
            authMode: 'real',
            identity: 'uap-integrator-contracts-routing',
        },
        'uap-standard-proxy.config-ui': { available: false },
        'transformer.api': {
            available: true,
            baseUrl: 'http://localhost:5000',
            authMode: 'real',
            identity: 'transformer-admin',
        },
        'contracts-routing.api': {
            available: true,
            baseUrl: 'http://localhost:8080',
            authMode: 'bypass',
            bypassToken: 'local',
            // fis-local serves cr-api from a single-threaded HTTPServer (scripts/local/server.py).
            serialRequests: true,
        },
        'express-recoveries.api': { available: false },
        'express-recoveries.web': { available: false },
        'express-recoveries.legacy-web': { available: false },
    },
    identityProviders: {
        'auth0-dev': {
            id: 'auth0-dev',
            tokenUrlVars: ['AUTH0_TOKEN_URL', 'AUTH_URL'],
            audienceVars: ['AUTH0_AUDIENCE', 'AUTH_AUDIENCE'],
            bodyFormat: 'json',
        },
        // The configuration API may trust its own issuer (fis-local fake auth: the scoped issuer).
        'uap-config-issuer': {
            id: 'uap-config-issuer',
            tokenUrlVars: [
                'UAP_CONFIG_TOKEN_URL',
                'AUTH0_TOKEN_URL',
                'AUTH_URL',
            ],
            audienceVars: ['AUTH0_AUDIENCE', 'AUTH_AUDIENCE'],
            bodyFormat: 'json',
        },
    },
    cleanupTargets: {
        'uap-standard-proxy': {
            connectionHint: 'mongodb://localhost:27018/?directConnection=true',
            database: 'fis-config',
            collectionPrefix: '',
        },
        transformer: {
            connectionHint: 'mongodb://localhost:27018/?directConnection=true',
            database: 'fis-config',
            collectionPrefix: 'xtrans-',
        },
    },
    simulator: {
        adminUrl: 'http://localhost:9080',
        httpsPort: 9443,
        httpsBind: '0.0.0.0',
        faultPort: 8443,
        providerBaseUrl: 'https://host.docker.internal:9443',
        repointFrom: 'https://host.docker.internal:8443',
        autostart: true,
    },
}
