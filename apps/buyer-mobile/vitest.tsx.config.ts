import { defineConfig } from 'vitest/config';

/**
 * React Native buyer UI tests need happy-dom and are intentionally run as a
 * separate CI gate: the root Vitest glob covers *.test.ts, not *.test.tsx.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.tsx'],
    // react-native Flow-typed index.js is unparseable by Vite 8 rolldown;
    // this test is isolated and run separately with a Babel transform.
    exclude: ['src/components/NetworkBanner.test.tsx'],
    setupFiles: ['../../vitest.setup.ts'],
    environment: 'happy-dom',
    // AsyncStorage 3.1.1 exposes extensionless ESM imports that native Node
    // resolution rejects when Vitest externalizes the package. Transform just
    // this test-only dependency through Vite instead of changing native code.
    server: {
      deps: {
        inline: ['@react-native-async-storage/async-storage'],
      },
    },
    // Bound the TSX worker pool for 8 GiB developer laptops.
    maxWorkers: 2,
  },
});
