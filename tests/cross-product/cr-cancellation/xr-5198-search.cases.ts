import {
    agreement,
    cancellation,
    dropped,
    errorList,
    found,
    httpError,
    noAgreements,
    notFound,
    reply,
    searchFailed,
    slow,
} from '@simulator/tmis/replies'
import {
    CASE_VIN,
    CORRELATION,
    MAZDA_PROVIDER,
    UNCONFIGURED_LENDER,
    type CancellationCase,
    type ExpectedOutcome,
} from '@tests/cross-product/cr-cancellation/case-table'

export const suiteTags = ['@xr-5198'] as const

export const sections = {
    1: 'Matching',
    3: 'Status groups',
    4: 'Name tie-break',
    5: 'The chosen agreement is quoted',
    6: 'Second pass',
    7: 'No second pass',
    8: 'Search failures',
    9: 'Retry later',
    10: 'Errors',
    11: 'Agreements with errors',
    12: 'A failed search has no contract or quote',
    13: 'What reaches TMIS',
} as const

/** A result that ends at the search: no contract, quote, or cancel. */
function noQuote(expect: ExpectedOutcome): ExpectedOutcome {
    return {
        contract: null,
        quote: null,
        cancelCallStatus: 'not_sent',
        ...expect,
        calls: { quote: 0, cancel: 0, ...expect.calls },
    }
}

const quoted = { quotedAgreement: 'PWT00001', calls: { quote: 1 } } as const
const noneMatched = {
    outcome: 'search_failed',
    reasonCode: 'NONE_MATCHED_CRITERIA',
    calls: { search: 2 },
} as const
const multipleMatched = {
    outcome: 'search_failed',
    reasonCode: 'MULTIPLE_MATCHED',
    message: 'Multiple Contracts for VIN matched criteria',
    calls: { search: 1 },
} as const
/** Product type GAP never matches the request's VSC contract. */
const NO_MATCH = { productType: 'GAP' } as const
/** The first tenant's (T001) Lexus provider. */
const LEXUS_PROVIDER = '14868882622884533874'
const NAME_DATA =
    'name tie-break uses the repository customer PWT Sample (first PWT, last Sample)'

export const rows: readonly CancellationCase[] = [
    // AC01 matching
    {
        id: 'TC-1.1',
        title: 'Product type matches in any case',
        purpose: 'smoke',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-product-type-matches-in-any-case',
        request: { productType: 'vsc' },
        tmis: {},
        expect: { ...quoted, calls: { search: 1, quote: 1 } },
    },
    {
        id: 'TC-1.2',
        title: 'Retail cost 75 apart matches',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-retail-cost-75-apart-matches',
        tmis: {
            search: { firstPass: found(agreement({ retailPrice: 1075 })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.3',
        title: 'Retail cost 75.01 apart does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-retail-cost-75-01-apart-does-not-match',
        tmis: {
            search: {
                firstPass: found(agreement({ retailPrice: 1075.01 })),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    {
        id: 'TC-1.4',
        title: 'Null retail cost on the contract is skipped',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-null-retail-cost-on-the-contract-is-skipped',
        request: { retailCost: null },
        tmis: {
            search: { firstPass: found(agreement({ retailPrice: 5000 })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.5',
        title: 'Missing retail price on the agreement is skipped',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-missing-retail-price-on-the-agreement-is-skipped',
        tmis: {
            search: { firstPass: found(agreement({ retailPrice: undefined })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.6',
        title: 'Sale date 14 days apart matches',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-sale-date-14-days-apart-matches',
        tmis: {
            search: {
                firstPass: found(agreement({ effectiveDate: '2024-01-29' })),
            },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.7',
        title: 'Sale date 15 days apart does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-sale-date-15-days-apart-does-not-match',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        effectiveDate: '2024-01-30',
                        purchaseDate: '2024-01-30',
                    })
                ),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    {
        id: 'TC-1.8',
        title: 'Null contract date skips the date check',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-null-contract-date-skips-the-date-check',
        request: { contractDate: null },
        tmis: {
            search: {
                firstPass: found(agreement({ effectiveDate: '2010-01-01' })),
            },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.9',
        title: 'Agreement without a sale date does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: 'XR-5198-AC01-search-agreement-without-sale-date-does-not-match',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        effectiveDate: undefined,
                        purchaseDate: undefined,
                    })
                ),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    {
        id: 'TC-1.10',
        title: 'Product type EWT matches EWU',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'EWT' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'EWU' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.11',
        title: 'Product type MNT matches PPM',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'MNT' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'PPM' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.12',
        title: 'Product type PPM matches PPM',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'PPM' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'PPM' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.13',
        title: 'Product type TW matches TWL',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'TW' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'TWL' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.14',
        title: 'Product type TW matches TWP',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'TW' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'TWP' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.15',
        title: 'Product type GAP matches GAP',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'GAP' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'GAP' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.16',
        title: 'Product type KEY matches KEY',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        request: { productType: 'KEY' },
        tmis: {
            search: { firstPass: found(agreement({ productType: 'KEY' })) },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.17',
        title: 'Purchase date 14 days apart matches without an effective date',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        effectiveDate: undefined,
                        purchaseDate: '2024-01-29',
                    })
                ),
            },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.18',
        title: 'Purchase date 15 days apart does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        effectiveDate: undefined,
                        purchaseDate: '2024-01-30',
                    })
                ),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    // AC03 status groups: the first agreement in the reply is the one that must lose
    {
        id: 'TC-1.19',
        title: 'Retail cost 75 below matches',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: { search: { firstPass: found(agreement({ retailPrice: 925 })) } },
        expect: quoted,
    },
    {
        id: 'TC-1.20',
        title: 'Retail cost 75.01 below does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(agreement({ retailPrice: 924.99 })),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    {
        id: 'TC-1.21',
        title: 'Sale date 14 days earlier matches',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(agreement({ effectiveDate: '2024-01-01' })),
            },
        },
        expect: quoted,
    },
    {
        id: 'TC-1.22',
        title: 'Sale date 15 days earlier does not match',
        purpose: 'regression',
        ac: 'AC01',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        effectiveDate: '2023-12-31',
                        purchaseDate: '2023-12-31',
                    })
                ),
                secondPass: 'same',
            },
        },
        expect: noQuote(noneMatched),
    },
    {
        id: 'TC-3.1',
        title: 'Active wins over a rejected agreement',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5198-AC03-search-active-wins-over-a-rejected-agreement',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00002', status: 'Rejected' }),
                    agreement()
                ),
            },
        },
        expect: {
            ...quoted,
            contract: { agreementNumber: 'PWT00001', mappedStatus: 'Active' },
        },
    },
    {
        id: 'TC-3.2',
        title: 'Cancelled wins over expired',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5198-AC03-search-cancelled-wins-over-expired',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00002', status: 'Expired' }),
                    agreement({
                        status: 'Cancelled',
                        cancellationDetails: cancellation(),
                    })
                ),
            },
        },
        expect: {
            outcome: 'not_cancelled',
            reasonCode: 'ALREADY_CANCELLED',
            calls: { cancel: 0 },
            contract: {
                agreementNumber: 'PWT00001',
                mappedStatus: 'Cancelled',
            },
        },
    },
    {
        id: 'TC-3.3',
        title: 'Unrecognised status comes after cancelled and expired',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5198-AC03-search-unrecognised-status-comes-after-cancelled-and-expired',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00002', status: 'Pending Review' }),
                    agreement({ status: 'Expired' })
                ),
            },
        },
        expect: {
            ...quoted,
            contract: { agreementNumber: 'PWT00001', mappedStatus: 'Expired' },
        },
    },
    {
        id: 'TC-3.4',
        title: 'Voided comes last',
        purpose: 'regression',
        ac: 'AC03',
        legacy: 'XR-5198-AC03-search-voided-comes-last [injected]',
        hook: 'voided-search',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'V00000002',
                        status: 'Pending Review',
                        customerName: 'Other Person',
                    }),
                    agreement({
                        status: 'Pending Review',
                        customerName: 'Another Person',
                    })
                ),
            },
        },
        expect: quoted,
        rewritten:
            'the second agreement keeps number V00000002 because the voided-search hook keys on it',
    },
    {
        id: 'TC-3.5',
        title: 'Active wins over cancelled',
        purpose: 'regression',
        ac: 'AC03',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        status: 'Cancelled',
                        cancellationDetails: cancellation(),
                    }),
                    agreement()
                ),
            },
        },
        expect: {
            ...quoted,
            contract: { agreementNumber: 'PWT00001', mappedStatus: 'Active' },
        },
    },
    // AC04 name tie-break: two Active matches
    {
        id: 'TC-4.1',
        title: 'Name first-last breaks the tie',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5198-AC04-search-name-first-last-breaks-the-tie',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement()
                ),
            },
        },
        expect: quoted,
        rewritten: NAME_DATA,
    },
    {
        id: 'TC-4.2',
        title: 'Name last-first breaks the tie',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5198-AC04-search-name-last-first-breaks-the-tie',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'Sample PWT' })
                ),
            },
        },
        expect: quoted,
        rewritten: NAME_DATA,
    },
    {
        id: 'TC-4.3',
        title: 'Name compare ignores case and spaces',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5198-AC04-search-name-compare-ignores-case-and-spaces',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: '  pwt SAMPLE ' })
                ),
            },
        },
        expect: quoted,
        rewritten: NAME_DATA,
    },
    {
        id: 'TC-4.4',
        title: 'No name match leaves multiple matched',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5198-AC04-search-no-name-match-leaves-multiple-matched',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'Another Person' })
                ),
            },
        },
        expect: noQuote(multipleMatched),
    },
    {
        id: 'TC-4.5',
        title: 'Both names match is multiple matched',
        purpose: 'regression',
        ac: 'AC04',
        legacy: 'XR-5198-AC04-search-both-names-match-is-multiple-matched',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00002' }),
                    agreement()
                ),
            },
        },
        expect: noQuote(multipleMatched),
    },
    {
        id: 'TC-4.6',
        title: 'Blank agreement name does not match',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00002', customerName: '' }),
                    agreement()
                ),
            },
        },
        expect: quoted,
    },
    {
        id: 'TC-4.7',
        title: 'Later status groups are not tried by name',
        purpose: 'regression',
        ac: 'AC04',
        legacy: [],
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({
                        number: 'PWT00003',
                        customerName: 'Another Person',
                    }),
                    agreement({ status: 'Cancelled' })
                ),
            },
        },
        expect: noQuote(multipleMatched),
    },
    // AC05 the chosen agreement is quoted
    {
        id: 'TC-5.1',
        title: 'The chosen agreement is quoted',
        purpose: 'regression',
        ac: 'AC05',
        legacy: 'XR-5198-AC05-search-the-chosen-agreement-is-quoted',
        tmis: {
            search: {
                firstPass: found(
                    agreement({ number: 'PWT00005', dealerNumber: 'PWT-D0005' })
                ),
            },
        },
        expect: {
            quotedAgreement: 'PWT00005',
            calls: { quote: 1 },
            contract: { agreementNumber: 'PWT00005' },
            quoteBody: {
                vin: CASE_VIN,
                dealerNumber: 'PWT-D0005',
                agreementCancelQuoteRequests: [
                    { agreementNumber: 'PWT00005', productType: 'VSA' },
                ],
            },
        },
    },
    // AC06 passes
    {
        id: 'TC-6.1',
        title: 'First pass sends empty core systems',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5198-AC06-search-first-pass-sends-empty-core-systems',
        tmis: {},
        expect: { passes: [''], calls: { search: 1, quote: 1 } },
    },
    {
        id: 'TC-6.2',
        title: 'VPP0016 runs a second pass with Y',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5198-AC06-search-vpp0016-runs-a-second-pass-with-y',
        tmis: {
            search: { firstPass: notFound(), secondPass: found(agreement()) },
        },
        expect: { ...quoted, passes: ['', 'Y'] },
    },
    {
        id: 'TC-6.3',
        title: 'No agreements runs a second pass',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5198-AC06-search-no-agreements-runs-a-second-pass',
        tmis: {
            search: {
                firstPass: noAgreements(),
                secondPass: found(agreement()),
            },
        },
        expect: { ...quoted, passes: ['', 'Y'] },
    },
    {
        id: 'TC-6.4',
        title: 'None matched runs a second pass',
        purpose: 'regression',
        ac: 'AC06',
        legacy: 'XR-5198-AC06-search-none-matched-runs-a-second-pass',
        tmis: {
            search: {
                firstPass: found(agreement(NO_MATCH)),
                secondPass: found(agreement()),
            },
        },
        expect: { ...quoted, passes: ['', 'Y'] },
    },
    {
        id: 'TC-6.5',
        title: 'VPP0016 with success false runs a second pass',
        purpose: 'regression',
        ac: 'AC06',
        legacy: [],
        tmis: {
            search: {
                firstPass: searchFailed('VPP0016', 'Agreement not found.'),
                secondPass: found(agreement()),
            },
        },
        expect: { ...quoted, passes: ['', 'Y'] },
    },
    // AC07 no second pass
    {
        id: 'TC-7.1',
        title: 'No second pass after multiple matched',
        purpose: 'regression',
        ac: 'AC07',
        legacy: 'XR-5198-AC07-search-no-second-pass-after-multiple-matched',
        tmis: {
            search: {
                firstPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'Another Person' })
                ),
            },
        },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'MULTIPLE_MATCHED',
            passes: [''],
        }),
    },
    {
        id: 'TC-7.2',
        title: 'No second pass after a search error',
        purpose: 'regression',
        ac: 'AC07',
        legacy: 'XR-5198-AC07-search-no-second-pass-after-a-search-error',
        tmis: {
            search: {
                firstPass: searchFailed('VPP0001', 'Synthetic search error'),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            passes: [''],
        }),
    },
    {
        id: 'TC-7.3',
        title: 'A search error on pass two ends the search',
        purpose: 'regression',
        ac: 'AC07',
        legacy: [],
        tmis: {
            search: {
                firstPass: notFound(),
                secondPass: searchFailed('VPP0001', 'Synthetic search error'),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'VPP0001: Synthetic search error',
            passes: ['', 'Y'],
        }),
    },
    {
        id: 'TC-7.4',
        title: 'Multiple matched on pass two ends the search',
        purpose: 'regression',
        ac: 'AC07',
        legacy: [],
        tmis: {
            search: {
                firstPass: noAgreements(),
                secondPass: found(
                    agreement({
                        number: 'PWT00002',
                        customerName: 'Other Person',
                    }),
                    agreement({ customerName: 'Another Person' })
                ),
            },
        },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'MULTIPLE_MATCHED',
            passes: ['', 'Y'],
        }),
    },
    // AC08 search failures
    {
        id: 'TC-8.1',
        title: 'Not found on both passes is no contract found',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-not-found-on-both-passes-is-no-contract-found',
        tmis: { search: { firstPass: notFound(), secondPass: 'same' } },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'NO_CONTRACT_FOUND',
            message: 'VPP0016: Agreement not found.',
            passes: ['', 'Y'],
        }),
    },
    {
        id: 'TC-8.2',
        title: 'Empty on both passes is no contract found',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-empty-on-both-passes-is-no-contract-found',
        tmis: { search: { firstPass: noAgreements(), secondPass: 'same' } },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'NO_CONTRACT_FOUND',
            message: 'No contracts found for search criteria',
            passes: ['', 'Y'],
        }),
    },
    {
        id: 'TC-8.3',
        title: 'One agreement never matching is none matched',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-one-agreement-never-matching-is-none-matched',
        tmis: {
            search: {
                firstPass: found(agreement(NO_MATCH)),
                secondPass: 'same',
            },
        },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'NONE_MATCHED_CRITERIA',
            message: 'Multiple Contracts for VIN, none matched criteria',
            passes: ['', 'Y'],
        }),
    },
    {
        id: 'TC-8.4',
        title: 'success false with agreements is a search error',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-success-false-with-agreements-is-a-search-error',
        tmis: {
            search: {
                firstPass: searchFailed('VPP0001', 'Synthetic search error', {
                    agreementsSearchResponses: [agreement()],
                }),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'VPP0001: Synthetic search error',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-8.5',
        title: 'Other error code is a search error',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-other-error-code-is-a-search-error',
        tmis: {
            search: {
                firstPass: reply({
                    errors: errorList('VPP0099', 'Synthetic other error'),
                }),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'VPP0099: Synthetic other error',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-8.6',
        title: 'No error text is Unknown Error from TMIS',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-no-error-text-is-unknown-error-from-tmis',
        tmis: { search: { firstPass: searchFailed() } },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'Unknown Error from TMIS',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-8.7',
        title: 'VPP0016 with success false on pass two is no contract found',
        purpose: 'regression',
        ac: 'AC08',
        legacy: 'XR-5198-AC08-search-vpp0016-with-success-false-on-pass-two-is-no-contract-found',
        tmis: {
            search: {
                firstPass: notFound(),
                secondPass: searchFailed('VPP0016', 'Agreement not found.'),
            },
        },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'NO_CONTRACT_FOUND',
            passes: ['', 'Y'],
        }),
    },
    {
        id: 'TC-8.8',
        title: 'Agreements without a success key are a search error',
        purpose: 'regression',
        ac: 'AC08',
        legacy: [],
        knownGap: 'search-without-success',
        tmis: {
            search: {
                firstPass: reply({
                    agreementsSearchResponses: [agreement()],
                    errors: [],
                }),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_SEARCH_ERROR',
            message: 'Unknown Error from TMIS',
            calls: { search: 1 },
        }),
    },
    // AC09 retry later (the fault-code request is excluded)
    {
        id: 'TC-9.1',
        title: 'HTTP 408 is provider timeout',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5198-AC09-search-http-408-is-provider-timeout',
        tmis: {
            search: { firstPass: httpError(408, 'Synthetic request timeout') },
        },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.2',
        title: 'HTTP 429 is rate limited',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5198-AC09-search-http-429-is-rate-limited',
        tmis: { search: { firstPass: httpError(429, 'Synthetic rate limit') } },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_RATE_LIMITED',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.3',
        title: 'HTTP 503 is a temporary error',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5198-AC09-search-http-503-is-temporary-error',
        tmis: {
            search: {
                firstPass: httpError(503, 'Synthetic service unavailable'),
            },
        },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            messageIncludes: ['Synthetic service unavailable'],
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.4',
        title: 'HTTP 500 without a message uses the fallback',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5198-AC09-search-http-500-without-message-uses-the-fallback',
        tmis: { search: { firstPass: httpError(500) } },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: 'Cannot quote at this time, please try again later.',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.6',
        title: 'Transport error is a temporary error',
        purpose: 'regression',
        ac: 'AC09',
        legacy: 'XR-5198-AC09-search-transport-error-is-temporary-error',
        tmis: { search: { firstPass: dropped() } },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: '502: The upstream server returned an invalid response',
        }),
    },
    {
        id: 'TC-9.7',
        title: 'T002 HTTP 503 is a temporary error',
        purpose: 'regression',
        ac: 'AC09',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: {
            search: {
                firstPass: httpError(503, 'Synthetic service unavailable'),
            },
        },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: '503: Synthetic service unavailable',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.8',
        title: 'No answer within the search timeout is provider timeout',
        purpose: 'regression',
        ac: 'AC09',
        legacy: [],
        requires: ['P9'],
        // Contracts Routing gives up at 20 s, before the delayed reply can reach it.
        tmis: { search: { firstPass: slow(20_000, found(agreement())) } },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TIMEOUT',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-9.9',
        title: 'HTTP 503 on pass two is a temporary error',
        purpose: 'regression',
        ac: 'AC09',
        legacy: [],
        tmis: {
            search: {
                firstPass: notFound(),
                secondPass: httpError(503, 'Synthetic service unavailable'),
            },
        },
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TEMPORARY_ERROR',
            message: '503: Synthetic service unavailable',
            passes: ['', 'Y'],
        }),
    },
    // AC10 errors
    {
        id: 'TC-10.1',
        title: 'HTTP 401 is an authentication failure without a resend',
        purpose: 'regression',
        ac: 'AC10',
        legacy: 'XR-5198-AC10-search-http-401-is-auth-failure-without-resend',
        tmis: {
            search: {
                firstPass: httpError(401, 'Token Authentication Failure'),
            },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_AUTH_FAILURE',
            message: 'Token Authentication Failure',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-10.2',
        title: 'Other 4xx is a client error',
        purpose: 'regression',
        ac: 'AC10',
        legacy: 'XR-5198-AC10-search-other-4xx-is-client-error',
        tmis: {
            search: { firstPass: httpError(400, 'Synthetic bad request') },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'PROVIDER_CLIENT_ERROR',
            messageIncludes: ['Token Authentication Failure', '400'],
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-10.3',
        title: 'UAP-made error is UAP_ERROR',
        purpose: 'regression',
        ac: 'AC10',
        legacy: 'XR-5198-AC10-search-uap-made-error-is-uap-error',
        tmis: {
            search: { firstPass: found(agreement({ number: undefined })) },
        },
        expect: noQuote({
            outcome: 'error',
            reasonCode: 'UAP_ERROR',
            calls: { search: 1 },
        }),
    },
    {
        id: 'TC-10.4',
        title: 'Token failure is retry later',
        purpose: 'regression',
        ac: 'AC10',
        legacy: 'XR-5198-AC10-search-token-failure-is-retry-later',
        hook: 'token-fault-search',
        tmis: {},
        expect: noQuote({
            outcome: 'retry_later',
            reasonCode: 'PROVIDER_TOKEN_FAILURE',
            calls: { search: 0 },
        }),
    },
    // AC11 agreements and errors together
    {
        id: 'TC-11.1',
        title: 'Success with agreements and errors is used',
        purpose: 'regression',
        ac: 'AC11',
        legacy: 'XR-5198-AC11-search-success-with-agreements-and-errors-is-used',
        tmis: {
            search: {
                firstPass: reply({
                    success: true,
                    agreementsSearchResponses: [agreement()],
                    errors: errorList('VPP0099', 'Synthetic warning'),
                }),
            },
        },
        expect: quoted,
    },
    // AC12 a failed search has no contract and no quote
    {
        id: 'TC-12.1',
        title: 'Search failure has no contract, quote, or cancel',
        purpose: 'regression',
        ac: 'AC12',
        legacy: 'XR-5198-AC12-search-failure-has-no-contract-quote-or-cancel',
        tmis: { search: { firstPass: noAgreements(), secondPass: 'same' } },
        expect: noQuote({
            outcome: 'search_failed',
            reasonCode: 'NO_CONTRACT_FOUND',
            calls: { search: 2 },
        }),
    },
    // AC13 what reaches TMIS
    {
        id: 'TC-13.1',
        title: 'Search request reaches TMIS as the standard search',
        purpose: 'regression',
        ac: 'AC13',
        legacy: 'XR-5198-AC13-search-request-reaches-tmis-as-the-standard-search',
        request: { lenderId: UNCONFIGURED_LENDER },
        tmis: {},
        expect: {
            calls: { search: 1 },
            searchBody: {
                vin: CASE_VIN,
                productType: '',
                coreSystems: '',
                customerName: '',
                agreementNumber: '',
                agreementStatus: '',
            },
            headers: {
                'x-brand-id': 'T',
                'x-tenant-id': 'T001',
                'x-channel-id': 'FIS',
                'x-upstream-trace-id': CORRELATION,
            },
        },
        rewritten:
            'legacy default lender 99999999999999999 is unconfigured (channel FIS); the row sets it explicitly because our default is TMCC-FIS',
    },
    {
        id: 'TC-13.2',
        title: 'Linked lender sends the TMCC-FIS channel',
        purpose: 'regression',
        ac: 'AC13',
        legacy: [],
        tmis: {},
        expect: {
            calls: { search: 1, quote: 1, cancel: 1 },
            headers: {
                'x-brand-id': 'T',
                'x-tenant-id': 'T001',
                'x-channel-id': 'TMCC-FIS',
            },
        },
    },
    {
        id: 'TC-13.3',
        title: 'Lexus provider sends brand L and tenant T001',
        purpose: 'regression',
        ac: 'AC13',
        legacy: [],
        request: { providerId: LEXUS_PROVIDER },
        tmis: {},
        expect: {
            calls: { search: 1, quote: 1, cancel: 1 },
            headers: {
                'x-brand-id': 'L',
                'x-tenant-id': 'T001',
                'x-channel-id': 'TMCC-FIS',
            },
        },
    },
    {
        id: 'TC-13.4',
        title: 'Mazda provider sends brand M and tenant T002',
        purpose: 'regression',
        ac: 'AC13',
        legacy: [],
        request: { providerId: MAZDA_PROVIDER },
        requires: ['P7'],
        tmis: {},
        expect: {
            calls: { search: 1, quote: 1, cancel: 1 },
            headers: {
                'x-brand-id': 'M',
                'x-tenant-id': 'T002',
                'x-channel-id': 'TMCC-FIS',
            },
        },
    },
]
