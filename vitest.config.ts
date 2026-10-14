import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Depth-agnostic so per-package `vitest run` (pnpm -r test) resolves
    // colocated tests from any cwd; root runs match the same set.
    include: ['**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integration.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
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