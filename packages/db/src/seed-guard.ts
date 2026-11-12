export interface DemoSeedEnvironment {
  DATABASE_URL?: string;
  REDIS_URL?: string;
  TYPESENSE_URL?: string;
  NODE_ENV?: string;
  ALLOW_DEMO_SEED?: string;
  ALLOW_REMOTE_DEMO_SEED?: string;
}

const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'postgres',
  'host.docker.internal',
  'redis',
  'typesense',
]);

function parseUrl(rawUrl: string, label: string): URL {
  try {
    return new URL(rawUrl);
  } catch {
    throw new Error(`Refusing demo seed: ${label} is not a valid URL.`);
  }
}

function assertAllowedHost(url: URL, label: string, env: DemoSeedEnvironment): void {
  const hostname = url.hostname.toLowerCase();
  if (LOCAL_HOSTS.has(hostname) || hostname.startsWith('127.')) return;
  if (env.ALLOW_REMOTE_DEMO_SEED === 'yes') return;

  throw new Error(
    `Refusing demo seed: remote ${label} targets require ALLOW_REMOTE_DEMO_SEED=yes in addition to ALLOW_DEMO_SEED=yes.`,
  );
}

/**
 * Demo seeding mutates PostgreSQL demo rows and may also write Redis keys or
 * reindex Typesense. Every configured target must be local unless a second,
 * explicit remote-demo opt-in is supplied. Production is always rejected.
 */
export function assertDemoSeedAllowed(env: DemoSeedEnvironment): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing demo seed: NODE_ENV=production is never allowed.');
  }
  if (env.ALLOW_DEMO_SEED !== 'yes') {
    throw new Error('Refusing demo seed: set ALLOW_DEMO_SEED=yes for an intentional local/demo seed.');
  }

  const rawDatabaseUrl = env.DATABASE_URL;
  if (!rawDatabaseUrl) throw new Error('Refusing demo seed: DATABASE_URL is required.');

  const databaseUrl = parseUrl(rawDatabaseUrl, 'DATABASE_URL');
  if (databaseUrl.protocol !== 'postgres:' && databaseUrl.protocol !== 'postgresql:') {
    throw new Error('Refusing demo seed: DATABASE_URL must use PostgreSQL.');
  }

  const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\//, ''));
  if (!databaseName) throw new Error('Refusing demo seed: DATABASE_URL must include a database name.');

  const remoteDatabase = !LOCAL_HOSTS.has(databaseUrl.hostname.toLowerCase())
    && !databaseUrl.hostname.toLowerCase().startsWith('127.');
  if (remoteDatabase) {
    if (env.ALLOW_REMOTE_DEMO_SEED !== 'yes') {
      throw new Error(
        'Refusing demo seed: remote DATABASE_URL targets require ALLOW_REMOTE_DEMO_SEED=yes in addition to ALLOW_DEMO_SEED=yes.',
      );
    }
    if (/(^|[_-])(prod|production|live|primary)([_-]|$)/i.test(databaseName)) {
      throw new Error('Refusing demo seed: production-like remote database names are not allowed.');
    }
    if (!/(^|[_-])(demo|dev|test)([_-]|$)/i.test(databaseName)) {
      throw new Error(
        'Refusing demo seed: remote database names must contain an explicit demo, dev, or test segment (for example faltudb_demo or faltudb_dev).',
      );
    }
  }

  if (env.REDIS_URL) {
    const redisUrl = parseUrl(env.REDIS_URL, 'REDIS_URL');
    if (redisUrl.protocol !== 'redis:' && redisUrl.protocol !== 'rediss:') {
      throw new Error('Refusing demo seed: REDIS_URL must use redis:// or rediss://.');
    }
    assertAllowedHost(redisUrl, 'REDIS_URL', env);
  }

  if (env.TYPESENSE_URL) {
    const typesenseUrl = parseUrl(env.TYPESENSE_URL, 'TYPESENSE_URL');
    if (typesenseUrl.protocol !== 'http:' && typesenseUrl.protocol !== 'https:') {
      throw new Error('Refusing demo seed: TYPESENSE_URL must use HTTP(S).');
    }
    assertAllowedHost(typesenseUrl, 'TYPESENSE_URL', env);
  }
}
