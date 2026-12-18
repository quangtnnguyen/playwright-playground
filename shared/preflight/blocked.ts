import { annotateAndSkip } from '@shared/reporting/annotations'

export function markBlocked(reason: string): void {
    annotateAndSkip('blocked', reason)
}
