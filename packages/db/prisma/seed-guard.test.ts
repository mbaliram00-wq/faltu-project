import { describe, expect, it } from 'vitest';
import { assertDemoSeedAllowed, type DemoSeedEnvironment } from '../src/seed-guard.js';

const localDemo: DemoSeedEnvironment = {
  DATABASE_URL: 'postgresql://faltu:local-only@localhost:5434/faltudb',
  NODE_ENV: 'development',
  ALLOW_DEMO_SEED: 'yes',
};

describe('demo seed safety guard', () => {
  it('allows an explicitly approved local development database', () => {
    expect(() => assertDemoSeedAllowed(localDemo)).not.toThrow();
  });

  it('requires an explicit demo-seed opt-in', () => {
    expect(() => assertDemoSeedAllowed({ ...localDemo, ALLOW_DEMO_SEED: undefined })).toThrow(
      /ALLOW_DEMO_SEED=yes/,
    );
  });

  it('always refuses production, even when demo flags are set', () => {
    expect(() => assertDemoSeedAllowed({ ...localDemo, NODE_ENV: 'production' })).toThrow(
      /NODE_ENV=production/,
    );
  });

  it('rejects malformed and non-PostgreSQL database URLs', () => {
    expect(() => assertDemoSeedAllowed({ ...localDemo, DATABASE_URL: 'not-a-url' })).toThrow(
      /valid URL/,
    );
    expect(() => assertDemoSeedAllowed({ ...localDemo, DATABASE_URL: 'mysql://localhost/faltudb' })).toThrow(
      /PostgreSQL/,
    );
  });

  it('requires a second explicit opt-in for remote demo databases', () => {
    const remote = { ...localDemo, DATABASE_URL: 'postgresql://user:pass@db.example.test/faltudb_demo' };
    expect(() => assertDemoSeedAllowed(remote)).toThrow(/ALLOW_REMOTE_DEMO_SEED=yes/);
    expect(() => assertDemoSeedAllowed({ ...remote, ALLOW_REMOTE_DEMO_SEED: 'yes' })).not.toThrow();
    expect(() => assertDemoSeedAllowed({ ...remote, DATABASE_URL: 'postgresql://user:pass@db.example.test/faltudb_dev', ALLOW_REMOTE_DEMO_SEED: 'yes' })).not.toThrow();
  });

  it('rejects URLs without a database name', () => {
    expect(() => assertDemoSeedAllowed({ ...localDemo, DATABASE_URL: 'postgresql://localhost' })).toThrow(
      /database name/,
    );
  });

  it('guards configured Redis and Typesense targets before seeding', () => {
    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      REDIS_URL: 'redis://localhost:6379/0',
      TYPESENSE_URL: 'http://typesense:8108',
    })).not.toThrow();

    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      REDIS_URL: 'rediss://cache.example.test:6380',
    })).toThrow(/REDIS_URL targets require ALLOW_REMOTE_DEMO_SEED=yes/);

    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      TYPESENSE_URL: 'https://search.example.test',
    })).toThrow(/TYPESENSE_URL targets require ALLOW_REMOTE_DEMO_SEED=yes/);

    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      DATABASE_URL: 'postgresql://user:pass@db.example.test/faltudb',
      ALLOW_REMOTE_DEMO_SEED: 'yes',
    })).toThrow(/database names must contain an explicit demo, dev, or test segment/);

    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      DATABASE_URL: 'postgresql://user:pass@db.example.test/faltudb_production',
      ALLOW_REMOTE_DEMO_SEED: 'yes',
    })).toThrow(/production-like remote database names/);
  });

  it('requires supported protocols for Redis and Typesense URLs', () => {
    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      REDIS_URL: 'https://localhost:6379',
    })).toThrow(/REDIS_URL must use redis/);
    expect(() => assertDemoSeedAllowed({
      ...localDemo,
      TYPESENSE_URL: 'redis://localhost:8108',
    })).toThrow(/TYPESENSE_URL must use HTTP/);
  });

});
