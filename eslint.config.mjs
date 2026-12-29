import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import playwright from 'eslint-plugin-playwright'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Relative specifiers, and bare ones that only resolve through `baseUrl`.
const NOT_ALIASED =
    '^(\\.\\.?(/|$)|(config|fixtures|shared|products|simulator|relationships|tests|global-setup|global-teardown)(/|$))'
const USE_ALIAS =
    'Import repository modules through a tsconfig.json `paths` alias.'
// esquery reads `/` as the end of a regex, so it is written as an escape.
const SELECTOR_REGEX = `/${NOT_ALIASED.replaceAll('/', '\\u002F')}/`

export default defineConfig(
    globalIgnores([
        '.test-runs/',
        'artifacts/',
        'db-cleanup-scripts/',
        'playwright-report/',
        'test-results/',
        '_doi/',
        'plans/',
        '.agents/',
        '.opencode/',
        '.claude/',
        '.specify/',
    ]),
    js.configs.recommended,
    {
        rules: {
            // Error messages reach test reports, which print the `cause` chain too.
            // Causes are left off so raw provider and auth details stay out.
            'preserve-caught-error': 'off',
            'no-empty': ['error', { allowEmptyCatch: true }],
            // Playwright requires fixtures without dependencies to take `{}`.
            'no-empty-pattern': [
                'error',
                { allowObjectPatternsAsParameters: true },
            ],
        },
    },
    {
        files: ['**/*.{js,mjs,cjs}'],
        languageOptions: { globals: globals.node },
    },
    {
        files: ['**/*.cjs'],
        languageOptions: { sourceType: 'commonjs' },
    },
    {
        files: ['**/*.ts'],
        extends: [tseslint.configs.recommended],
        languageOptions: {
            globals: globals.node,
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/no-floating-promises': 'error',
            // `extend<{}, WorkerFixtures>` is how Playwright declares worker fixtures.
            '@typescript-eslint/no-empty-object-type': [
                'error',
                { allowObjectTypes: 'always' },
            ],
            '@typescript-eslint/no-unused-vars': [
                'error',
                { ignoreRestSiblings: true },
            ],
            // `.cjs` modules are loaded with `require` and typed by hand.
            '@typescript-eslint/no-require-imports': [
                'error',
                { allow: ['\\.cjs$'] },
            ],
            'no-restricted-imports': [
                'error',
                { patterns: [{ regex: NOT_ALIASED, message: USE_ALIAS }] },
            ],
            // `no-restricted-imports` sees only `import` and `export ... from`.
            'no-restricted-syntax': [
                'error',
                ...[
                    `ImportExpression > Literal[value=${SELECTOR_REGEX}]`,
                    `CallExpression[callee.name='require'] > Literal[value=${SELECTOR_REGEX}]`,
                    `TSImportType Literal[value=${SELECTOR_REGEX}]`,
                ].map((selector) => ({ selector, message: USE_ALIAS })),
            ],
        },
    },
    {
        files: ['tests/**/*.ts'],
        extends: [playwright.configs['flat/recommended']],
        rules: {
            // Cases are table driven and branch on their row; seed and helper
            // functions hold the assertions.
            'playwright/no-conditional-in-test': 'off',
            'playwright/no-conditional-expect': 'off',
            'playwright/expect-expect': 'off',
            // Setup projects skip when an identity or surface is not selected.
            'playwright/no-skipped-test': ['warn', { allowConditional: true }],
            // Prettier owns layout.
            'playwright/consistent-spacing-between-blocks': 'off',
        },
    },
    {
        // Offline self-checks fake drivers, read report JSON and load modules by path.
        files: ['tests/_platform/**/*.ts'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-require-imports': 'off',
        },
    }
)
