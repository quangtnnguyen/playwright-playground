/**
 * Behaviour the current stack is known not to meet, as `<id>: <description>`. A row with
 * `knownGap` runs as an expected failure and fails once the gap no longer reproduces.
 * The gaps carried over from the legacy suite (uap-header-fix, uap-error-reserved,
 * resolution-text) no longer reproduce on the current stack and were removed.
 */
export const knownGaps = {} as const satisfies Record<string, string>

export type KnownGapId = keyof typeof knownGaps
