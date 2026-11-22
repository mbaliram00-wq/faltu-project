import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assertLocalMaintenanceAllowed } from './guard-local-maintenance.mjs';

const local = {
  DATABASE_URL: 'postgresql://faltu:password@127.0.0.1:5432/faltudb_dev',
  DB_INIT_CONFIRM: 'yes',
  ALLOW_DEMO_SEED: 'yes',
};

describe('local Makefile maintenance guard', () => {
  it('requires explicit acknowledgements before setup can mutate demo rows', () => {
    expect(() => assertLocalMaintenanceAllowed('setup', {})).toThrow('DB_INIT_CONFIRM');
    expect(() => assertLocalMaintenanceAllowed('setup', local)).not.toThrow();
  });

  it('rejects db-reset without an extra exact operator confirmation', () => {
    expect(() => assertLocalMaintenanceAllowed('db-reset', local)).toThrow('CONFIRM_DB_RESET');
    expect(() => assertLocalMaintenanceAllowed('db-reset', {
      ...local,
      CONFIRM_DB_RESET: 'ERASE_LOCAL_VOLUMES',
    })).not.toThrow();
    expect(() => assertLocalMaintenanceAllowed('db-reset', {
      ...local,
      CONFIRM_DB_RESET: 'yes',
    })).toThrow('CONFIRM_DB_RESET');
  });

  it('refuses production and explicit remote overrides even with acknowledgements', () => {
    for (const change of [
      { NODE_ENV: 'production' },
      { ALLOW_REMOTE_DEMO_SEED: 'yes' },
      { ALLOW_PRODUCTION_DB_INIT: 'yes' },
      { DATABASE_URL: 'postgresql://x:y@db.example.com/faltudb_dev' },
      { DATABASE_URL: 'postgresql://x:y@localhost/faltu_production' },
      { REDIS_URL: 'rediss://redis.example.com:6379' },
      { TYPESENSE_URL: 'https://search.example.com' },
      { DOCKER_HOST: 'ssh://server.example.com' },
      { DOCKER_CONTEXT: 'production' },
    ]) {
      expect(
        () => assertLocalMaintenanceAllowed('db-reset', {
          ...local, CONFIRM_DB_RESET: 'ERASE_LOCAL_VOLUMES', ...change,
        }),
      ).toThrow();
    }
  });

  it('rejects absent or malformed database details and unsupported targets', () => {
    expect(() => assertLocalMaintenanceAllowed('setup', { ...local, DATABASE_URL: undefined })).toThrow('DATABASE_URL');
    expect(() => assertLocalMaintenanceAllowed('setup', { ...local, DATABASE_URL: 'not-a-url' })).toThrow('DATABASE_URL');
    expect(() => assertLocalMaintenanceAllowed('setup', { ...local, DATABASE_URL: 'mysql://localhost/faltudb' })).toThrow('protocol');
    expect(() => assertLocalMaintenanceAllowed('something-else', local)).toThrow('Unknown');
  });

  it('keeps clean non-destructive and executes the reset preflight before deleting volumes', () => {
    const makefile = readFileSync(new URL('../Makefile', import.meta.url), 'utf8');
    const clean = makefile.slice(makefile.indexOf('\nclean:\n') + 1);
    expect(clean).toContain('clean:\n');
    expect(clean).not.toContain('docker compose down');
    expect(clean).not.toContain('db:seed');
    expect(clean).not.toContain('db:init');
    const reset = makefile.split('\ndb-reset:\n')[1]?.split('\nclean:\n')[0] ?? '';
    const guard = reset.indexOf('node scripts/guard-local-maintenance.mjs db-reset');
    const destructive = reset.indexOf('docker compose down -v');
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(destructive).toBeGreaterThan(guard);
    expect(makefile).toContain('setup:\n\t@node scripts/guard-local-maintenance.mjs setup');
    expect(makefile).not.toContain('ALLOW_DEMO_SEED=yes pnpm');
    expect(makefile).not.toContain('DB_INIT_CONFIRM=yes pnpm');
  });
});
