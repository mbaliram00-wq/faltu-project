export interface DemoSeedEnvironment {
  DATABASE_URL?: string;
  NODE_ENV?: string;
  ALLOW_DEMO_SEED?: string;
  ALLOW_REMOTE_DEMO_SEED?: string;
}

/**
 * Demo seeding mutates operational tables. Require an explicit opt-in and
 * refuse production, non-Postgres, and remote targets unless a second opt-in
 * is supplied for a deliberately isolated remote demo database.
 */
export function assertDemoSeedAllowed(env: DemoSeedEnvironment): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing demo seed: NODE_ENV=production is never allowed.');
  }
  if (env.ALLOW_DEMO_SEED !== 'yes') {
    throw new Error('Refusing demo seed: set ALLOW_DEMO_SEED=yes for an intentional local/demo seed.');
  }

  const rawUrl = env.DATABASE_URL;
  if (!rawUrl) throw new Error('Refusing demo seed: DATABASE_URL is required.');

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(rawUrl);
  } catch {
    throw new Error('Refusing demo seed: DATABASE_URL is not a valid URL.');
  }

  if (databaseUrl.protocol !== 'postgres:' && databaseUrl.protocol !== 'postgresql:') {
    throw new Error('Refusing demo seed: DATABASE_URL must use PostgreSQL.');
  }

  const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\//, ''));
  if (!databaseName) throw new Error('Refusing demo seed: DATABASE_URL must include a database name.');

  const hostname = databaseUrl.hostname.toLowerCase();
  const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres']);
  if (!localHosts.has(hostname) && env.ALLOW_REMOTE_DEMO_SEED !== 'yes') {
    throw new Error(
      'Refusing demo seed: remote database targets require ALLOW_REMOTE_DEMO_SEED=yes in addition to ALLOW_DEMO_SEED=yes.',
    );
  }
}
