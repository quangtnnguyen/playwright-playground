import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import ts from 'typescript'
import { test, expect } from '@fixtures'
import { products } from '@products/registry'

function files(directory: string, suffix: string): string[] {
    if (!existsSync(directory)) return []
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name)
        return entry.isDirectory()
            ? files(file, suffix)
            : file.endsWith(suffix)
              ? [file]
              : []
    })
}

function hasCall(node: ts.Node, name: string): boolean {
    let found = false
    function walk(current: ts.Node): void {
        if (
            ts.isCallExpression(current) &&
            ts.isIdentifier(current.expression) &&
            current.expression.text === name
        )
            found = true
        if (!found) ts.forEachChild(current, walk)
    }
    walk(node)
    return found
}

test('creating clients and raw create tests record resources', () => {
    const root = process.cwd()
    for (const product of products) {
        for (const file of files(
            path.join(root, 'products', product.id, 'api'),
            '.requests.ts'
        )) {
            const source = ts.createSourceFile(
                file,
                readFileSync(file, 'utf8'),
                ts.ScriptTarget.Latest,
                true
            )
            function check(node: ts.Node): void {
                if (
                    ts.isVariableDeclaration(node) &&
                    ts.isIdentifier(node.name) &&
                    (/^create[A-Z]/.test(node.name.text) ||
                        node.name.text === 'onboardProvider') &&
                    node.initializer
                ) {
                    expect(
                        hasCall(node.initializer, 'trackResource'),
                        `${file}: ${node.name.text}`
                    ).toBe(true)
                }
                ts.forEachChild(node, check)
            }
            check(source)
        }
    }

    for (const scope of [
        ...products.map((product) => product.id),
        'cross-product',
    ]) {
        for (const file of files(path.join(root, 'tests', scope), '.spec.ts')) {
            const source = ts.createSourceFile(
                file,
                readFileSync(file, 'utf8'),
                ts.ScriptTarget.Latest,
                true
            )
            const variables = new Map<string, string>()
            function collect(node: ts.Node): void {
                if (
                    ts.isVariableDeclaration(node) &&
                    ts.isIdentifier(node.name) &&
                    node.initializer
                ) {
                    variables.set(
                        node.name.text,
                        node.initializer.getText(source)
                    )
                }
                ts.forEachChild(node, collect)
            }
            collect(source)
            function check(node: ts.Node): void {
                if (ts.isCallExpression(node)) {
                    const callee = node.expression.getText(source)
                    const callback = node.arguments.find(
                        (
                            arg
                        ): arg is ts.ArrowFunction | ts.FunctionExpression =>
                            ts.isArrowFunction(arg) ||
                            ts.isFunctionExpression(arg)
                    )
                    if (
                        /^test(?:\.(?:only|skip|fixme|fail))?$/.test(callee) &&
                        callback
                    ) {
                        let creates = false
                        function inspect(current: ts.Node): void {
                            if (
                                ts.isCallExpression(current) &&
                                ts.isPropertyAccessExpression(
                                    current.expression
                                ) &&
                                current.expression.name.text === 'post' &&
                                current.arguments[0]
                            ) {
                                const target = current.arguments[0]
                                const route =
                                    target.getText(source) +
                                    (ts.isIdentifier(target)
                                        ? (variables.get(target.text) ?? '')
                                        : '')
                                if (
                                    /(?:providers|integrators|api-configs|mappers|provider-endpoints|snapshots)/i.test(
                                        route
                                    ) ||
                                    (scope === 'transformer' &&
                                        /configs/i.test(route))
                                ) {
                                    creates = true
                                }
                            }
                            ts.forEachChild(current, inspect)
                        }
                        inspect(callback.body)
                        if (creates) {
                            expect(
                                hasCall(callback.body, 'trackResource'),
                                `${file}: ${node.arguments[0]?.getText(source)}`
                            ).toBe(true)
                        }
                        return
                    }
                }
                ts.forEachChild(node, check)
            }
            check(source)
        }
    }
})
