import { execFileSync } from 'child_process'
import { existsSync, readFileSync, readdirSync } from 'fs'
import ts from 'typescript'
import { test, expect } from '@fixtures'

// Plain Node `.cjs` and `.mjs` files are outside this rule: Node does not read tsconfig paths.
function typescriptFiles(): string[] {
    return execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts'],
        { encoding: 'utf8' }
    )
        .split('\n')
        .filter((file) => file && existsSync(file))
}

test('TypeScript files import repository modules through tsconfig path aliases', () => {
    // A bare `shared/...` also resolves through `baseUrl`, so it is rejected like a relative path.
    const topLevel = new Set(
        readdirSync('.')
            .filter((name) => name !== 'node_modules')
            .map((name) => name.replace(/\.ts$/, ''))
    )
    const violations = typescriptFiles().flatMap((file) =>
        ts
            .preProcessFile(readFileSync(file, 'utf8'), true, true)
            .importedFiles.map((imported) => imported.fileName)
            .filter(
                (specifier) =>
                    specifier.startsWith('.') ||
                    topLevel.has(specifier.split('/')[0])
            )
            .map((specifier) => `${file}: ${specifier}`)
    )

    expect(violations, 'use an alias from tsconfig.json `paths`').toEqual([])
})
