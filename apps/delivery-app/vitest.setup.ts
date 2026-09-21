// Per-package vitest run resolves setupFiles relative to this app's cwd, so the
// root ./vitest.setup.ts is not found. This app runs in node env and needs no
// jsdom mocks — keep the file empty so `pnpm --filter @faltu/delivery-app test`
// works. Root `pnpm test` still uses the root setup file.
export {};
