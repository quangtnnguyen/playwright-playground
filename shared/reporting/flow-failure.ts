import { redactEvidence } from '@shared/reporting/redact'

export interface FlowAttachmentSink {
    attach(
        name: string,
        options: { body: string | Buffer; contentType: string }
    ): Promise<void>
}

export async function attachFlowFailure(
    info: FlowAttachmentSink,
    hop: string,
    correlationId: string
): Promise<string> {
    const header = `failing hop: ${String(redactEvidence(hop))} | correlation id: ${String(redactEvidence(correlationId))}`
    try {
        await info.attach('flow-hop.txt', {
            body: header,
            contentType: 'text/plain',
        })
    } catch {
        // The failure message still carries the hop when attachment fails.
    }
    return header
}
