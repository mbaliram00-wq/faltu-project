import { defineConfig } from 'vitest/config';

// cwd-proof: per-package `vitest run` (pnpm -r test) walks up to this config and
// would otherwise resolve ./vitest.setup.ts against the package dir. See
// packages/api-client — it ships no config of its own.
const setupPath = new URL('./vitest.setup.ts', import.meta.url).pathname;

export default defineConfig({
  test: {
    environmentOptions: {
      jsdom: { resources: 'usable', url: 'http://localhost' },
    },
    // Depth-agnostic so per-package `vitest run` (pnpm -r test) resolves
    // colocated tests from any cwd; root runs match the same set.
    include: ['**/*.test.ts', 'scripts/**/*.test.mjs', 'docs/scripts/**/*.test.mjs'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integration.test.ts', 'scripts/diagnose-actions-run.test.mjs', '**/.worktrees/**', '**/.wt/**', '**/wt-*/**', '**/faltu-verify/**', '**/faltu-worktrees/**', '**/faltu-pr-worktrees/**', 'docs/scripts/check-module-boundaries.test.mjs'],
    setupFiles: [setupPath],
    retry: 1,
    coverage: {
      provider: 'v8',
      include: ['packages/**/*.ts', 'apps/**/*.ts'],
      exclude: [
        '**/*.test.ts',
        '**/dist/**',
        '**/node_modules/**',
        '**/src/index.ts',
        '**/*.d.ts',
        // Expo RN shell — no node/jsdom test runtime. Testable rider logic
        // lives in @faltu/delivery-app (90% floor), the UI is .tsx and thin.
        'apps/delivery-mobile/**',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        lines: 40,
        statements: 38,
        functions: 31,
        branches: 29,
      },
    },
    reporters: ['default', 'junit'],
    outputFile: { junit: 'test-results.xml' },
  },
});