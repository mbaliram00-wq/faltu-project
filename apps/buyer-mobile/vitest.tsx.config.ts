import { defineConfig } from 'vitest/config';

/**
 * React Native buyer UI tests need happy-dom and are intentionally run as a
 * separate CI gate: the root Vitest glob covers *.test.ts, not *.test.tsx.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.tsx'],
    setupFiles: ['../../vitest.setup.ts'],
    environment: 'happy-dom',
  },
});
