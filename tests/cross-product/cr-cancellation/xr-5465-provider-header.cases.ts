import {
    DROP,
    MAZDA_PROVIDER,
    type CancellationCase,
    type CaseVariant,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5465'] as const

export const sections = {
    1: 'The header is not required',
    2: 'The header is ignored',
    3: 'providerId resolution',
    5: 'Check order',
    6: 'Logs',
} as const

/*
 * `postCancellation` sends `X-Api-Provider: TMIS` by default, so every row drops it: the case is
 * the request without the header. A header variant changes only the header and must return the
 * case's status and body (`sameBodyAsCase`), except `correlationId`.
 */
const NO_HEADER = { 'X-Api-Provider': DROP } as const

/** The six providers of `Migration_20261120_SeedTmis`, all of integration TMIS. */
const TOYOTA = '14868882622884533813'
const LEXUS = '14868882622884533874'
const PREMIER = '14439473524073514518'
const GAP = '14868882622884667049'
const IBEX = '14868882622884667163'
/** A provider ID that matches no Contracts Routing record. */
const UNKNOWN_PROVIDER = '20000000000000009'
/** A header value that no other request sends, searched for in every log row. */
const HEADER_SENTINEL = 'PWT-XR5465-HEADER-VALUE'

const cancelled = {
    outcome: 'cancelled',
    reasonCode: 'CANCEL_CASE_CREATED',
    cancelCallStatus: 'sent_succeeded',
    calls: { search: 1, quote: 1, cancel: 1 },
} as const
const flowLogged = { uapCalls: ['search', 'quote', 'cancel'] } as const
/** A rejected request reaches no provider operation. */
const noCalls = { search: 0, quote: 0, cancel: 0 } as const

function notFound(providerId: string) {
    return {
        status: 404,
        title: 'Provider.NotFound',
        detail: `The provider with identifier '${providerId}' is not configured`,
    } as const
}

/** One variant per header value, each answering exactly as the case did. */
function headerVariants(
    values: readonly string[],
    calls?: CaseVariant['expect']['calls']
): CaseVariant[] {
    return values.map((value) => ({
        label: `X-Api-Provider ${JSON.stringify(value)}`,
        request: {},
        headers: { 'X-Api-Provider': value },
        expect: { sameBodyAsCase: true, ...(calls ? { calls } : {}) },
    }))
}
const noHeaderVariant: CaseVariant = {
    label: 'no X-Api-Provider',
    request: {},
    headers: NO_HEADER,
    expect: { sameBodyAsCase: true, calls: noCalls },
}

export const rows: readonly CancellationCase[] = [
    // AC01, AC09 the header is not required; the integration comes from the provider
    {
        id: 'TC-1.1',
        title: 'Toyota without the header is cancelled as with TMIS',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: [],
        headers: NO_HEADER,
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            logs: {
                ...flowLogged,
                resolved: { providerId: TOYOTA, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls),
    },
    {
        id: 'TC-1.2',
        title: 'Lexus without the header is cancelled as with TMIS',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { providerId: LEXUS },
        headers: NO_HEADER,
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            logs: {
                ...flowLogged,
                resolved: { providerId: LEXUS, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls).map((item) => ({
            ...item,
            request: { providerId: LEXUS },
        })),
    },
    {
        id: 'TC-1.3',
        title: 'Premier Protection without the header is cancelled as with TMIS',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { providerId: PREMIER },
        headers: NO_HEADER,
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Dealer',
            logs: {
                ...flowLogged,
                resolved: { providerId: PREMIER, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls).map((item) => ({
            ...item,
            request: { providerId: PREMIER },
        })),
    },
    {
        id: 'TC-1.4',
        title: 'Guaranteed Auto Protection without the header is cancelled as with TMIS',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { providerId: GAP },
        headers: NO_HEADER,
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Dealer',
            logs: {
                ...flowLogged,
                resolved: { providerId: GAP, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls).map((item) => ({
            ...item,
            request: { providerId: GAP },
        })),
    },
    {
        id: 'TC-1.5',
        title: 'IBEX without the header is cancelled as with TMIS',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { providerId: IBEX },
        headers: NO_HEADER,
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Dealer',
            logs: {
                ...flowLogged,
                resolved: { providerId: IBEX, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls).map((item) => ({
            ...item,
            request: { providerId: IBEX },
        })),
    },
    {
        id: 'TC-1.6',
        title: 'Mazda without the header is cancelled as with TMIS',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        headers: NO_HEADER,
        requires: ['P7'],
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            logs: {
                ...flowLogged,
                resolved: { providerId: MAZDA_PROVIDER, integration: 'TMIS' },
            },
        },
        variants: headerVariants(['TMIS'], cancelled.calls).map((item) => ({
            ...item,
            request: { providerId: MAZDA_PROVIDER },
        })),
    },
    // AC02, AC05, AC09 the header is ignored
    {
        id: 'TC-2.1',
        title: 'Any header value answers as no header',
        purpose: 'regression',
        ac: 'AC02',
        legacy: [],
        headers: NO_HEADER,
        tmis: {},
        expect: { ...cancelled, payee: 'Customer' },
        variants: headerVariants(
            ['TMIS', 'ALLSTATE', '', '   '],
            cancelled.calls
        ),
    },
    // AC03, AC08 providerId resolution; a 4xx sends nothing to UAP
    {
        id: 'TC-3.1',
        title: 'Unknown provider is 404 whatever the header',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { providerId: UNKNOWN_PROVIDER },
        headers: NO_HEADER,
        tmis: 'not-reached',
        expect: { ...notFound(UNKNOWN_PROVIDER), logs: { uapCalls: [] } },
        variants: headerVariants(['TMIS', 'ALLSTATE'], noCalls).map((item) => ({
            ...item,
            request: { providerId: UNKNOWN_PROVIDER },
        })),
    },
    {
        id: 'TC-3.2',
        title: 'providerId that cannot be a key is 404',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { providerId: `${TOYOTA}#X` },
        headers: NO_HEADER,
        tmis: 'not-reached',
        expect: { ...notFound(`${TOYOTA}#X`), logs: { uapCalls: [] } },
        variants: [
            { label: '64 characters', id: '9'.repeat(64) },
            { label: '65 characters', id: '9'.repeat(65) },
            { label: '100 characters', id: '9'.repeat(100) },
        ].map(({ label, id }) => ({
            label: `providerId of ${label}`,
            request: { providerId: id },
            expect: { ...notFound(id), calls: noCalls },
        })),
    },
    {
        id: 'TC-3.3',
        title: 'providerId that fails the schema is 400',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        request: { providerId: '' },
        headers: NO_HEADER,
        tmis: 'not-reached',
        expect: {
            status: 400,
            title: 'General.Validation',
            errors: ['providerId'],
            logs: { uapCalls: [] },
        },
        variants: [
            { label: 'a leading space', id: ` ${TOYOTA}` },
            { label: 'a trailing space', id: `${TOYOTA} ` },
            { label: '101 characters', id: '9'.repeat(101) },
        ].map(({ label, id }) => ({
            label: `providerId with ${label}`,
            request: { providerId: id },
            expect: {
                status: 400,
                title: 'General.Validation',
                errors: ['providerId'],
                calls: noCalls,
            },
        })),
    },
    // AC06, AC07 the checks keep their order, and none is Provider.Unsupported
    {
        id: 'TC-5.1',
        title: 'Missing token is 401 whatever the header',
        purpose: 'regression',
        ac: 'AC06',
        auth: 'missing-token',
        legacy: [],
        headers: { 'X-Api-Provider': 'ALLSTATE' },
        tmis: 'not-reached',
        expect: { status: 401, title: 'Caller.Unauthorized' },
        variants: [noHeaderVariant, ...headerVariants([''], noCalls)],
    },
    {
        id: 'TC-5.2',
        title: 'Invalid body is 400 whatever the header',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        request: { cancelReason: 'Prepaid' },
        headers: { 'X-Api-Provider': 'ALLSTATE' },
        tmis: 'not-reached',
        expect: {
            status: 400,
            title: 'General.Validation',
            errors: ['cancelReason'],
            logs: { uapCalls: [] },
        },
        variants: [
            ...[noHeaderVariant, ...headerVariants([''], noCalls)].map(
                (item) => ({ ...item, request: { cancelReason: 'Prepaid' } })
            ),
            {
                label: 'unknown provider: the schema check comes first',
                request: {
                    cancelReason: 'Prepaid',
                    providerId: UNKNOWN_PROVIDER,
                },
                expect: {
                    status: 400,
                    title: 'General.Validation',
                    errors: ['cancelReason'],
                    calls: noCalls,
                },
            },
        ],
    },
    {
        id: 'TC-5.3',
        title: 'Body that is not a JSON object is 400',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        rawBody: [],
        headers: NO_HEADER,
        tmis: 'not-reached',
        expect: {
            status: 400,
            title: 'General.Validation',
            logs: { uapCalls: [] },
        },
        variants: ['PWT text', 5].map((value) => ({
            label: `body ${JSON.stringify(value)}`,
            request: {},
            rawBody: value,
            expect: {
                status: 400,
                title: 'General.Validation' as const,
                calls: noCalls,
            },
        })),
    },
    // AC10 logs
    {
        id: 'TC-6.1',
        title: 'Header value is not logged on a cancelled request',
        purpose: 'regression',
        ac: 'AC10',
        legacy: [],
        headers: { 'X-Api-Provider': HEADER_SENTINEL },
        tmis: {},
        expect: {
            ...cancelled,
            payee: 'Customer',
            logs: {
                ...flowLogged,
                resolved: { providerId: TOYOTA, integration: 'TMIS' },
                exactRequestKeys: true,
                absentText: [HEADER_SENTINEL],
            },
        },
    },
    {
        id: 'TC-6.2',
        title: 'Header value is not logged on a rejected request',
        purpose: 'regression',
        ac: 'AC10',
        legacy: [],
        request: { providerId: UNKNOWN_PROVIDER },
        headers: { 'X-Api-Provider': HEADER_SENTINEL },
        tmis: 'not-reached',
        expect: {
            ...notFound(UNKNOWN_PROVIDER),
            logs: {
                uapCalls: [],
                exactRequestKeys: true,
                absentText: [HEADER_SENTINEL],
            },
        },
    },
]
