import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integration.test.ts'],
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
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        lines: 30,
        statements: 28,
        functions: 25,
        branches: 20,
      },
    },
    reporters: ['default', 'junit'],
    outputFile: { junit: 'test-results.xml' },
  },
});