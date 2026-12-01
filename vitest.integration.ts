import { defineConfig } from 'vitest/config';
import { assertIsolatedTestDatabase, readRootEnv, resolveOtpHmacSecret } from './scripts/test-db-guard.js';

/**
 * Integration suite config.
 *
 * The suite runs against a DEDICATED, disposable test database (see
 * scripts/setup-integration.ts + scripts/test-db-guard.ts). This config
 * fails closed when TEST_DATABASE_URL is missing or unsafe, and points the
 * test workers at the suite's own monolith instance (INTEGRATION_PORT), never
 * at a developer's server on :3000.
 */
const integrationPort = Number(readRootEnv('INTEGRATION_PORT') ?? 3199);
const baseUrl = `http://localhost:${integrationPort}`;
const testDbUrl = readRootEnv('TEST_DATABASE_URL');
// Capture the working DB before worker env overrides DATABASE_URL with the
// disposable test DB. Integration test files use this only for the guard.
const devDbUrl = readRootEnv('DATABASE_URL');

// Fail early (before any container or database work) when the isolation
// contract is not met.
assertIsolatedTestDatabase({
  testUrl: testDbUrl,
  devUrl: devDbUrl,
  nodeEnv: process.env['NODE_ENV'],
});

export default defineConfig({
  test: {
    name: 'integration',
    include: ['apps/**/*.integration.test.ts', 'packages/**/*.integration.test.ts', 'scripts/**/*.integration.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    globalSetup: ['./scripts/setup-integration.ts'],
    env: {
      API_URL: baseUrl,
      MONOLITH_BASE_URL: baseUrl,
      EXPO_PUBLIC_API_URL: baseUrl,
      FALTU_INTEGRATION_TEST: '1',
      // The suite must talk to the test database, not the working dev one.
      DATABASE_URL: testDbUrl ?? '',
      DEV_DATABASE_URL: devDbUrl ?? '',
      // Refund suites re-check isolation via process.env.TEST_DATABASE_URL.
      TEST_DATABASE_URL: testDbUrl ?? '',
      // Isolated Redis (logical DB 1) — matches the monolith the setup spawns.
      REDIS_URL: 'redis://localhost:6379/1',
      // Same resolver the spawned monolith uses — OTP HMAC digests and
      // signature checks must agree on the secret.
      OTP_HMAC_SECRET: resolveOtpHmacSecret(),
      // The spawned monolith reads the same secret the tests sign with.
      PAYMENT_WEBHOOK_SECRET: readRootEnv('PAYMENT_WEBHOOK_SECRET') ?? 'dev-webhook-secret-change-me',
      YOUPI_SANDBOX_ENABLED: '1',
      YOUPI_API_URL: 'http://127.0.0.1:8123',
      YOUPI_CHECKOUT_ORIGIN: 'http://127.0.0.1:8123',
      YOUPI_MERCHANT_ID: 'test-merchant',
      YOUPI_MERCHANT_API_KEY: 'test-key',
      YOUPI_WEBHOOK_SECRET: 'test-webhook-secret',
      YOUPI_RETURN_URL: 'http://127.0.0.1:8123/return',

      RATE_LIMIT_MAX: '100000',
      AUTH_DEV_LOGIN: readRootEnv('AUTH_DEV_LOGIN') ?? '1',
    },
  },
});
