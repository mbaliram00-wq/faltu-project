import { describe, expect, it } from 'vitest';
import {
  assertSafeDemoSeedTarget,
  DemoSeedSafetyError,
} from './src/seed-safety.js';

const BASE = {
  nodeEnv: 'development',
  allowDemoSeed: '1',
  databaseUrl: 'postgresql://faltu:secret@localhost:5434/faltudb?schema=public',
  redisUrl: 'redis://localhost:6379',
};

describe('demo seed target safety', () => {
  it('accepts the local Compose development database and Redis', () => {
    expect(assertSafeDemoSeedTarget(BASE)).toEqual({
      databaseHost: 'localhost',
      databaseName: 'faltudb',
      redisHost: 'localhost',
    });
  });

  it('accepts the local Docker service aliases', () => {
    expect(assertSafeDemoSeedTarget({
      ...BASE,
      databaseUrl: 'postgresql://faltu:secret@postgres:5432/faltudb',
      redisUrl: 'redis://redis-state:6379',
    })).toEqual({
      databaseHost: 'postgres',
      databaseName: 'faltudb',
      redisHost: 'redis-state',
    });
  });

  it('accepts only the explicitly named disposable database families', () => {
    for (const databaseName of [
      'faltudb_demo',
      'faltudb_test',
      'faltudb_integration_test',
      'faltudb_probe_test_12345',
      'faltudb_dev',
    ]) {
      expect(assertSafeDemoSeedTarget({
        ...BASE,
        nodeEnv: 'test',
        databaseUrl: `postgresql://faltu:secret@localhost:5434/${databaseName}`,
      }).databaseName).toBe(databaseName);
    }
  });

  it('requires an explicit destructive-seed opt-in', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      allowDemoSeed: undefined,
    })).toThrow(/FALTU_ALLOW_DEMO_SEED=1 is required/);
  });

  it('refuses production even when the opt-in is accidentally set', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      nodeEnv: 'production',
    })).toThrow(DemoSeedSafetyError);
  });

  it('requires NODE_ENV to be explicitly development or test', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      nodeEnv: undefined,
    })).toThrow(/NODE_ENV must be explicitly set/);
  });

  it('requires test-mode seeds to target a database named as a test database', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      nodeEnv: 'test',
    })).toThrow(/NODE_ENV=test requires a database name explicitly marked as test/);
  });

  it('rejects remote PostgreSQL hosts', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      databaseUrl: 'postgresql://faltu:secret@db.example.com:5432/faltudb',
    })).toThrow(/not an approved local development host/);
  });

  it('rejects database names outside the Faltu demo/test allowlist', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      databaseUrl: 'postgresql://faltu:secret@localhost:5434/faltudb_production',
    })).toThrow(/not an approved Faltu demo\/test database/);
  });

  it('rejects non-PostgreSQL database URLs', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      databaseUrl: 'mysql://faltu:secret@localhost:3306/faltudb',
    })).toThrow(/must use postgres:/);
  });

  it('rejects remote Redis even when PostgreSQL is local', () => {
    expect(() => assertSafeDemoSeedTarget({
      ...BASE,
      redisUrl: 'redis://cache.example.com:6379',
    })).toThrow(/REDIS_URL host .* not an approved local development host/);
  });

  it('does not leak database or Redis credentials in errors', () => {
    let message = '';
    try {
      assertSafeDemoSeedTarget({
        ...BASE,
        databaseUrl: 'postgresql://faltu:db-secret@remote.example.com:5432/faltudb',
        redisUrl: 'redis://:redis-secret@localhost:6379',
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toContain('db-secret');
    expect(message).not.toContain('redis-secret');
  });

  it('returns the parsed target without returning credentials', () => {
    const target = assertSafeDemoSeedTarget(BASE);
    expect(JSON.stringify(target)).not.toContain('secret');
  });
});
