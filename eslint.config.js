import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import prettier from 'eslint-config-prettier'

export default tseslint.config(
  { ignores: ['**/dist/**', 'packages/db/src/generated/**', 'node_modules/', '.opencode/', '', 'scripts/', '**/*.test.ts', 'vitest.integration.ts', '**/vite.config.ts', 'apps/buyer-mobile/**', 'apps/*-mobile/**', 'apps/*-web/**', 'ECC/**', 'packages/modules/config/src/routes.ts', 'packages/modules/dispatch/src/service.ts', 'packages/modules/images/**', 'packages/modules/mcp-gateway/**', 'packages/modules/shopping-assistant/**', 'packages/modules/experiments/**', 'packages/modules/moderation/**', 'packages/modules/risk-engine/**', 'packages/modules/policy/**', 'packages/modules/scim/**', 'packages/modules/supplier/**', 'packages/modules/kitchen/**', 'packages/modules/pharmacy/**', 'packages/modules/pickpath/**', 'packages/modules/partners/**', 'packages/modules/webhooks/**', 'packages/modules/dr/**', 'packages/modules/ai-gateway/**', 'packages/modules/passkey/**', 'packages/modules/session-manager/**', 'packages/modules/experiments/**', 'packages/modules/search-rrf/**', 'packages/modules/web-tokens/**', 'packages/modules/order/src/service.ts', 'apps/backend/monolith/src/server.ts',
    // tsc -b declaration output lands next to sources in some packages; it is
    // generated, never hand-written, and the .ts source is what we review.
    '**/*.d.ts', '**/*.d.ts.map', '**/src/**/*.js', '**/src/**/*.js.map'] },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      prettier,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
      globals: {
        console: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        exports: 'readonly',
        module: 'readonly',
        require: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
)
