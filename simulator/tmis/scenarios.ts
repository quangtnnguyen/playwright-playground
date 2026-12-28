import {
    agreement,
    cancelAccepted,
    found,
    noAgreements,
    quote,
    type TmisReply,
} from '@simulator/tmis/replies'

/** The replies registered for one VIN. */
export interface TmisScenario {
    vin: string
    search: { firstPass: TmisReply; secondPass?: TmisReply }
    quote?: TmisReply
    cancel?: TmisReply
}

/**
 * What a case states: only the replies that differ from `happyPath()`.
 * `secondPass: 'same'` repeats the first-pass reply for pass `Y`; `'none'` registers nothing, so
 * an unexpected call gets the simulator's `501 not scripted`.
 */
export interface ScenarioSpec {
    search?: { firstPass?: TmisReply; secondPass?: TmisReply | 'same' }
    quote?: TmisReply | 'none'
    cancel?: TmisReply | 'none'
}

/** Search finds `agreement()`, the quote refunds 250.00, the cancel is accepted. */
export function happyPath(): {
    search: { firstPass: TmisReply }
    quote: TmisReply
    cancel: TmisReply
} {
    return {
        search: { firstPass: found(agreement()) },
        quote: quote(),
        cancel: cancelAccepted(),
    }
}

/** `spec` merged over `happyPath()` for one VIN. */
export function scenarioFor(
    vin: string,
    spec: ScenarioSpec = {}
): TmisScenario {
    const base = happyPath()
    const firstPass = spec.search?.firstPass ?? base.search.firstPass
    const second = spec.search?.secondPass
    const scenario: TmisScenario = { vin, search: { firstPass } }
    if (second)
        scenario.search.secondPass = second === 'same' ? firstPass : second
    const quoteReply = spec.quote ?? base.quote
    if (quoteReply !== 'none') scenario.quote = quoteReply
    const cancelReply = spec.cancel ?? base.cancel
    if (cancelReply !== 'none') scenario.cancel = cancelReply
    return scenario
}

/** Empty search on both passes and nothing else: used by the live-route probe. */
export function emptySearch(vin: string): TmisScenario {
    return {
        vin,
        search: { firstPass: noAgreements(), secondPass: noAgreements() },
    }
}
