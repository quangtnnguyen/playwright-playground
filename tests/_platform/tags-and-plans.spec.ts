import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import ts from 'typescript'
import { test, expect } from '@fixtures'
import { products } from '@products/registry'
import { flowProducts, relationshipMap } from '@relationships/map'

function specFiles(directory: string): string[] {
    if (!existsSync(directory)) return []
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name)
        return entry.isDirectory()
            ? specFiles(file)
            : entry.name.endsWith('.spec.ts')
              ? [file]
              : []
    })
}

function member(node: ts.Expression): string {
    if (ts.isIdentifier(node)) return node.text
    if (ts.isPropertyAccessExpression(node))
        return `${member(node.expression)}.${node.name.text}`
    return ''
}

function directTestImports(text: string): string[] {
    const source = ts.createSourceFile(
        'sample.spec.ts',
        text,
        ts.ScriptTarget.Latest,
        true
    )
    const found = new Set<string>()
    const namespaces = new Set<string>()
    function record(name: string): void {
        if (name === 'test' || name === 'expect') found.add(name)
    }
    function walk(node: ts.Node): void {
        if (
            ts.isImportDeclaration(node) &&
            ts.isStringLiteral(node.moduleSpecifier) &&
            node.moduleSpecifier.text === '@playwright/test' &&
            node.importClause &&
            !node.importClause.isTypeOnly
        ) {
            const bindings = node.importClause.namedBindings
            if (bindings && ts.isNamedImports(bindings)) {
                for (const item of bindings.elements) {
                    if (!item.isTypeOnly) {
                        record((item.propertyName ?? item.name).text)
                    }
                }
            } else if (bindings && ts.isNamespaceImport(bindings)) {
                namespaces.add(bindings.name.text)
            }
        }
        if (
            ts.isVariableDeclaration(node) &&
            ts.isObjectBindingPattern(node.name) &&
            node.initializer &&
            ts.isCallExpression(node.initializer) &&
            ts.isIdentifier(node.initializer.expression) &&
            node.initializer.expression.text === 'require' &&
            node.initializer.arguments.length === 1 &&
            ts.isStringLiteral(node.initializer.arguments[0]) &&
            node.initializer.arguments[0].text === '@playwright/test'
        ) {
            for (const item of node.name.elements) {
                if (ts.isIdentifier(item.name)) {
                    record(
                        item.propertyName && ts.isIdentifier(item.propertyName)
                            ? item.propertyName.text
                            : item.name.text
                    )
                }
            }
        }
        if (
            ts.isPropertyAccessExpression(node) &&
            ts.isIdentifier(node.expression) &&
            namespaces.has(node.expression.text)
        ) {
            record(node.name.text)
        }
        ts.forEachChild(node, walk)
    }
    walk(source)
    return [...found]
}

function tagsFrom(node: ts.CallExpression): string[] {
    const option = node.arguments.find(ts.isObjectLiteralExpression)
    const property = option?.properties.find(
        (item): item is ts.PropertyAssignment =>
            ts.isPropertyAssignment(item) && item.name.getText() === 'tag'
    )
    if (!property) return []
    const values = ts.isArrayLiteralExpression(property.initializer)
        ? property.initializer.elements
        : [property.initializer]
    return values.flatMap((value) =>
        ts.isStringLiteralLike(value) ? [value.text] : []
    )
}

type DeclaredCase = { title: string; tags: string[]; sections: string[] }

function casesFromText(file: string, text: string): DeclaredCase[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const found: DeclaredCase[] = []
    function walk(
        node: ts.Node,
        inherited: string[],
        sections: string[]
    ): void {
        if (ts.isCallExpression(node)) {
            const name = member(node.expression)
            const title = node.arguments[0]
            const callback = node.arguments.find(
                (arg): arg is ts.ArrowFunction | ts.FunctionExpression =>
                    ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)
            )
            const literal =
                title && ts.isStringLiteralLike(title) ? title.text : ''
            const tags = [
                ...inherited,
                ...tagsFrom(node),
                ...(literal.match(/@[a-z0-9:-]+/gi) ?? []),
            ]
            if (
                /^test\.describe(?:\.(?:serial|parallel|only|skip))?$/.test(
                    name
                ) &&
                callback
            ) {
                const section = literal.match(
                    /^(\d+)(?:\.\d+)?(?:\.|\s|—)/
                )?.[1]
                walk(
                    callback.body,
                    tags,
                    section ? [...sections, section] : sections
                )
                return
            }
            if (
                /^test(?:\.(?:only|skip|fixme|fail))?$/.test(name) &&
                literal &&
                callback
            ) {
                found.push({
                    title: literal,
                    tags: [...new Set(tags)],
                    sections,
                })
                return
            }
        }
        ts.forEachChild(node, (child) => walk(child, inherited, sections))
    }
    walk(source, [], [])
    return found
}

function cases(file: string): DeclaredCase[] {
    return casesFromText(file, readFileSync(file, 'utf8'))
}

function groupingProblems(plan: string, declared: DeclaredCase[]): string[] {
    const sections = new Map<string, string>()
    let current = ''
    for (const line of plan.split(/\r?\n/)) {
        const heading = line.match(/^##\s+(\d+)\./)
        if (heading) current = heading[1]
        const item = line.match(/^#{2,6}\s+(TC-(\d+)\.\d+)\b/)
        if (item) sections.set(item[1], current)
    }
    return declared.flatMap(({ title, sections: groups }) => {
        const match = title.match(/^(TC-(\d+)\.\d+)\b/)
        if (!match) return [`${title}: missing case ID`]
        const section = sections.get(match[1])
        return section === match[2] && groups.at(-1) === section
            ? []
            : [`${match[1]}: numbered plan section and describe group differ`]
    })
}

function missingFlowProducts(flowId: string, tags: string[]): string[] {
    const flow = relationshipMap.flows.find((item) => item.id === flowId)
    if (!flow) throw new Error(`Unknown flow: ${flowId}`)
    return flowProducts(flow).filter((product) => !tags.includes(`@${product}`))
}

test('product suites have plans, matching case IDs, and inherited tags', () => {
    const root = path.resolve('tests')
    const scopes = [...products.map((product) => product.id), 'cross-product']
    for (const scope of scopes) {
        for (const file of specFiles(path.join(root, scope))) {
            const relative = path.relative(root, file).split(path.sep)
            const layer =
                scope === 'cross-product' ? 'cross-product' : relative[1]
            expect(['api', 'ui', 'cross-product'], file).toContain(layer)
            const plan = file.replace(/\.spec\.ts$/, '.plan.md')
            expect(existsSync(plan), `${file}: missing plan`).toBe(true)
            const declared = cases(file)
            const planText = readFileSync(plan, 'utf8')
            expect(
                declared.length,
                `${file}: no test cases discovered`
            ).toBeGreaterThan(0)
            const caseIds = declared.map(({ title, tags }) => {
                const match = title.match(/^TC-\d+\.\d+\b/)
                expect(
                    match,
                    `${file}: test title lacks a case ID: ${title}`
                ).not.toBeNull()
                expect(tags, `${file}: ${title}`).toContain(`@${layer}`)
                if (scope === 'cross-product') {
                    expect(tags).toContain(`@flow:${relative[1]}`)
                    expect(missingFlowProducts(relative[1], tags)).toEqual([])
                } else {
                    expect(tags, `${file}: ${title}`).toContain(`@${scope}`)
                }
                expect(
                    tags.filter(
                        (tag) => tag === '@smoke' || tag === '@regression'
                    )
                ).toHaveLength(1)
                return match![0]
            })
            const planIds = [
                ...planText.matchAll(/^#{2,6}\s+(TC-\d+\.\d+)\b/gm),
            ].map((match) => match[1])
            expect(
                [...new Set(caseIds)].sort(),
                `${file}: case IDs differ from plan`
            ).toEqual([...new Set(planIds)].sort())
            expect(groupingProblems(planText, declared), file).toEqual([])
        }
    }
})

test('plan grouping checks reject missing or mismatched numbered sections', () => {
    const plan = '## 1. Availability\n### TC-1.1 — Case\n'
    const valid = casesFromText(
        'sample.spec.ts',
        "test.describe('1. Availability', () => { test('TC-1.1 — Case', () => {}) })"
    )
    const missing = casesFromText(
        'sample.spec.ts',
        "test.describe('Availability', () => { test('TC-1.1 — Case', () => {}) })"
    )
    const wrong = casesFromText(
        'sample.spec.ts',
        "test.describe('2. Other', () => { test('TC-1.1 — Case', () => {}) })"
    )
    expect(groupingProblems(plan, valid)).toEqual([])
    expect(groupingProblems(plan, missing)).not.toEqual([])
    expect(groupingProblems(plan, wrong)).not.toEqual([])
})

test('flow tag checks require every involved product', () => {
    expect(
        missingFlowProducts('cr-cancellation', ['@contracts-routing'])
    ).toEqual(expect.arrayContaining(['uap-standard-proxy', 'transformer']))
    expect(
        missingFlowProducts('cr-cancellation', [
            '@contracts-routing',
            '@uap-standard-proxy',
            '@transformer',
        ])
    ).toEqual([])
})

test('fixture import check detects direct Playwright test and expect imports', () => {
    expect(
        directTestImports(
            "import { test as base, expect, type Page } from '@playwright/test'"
        )
    ).toEqual(['test', 'expect'])
    expect(
        directTestImports(
            "import { test, expect } from '@fixtures'; import type { Page } from '@playwright/test'"
        )
    ).toEqual([])
    expect(
        directTestImports(
            "const { test, expect: check } = require('@playwright/test')"
        )
    ).toEqual(['test', 'expect'])
    expect(
        directTestImports(
            "import * as pw from '@playwright/test'; pw.test('case', () => {})"
        )
    ).toEqual(['test'])
})

test('all specs import test and expect from the fixture barrel', () => {
    for (const file of specFiles(path.resolve('tests'))) {
        expect(directTestImports(readFileSync(file, 'utf8')), file).toEqual([])
    }
})
