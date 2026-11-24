/**
 * Guard for the integration test database.
 *
 * The integration suite must never touch the developer's working database:
 * it provisions a DISPOSABLE, identifiable test database, pushes the schema
 * into it (an empty database cannot lose data, so no destructive flag is
 * needed) and drops only that database on teardown.
 *
 * Rules enforced here (all fail closed):
 *   - a dedicated TEST_DATABASE_URL must be configured;
 *   - it must be a valid postgres URL whose database name marks it as a test
 *     database (e.g. `faltudb_test`);
 *   - it must NOT resolve to the same database as the working DATABASE_URL;
 *   - it must not be used with NODE_ENV=production.
 *
 * No function here ever returns or logs a connection string with credentials:
 * messages carry a masked URL (host/port/database only).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, '..');

export class TestDbGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDbGuardError';
  }
}

export interface IsolatedTestDb {
  /** The full connection string — never log this. */
  url: string;
  /** Same server/credentials, but the maintenance database (for CREATE DATABASE). */
  adminUrl: string;
  dbName: string;
  host: string;
  port: number;
}

/** Read a variable from the process env, falling back to the root .env file. */
export function readRootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const raw = readFileSync(join(ROOT, '.env'), 'utf8');
    const match = raw.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();
    if (!match) return undefined;
    // Strip surrounding quotes (dotenv semantics).
    return match.replace(/^["'](.*)["']$/, '$1');
  } catch {
    return undefined; // CI has no .env — the environment provides the values
  }
}

/**
 * The secret integration monetizes digests against: the monolith spawned by
 * setup-integration.ts and every test worker must derive the SAME value, so
 * read from one place (process env, then root .env, then the same dev
 * fallback the spawn uses).
 */
export function resolveOtpHmacSecret(): string {
  const raw = process.env['OTP_HMAC_SECRET'] ?? readRootEnv('OTP_HMAC_SECRET') ?? '';
  return raw.length >= 32 && raw !== '<your-jwt-secret>'
    ? raw
    : 'development-secret-not-for-production';
}

/** Connection string without credentials — safe to put in a message. */
export function maskDatabaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const port = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.protocol}//***@${parsed.hostname}${port}/${parsed.pathname.replace(/^\//, '')}`;
  } catch {
    return '<unparseable url>';
  }
}

function parsePostgresUrl(url: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TestDbGuardError(`${label} is not a valid URL`);
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) {
    throw new TestDbGuardError(`${label} must be a postgres connection string`);
  }
  if (!parsed.pathname.replace(/^\//, '')) {
    throw new TestDbGuardError(`${label} does not name a database`);
  }
  return parsed;
}

/** Only explicit TCP targets and non-routing connection options are accepted. */
function assertPlainDatabaseTarget(parsed: URL, label: string, isTest: boolean): void {
  if (parsed.hash || !/^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/i.test(parsed.hostname)) {
    throw new TestDbGuardError(`${label} must use an explicit TCP host and no URL fragment`);
  }
  const seen = new Set<string>();
  for (const [key, value] of parsed.searchParams) {
    const valid = (key === 'schema' && (isTest ? value === 'public' : value.length > 0)) ||
      (key === 'sslmode' && ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(value));
    if (!valid || seen.has(key)) {
      throw new TestDbGuardError(`${label} contains unsupported or repeated connection options`);
    }
    seen.add(key);
  }
}

/** True when both URLs point at the same database (host + port + name). */
export function isSameDatabase(a: string, b: string): boolean {
  try {
    const pa = parsePostgresUrl(a, 'url');
    const pb = parsePostgresUrl(b, 'url');
    return (
      pa.hostname.toLowerCase().replace(/\.$/, '') === pb.hostname.toLowerCase().replace(/\.$/, '') &&
      (pa.port || '5432') === (pb.port || '5432') &&
      pa.pathname.replace(/^\//, '') === pb.pathname.replace(/^\//, '')
    );
  } catch {
    return false;
  }
}

/**
 * Validate the configured test database. Throws TestDbGuardError with a
 * credential-free message when anything is missing or unsafe.
 */
export function assertIsolatedTestDatabase(opts: {
  testUrl?: string | undefined;
  devUrl?: string | undefined;
  nodeEnv?: string | undefined;
}): IsolatedTestDb {
  const { testUrl, devUrl, nodeEnv } = opts;

  if (!testUrl) {
    throw new TestDbGuardError(
      'TEST_DATABASE_URL is not set — the integration suite needs a dedicated, disposable test database ' +
        '(example: TEST_DATABASE_URL=postgresql://faltu:...@localhost:5434/faltudb_test)',
    );
  }
  if (nodeEnv === 'production') {
    throw new TestDbGuardError('refusing to run the integration suite with NODE_ENV=production');
  }

  const parsed = parsePostgresUrl(testUrl, 'TEST_DATABASE_URL');
  assertPlainDatabaseTarget(parsed, 'TEST_DATABASE_URL', true);
  const dbName = parsed.pathname.replace(/^\//, '');

  // This name is interpolated into quoted SQL identifiers and literals by setup.
  // Refuse ambiguous or overlong names rather than relying on escaping/truncation.
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(dbName)) {
    throw new TestDbGuardError('TEST_DATABASE_URL must use a safe database name (1–63 ASCII letters, digits, underscores or hyphens)');
  }

  // Require a different database name even across hosts/ports: DNS aliases,
  // proxies and port forwarding can hide a shared PostgreSQL server.
  if (devUrl) {
    const dev = parsePostgresUrl(devUrl, 'DATABASE_URL');
    assertPlainDatabaseTarget(dev, 'DATABASE_URL', false);
    let devName: string;
    try {
      devName = decodeURIComponent(dev.pathname.replace(/^\//, ''));
    } catch {
      throw new TestDbGuardError('DATABASE_URL contains an invalid encoded database name');
    }
    if (devName === dbName) {
      throw new TestDbGuardError(
        'TEST_DATABASE_URL uses the name of the working development database — choose a distinct test database name',
      );
    }
  }
  if (!/test/i.test(dbName)) {
    throw new TestDbGuardError(
      `TEST_DATABASE_URL must name a database that is identifiable as a test database (got "${dbName}")`,
    );
  }

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  return {
    url: testUrl,
    adminUrl: adminUrl.toString(),
    dbName,
    host: parsed.hostname,
    port: Number(parsed.port || 5432),
  };
}
