import { relationshipMap } from '@relationships/map'

function cell(value: string): string {
    return value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
}

export function renderRelationshipMap(): string {
    const lines = [
        '# Product relationships',
        '',
        '> Generated from `relationships/map.ts`; run `npm run relationships:doc` to update.',
        '',
        '## Relationships',
        '',
        '| ID | Caller | Callee | Purpose | Interface | Status | Environments | Flows |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ]
    for (const relation of relationshipMap.relationships) {
        lines.push(
            `| ${[
                relation.id,
                relation.caller,
                relation.callee,
                relation.purpose,
                relation.interface,
                relation.status,
                relation.environments.join(', ') || '-',
                relation.coveredBy.join(', ') || '-',
            ]
                .map(cell)
                .join(' | ')} |`
        )
    }
    lines.push('', '## Flows', '')
    for (const flow of relationshipMap.flows) {
        lines.push(`### ${cell(flow.id)}: ${cell(flow.title)}`, '')
        for (const hop of flow.hops) {
            lines.push(
                `- ${cell(hop.caller)} -> ${cell(hop.callee)}: ${cell(hop.operation)}; observed through ${cell(hop.observable)}.`
            )
        }
        lines.push('', `Prerequisites: ${flow.prerequisites.join(', ')}.`)
        if (flow.casePrerequisites.length)
            lines.push(
                `Case prerequisites (checked only by the cases that need them): ${flow.casePrerequisites.join(', ')}.`
            )
        lines.push('')
    }
    lines.push('## Prerequisites per environment', '')
    for (const [environment, prerequisites] of Object.entries(
        relationshipMap.prerequisites
    )) {
        lines.push(
            `### ${cell(environment)}`,
            '',
            '| ID | Prerequisite | Owner | Check | Seed action | Surfaces |',
            '| --- | --- | --- | --- | --- | --- |'
        )
        for (const item of prerequisites) {
            lines.push(
                `| ${[item.id, item.description, item.owner, item.verify, item.seed, item.surfaces.join(', ') || '-'].map(cell).join(' | ')} |`
            )
        }
        lines.push('')
    }
    return `${lines.join('\n')}\n`
}
