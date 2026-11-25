import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.tsx'],
    setupFiles: ['../../vitest.setup.ts'],
    environment: 'happy-dom',
    server: {
      deps: {
        inline: ['@react-native-async-storage/async-storage'],
      },
    },
    maxWorkers: 1,
    forks: {
      execArgv: ['--max-old-space-size=4096'],
    },
  },
});
