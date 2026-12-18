import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import ts from 'typescript'
import { test, expect } from '@fixtures'

function sourceFiles(directory: string): string[] {
    if (!existsSync(directory)) return []
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name)
        if (entry.isDirectory()) return sourceFiles(file)
        return /\.(?:ts|js|mjs|cjs)$/.test(entry.name) &&
            entry.name !== 'simulator-safety.spec.ts'
            ? [file]
            : []
    })
}

function violations(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const errors: string[] = []
    function route(node: ts.Expression | undefined): string {
        if (!node) return ''
        if (ts.isStringLiteralLike(node)) return node.text
        if (
            ts.isNewExpression(node) &&
            node.expression.getText(source) === 'URL'
        ) {
            return route(node.arguments?.[0])
        }
        return ''
    }
    function visit(node: ts.Node): void {
        if (ts.isCallExpression(node)) {
            const expression = node.expression
            if (ts.isPropertyAccessExpression(expression)) {
                if (
                    /^(?:clearAll|clearAllExceptDefault|clearAllMappings|clearAllRequests|resetAllScenarios|resetMappings)$/.test(
                        expression.name.text
                    )
                ) {
                    errors.push(`${file}: unsafe simulator reset`)
                }
                if (
                    expression.name.text === 'route' &&
                    ts.isIdentifier(expression.expression) &&
                    ['page', 'context'].includes(expression.expression.text)
                ) {
                    errors.push(`${file}: browser network route`)
                }
            }
            const target = route(node.arguments[0])
            if (target === '/__admin/reset')
                errors.push(`${file}: unsafe simulator reset`)
            const deleting =
                (ts.isPropertyAccessExpression(expression) &&
                    expression.name.text === 'delete') ||
                node.arguments.some(
                    (arg) =>
                        ts.isObjectLiteralExpression(arg) &&
                        arg.properties.some(
                            (property) =>
                                ts.isPropertyAssignment(property) &&
                                property.name.getText(source) === 'method' &&
                                ts.isStringLiteralLike(property.initializer) &&
                                property.initializer.text.toUpperCase() ===
                                    'DELETE'
                        )
                )
            if (
                deleting &&
                ['/__admin/mappings', '/__admin/requests'].includes(target)
            ) {
                errors.push(`${file}: global simulator deletion`)
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
    return errors
}

test('shared simulator and product surfaces are never globally mocked or reset', () => {
    const root = process.cwd()
    const files = ['simulator', 'fixtures', 'tests'].flatMap((directory) =>
        sourceFiles(path.join(root, directory))
    )
    expect(
        files.flatMap((file) => violations(file, readFileSync(file, 'utf8')))
    ).toEqual([])
})

test('safety scanner detects global resets and browser interception', () => {
    expect(violations('sample.ts', `sim.clearAll();`)).toHaveLength(1)
    expect(
        violations(
            'sample.ts',
            `fetch(new URL('/__admin/mappings', base), { method: 'DELETE' });`
        )
    ).toHaveLength(1)
    expect(violations('sample.ts', `page.route('**', handler);`)).toHaveLength(
        1
    )
    expect(
        violations(
            'sample.ts',
            `fetch('/__admin/mappings/abc', { method: 'DELETE' });`
        )
    ).toEqual([])
})

test('safety scanner includes the simulator gateway', () => {
    expect(sourceFiles(path.resolve('simulator'))).toContain(
        path.resolve('simulator', 'gateway.cjs')
    )
})
