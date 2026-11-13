/**
 * Safety boundary for the demo seed.
 *
 * The demo seed upserts fixed synthetic identities/catalog rows, deletes
 * payout/settlement aggregates, and may delete legacy Redis keys. It must
 * never run against a remote or production data store.
 */
export interface DemoSeedTargetInput {
  databaseUrl?: string;
  redisUrl?: string;
  nodeEnv?: string;
  allowDemoSeed?: string;
}

export interface DemoSeedTarget {
  databaseHost: string;
  databaseName: string;
  redisHost?: string;
}

export class DemoSeedSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DemoSeedSafetyError';
  }
}

const LOCAL_DATABASE_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'postgres',
]);

const LOCAL_REDIS_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'redis',
  'redis-state',
]);

// These names cover the repository's local Compose DB and isolated DBs used
// by the documented test/deploy harnesses. A name that merely contains
// "dev", "demo", or "test" is deliberately not enough.
const SAFE_DEMO_DATABASE_NAME =
  /^faltudb(?:_(?:dev|demo|test|integration_test|probe_test)(?:_[a-z0-9]+(?:_[a-z0-9]+)*)?)?$/i;

function parseUrl(raw: string | undefined, label: string, protocols: string[]): URL {
  if (!raw) {
    throw new DemoSeedSafetyError(`${label} is required; refusing to seed.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new DemoSeedSafetyError(`${label} is not a valid URL; refusing to seed.`);
  }

  if (!protocols.includes(parsed.protocol)) {
    throw new DemoSeedSafetyError(`${label} must use ${protocols.join(' or ')}; refusing to seed.`);
  }

  if (!parsed.hostname) {
    throw new DemoSeedSafetyError(`${label} must identify a local host; refusing to seed.`);
  }

  return parsed;
}

function normalizedHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

/**
 * Require an explicit opt-in, development/test mode, a repository-owned local
 * database name, and (when configured) a local Redis endpoint.
 *
 * This intentionally rejects staging/production and remote development
 * databases. It does not attempt to infer safety from the database name alone.
 */
export function assertSafeDemoSeedTarget(input: DemoSeedTargetInput): DemoSeedTarget {
  const nodeEnv = input.nodeEnv?.toLowerCase();
  if (nodeEnv !== 'development' && nodeEnv !== 'test') {
    throw new DemoSeedSafetyError(
      'NODE_ENV must be explicitly set to development or test; refusing to seed.',
    );
  }

  if (input.allowDemoSeed !== '1') {
    throw new DemoSeedSafetyError(
      'FALTU_ALLOW_DEMO_SEED=1 is required. The demo seed overwrites fixed fixtures and deletes payout/settlement demo state.',
    );
  }

  const database = parseUrl(input.databaseUrl, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  const databaseHost = normalizedHost(database);
  if (!LOCAL_DATABASE_HOSTS.has(databaseHost)) {
    throw new DemoSeedSafetyError(
      `DATABASE_URL host "${databaseHost}" is not an approved local development host; refusing to seed.`,
    );
  }

  let databaseName = '';
  try {
    databaseName = decodeURIComponent(database.pathname.replace(/^\/+/, ''));
  } catch {
    throw new DemoSeedSafetyError('DATABASE_URL database name is invalid; refusing to seed.');
  }

  if (!SAFE_DEMO_DATABASE_NAME.test(databaseName)) {
    throw new DemoSeedSafetyError(
      `DATABASE_URL database "${databaseName || '<empty>'}" is not an approved Faltu demo/test database; refusing to seed.`,
    );
  }
  if (nodeEnv === 'test' && !/(?:^|_)test(?:_|$)/i.test(databaseName)) {
    throw new DemoSeedSafetyError(
      'NODE_ENV=test requires a database name explicitly marked as test; refusing to seed.',
    );
  }

  let redisHost: string | undefined;
  if (input.redisUrl) {
    const redis = parseUrl(input.redisUrl, 'REDIS_URL', ['redis:']);
    redisHost = normalizedHost(redis);
    if (!LOCAL_REDIS_HOSTS.has(redisHost)) {
      throw new DemoSeedSafetyError(
        `REDIS_URL host "${redisHost}" is not an approved local development host; refusing to seed.`,
      );
    }
  }

  return {
    databaseHost,
    databaseName,
    ...(redisHost ? { redisHost } : {}),
  };
}
