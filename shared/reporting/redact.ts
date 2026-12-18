const sensitiveValues = new Set<string>()

export function registerSensitiveValue(value: string): void {
    if (value) sensitiveValues.add(value)
}

export function redactEvidence(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redactEvidence)
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([name, item]) => [
                name,
                /authorization|cookie|secret|password|token|api[-_]?key/i.test(
                    name
                )
                    ? '[redacted]'
                    : redactEvidence(item),
            ])
        )
    }
    if (typeof value !== 'string') return value
    let result = value
    for (const [name, secret] of Object.entries(process.env)) {
        if (/_SECRET$|_PASSWORD$|_TOKEN$/.test(name) && secret) {
            result = result.split(secret).join('[redacted]')
        }
    }
    for (const secret of sensitiveValues) {
        result = result.split(secret).join('[redacted]')
    }
    return result
        .replace(
            /(\b[\w-]*(?:secret|password|token|authorization|cookie|api[-_]?key)[\w-]*["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&,;}]+)/gi,
            '$1[redacted]'
        )
        .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
        .replace(
            /\beyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+){1,2}/g,
            '[redacted]'
        )
}
