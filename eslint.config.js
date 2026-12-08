import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import prettier from 'eslint-config-prettier'

export default tseslint.config(
  { ignores: [
    // Local Git worktree copies are not part of this workspace's lint gate.
    // Match Vitest's worktree isolation to avoid duplicate scans and heap OOM.
    '**/.worktrees/**', '**/.wt/**', '**/wt-*/**',
    '**/faltu-verify/**', '**/faltu-worktrees/**', '**/faltu-pr-worktrees/**',
    '**/dist/**', 'packages/db/src/generated/**', 'node_modules/', '.opencode/', 'scripts/', '**/*.test.ts', 'vitest.integration.ts', '**/vite.config.ts', 'apps/dark-store-mobile/**', 'apps/delivery-mobile/**', 'apps/picker-mobile/**', 'apps/restaurant-mobile/**',
    // Web apps are being brought under lint one reviewable batch at a time (#208).
    // supplier-web and manager-web are lint-clean and covered by `pnpm lint`;
    // the rest remain temporarily excluded until their baseline is fixed.
    'apps/admin-web/**', 'apps/buyer-web/**', 'apps/dark-store-web/**', 'apps/restaurant-web/**', 'apps/support-web/**', 'ECC/**',
    // In-process seam modules + hot files with lint exemptions (see docs/PROTOTYPES.md)
    'packages/modules/config/src/routes.ts', 'packages/modules/dispatch/src/service.ts', 'packages/modules/images/**', 'packages/modules/moderation/**', 'packages/modules/risk-engine/**', 'packages/modules/supplier/**', 'packages/modules/webhooks/**', 'packages/modules/order/src/service.ts', 'apps/backend/monolith/src/server.ts',
    // tsc -b declaration output lands next to sources in some packages; it is
    // generated, never hand-written, and the .ts source is what we review.
    '**/*.d.ts', '**/*.d.ts.map', '**/src/**/*.js', '**/src/**/*.js.map'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      prettier,
    ],
    languageOptions: {
      parserOptions: {
        // Vitest scaffolds that live outside their app's tsconfig `include`.
        projectService: {
          allowDefaultProject: [
            'apps/buyer-app/vitest.config.ts',
            'apps/delivery-app/vitest.setup.ts',
            // Buyer Expo config/test runners are TypeScript but intentionally
            // outside the app tsconfig include list.
            'apps/buyer-mobile/vitest.config.ts',
            'apps/buyer-mobile/vitest.tsx.config.ts',
          ],
        },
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
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      // Intentional no-op stubs in test doubles are legitimate empty functions.
      '@typescript-eslint/no-empty-function': 'off',
    },
  },
)
