import { describe, expect, it } from 'vitest';
import { assertDemoSeedAllowed, type DemoSeedEnvironment } from '../src/seed-guard';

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
  });

  it('rejects URLs without a database name', () => {
    expect(() => assertDemoSeedAllowed({ ...localDemo, DATABASE_URL: 'postgresql://localhost' })).toThrow(
      /database name/,
    );
  });
});
