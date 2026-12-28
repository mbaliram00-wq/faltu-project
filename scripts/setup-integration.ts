import { execSync, spawn } from 'node:child_process';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { Redis } from 'ioredis';
import type { ChildProcess } from 'node:child_process';

import { assertIsolatedTestDatabase, readRootEnv, resolveOtpHmacSecret, type IsolatedTestDb } from './test-db-guard.js';
import { resolveIntegrationRedis } from './test-redis-guard.js';

/**
 * Integration global setup/teardown — ISOLATED test database.
 *
 * The suite NEVER touches the developer's working database:
 *   - a dedicated, disposable test database is required (TEST_DATABASE_URL)
 *     and validated by scripts/test-db-guard.ts (fails closed on a missing
 *     config, a production run, a non-test database name, or a URL that
 *     resolves to the working development database);
 *   - a fresh database is created or setup fails without dropping an existing one;
 *     the schema is pushed into the
 *     EMPTY database — nothing can be lost, so no `--accept-data-loss` flag
 *     and no agent-detection evasion;
 *   - the monolith for the suite is started by us on a dedicated port and
 *     bound to the test database (a dev server on :3000 is never reused —
 *     it would point the suite at the working database);
 *   - teardown drops ONLY a database successfully created by this run and never resets,
 *     truncates or drops anything else.
 *
 * Redis must be a fresh, separately provisioned instance; never flush or stop a shared service.
 * Env: TEST_DATABASE_URL and TEST_REDIS_URL (required), INTEGRATION_PORT
 * (default 3199), DATABASE_URL (read only to detect the working database).
 */
const ROOT = resolve(new URL('..', import.meta.url).pathname);
const SERVER_PORT = Number(readRootEnv('INTEGRATION_PORT') ?? 3199);
const SERVER_URL = `http://localhost:${SERVER_PORT}`;

function reachable(url: string | undefined, portFallback: number): Promise<boolean> {
  const port = url ? Number(new URL(url).port) : portFallback;
  return new Promise((res) => {
    const s = connect({ port, host: 'localhost', timeout: 1500 });
    s.once('connect', () => {
      s.destroy();
      res(true);
    });
    s.once('error', () => res(false));
    s.once('timeout', () => {
      s.destroy();
      res(false);
    });
  });
}

async function waitForServer(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await reachable(`http://localhost:${port}`, port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** Run a Prisma CLI command against a given database URL. */
function prisma(args: string, databaseUrl: string, redisUrl: string): void {
  execSync(`pnpm --filter @faltu/db exec prisma ${args}`, {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      REDIS_FALLBACK_URL: '',
      TYPESENSE_URL: '',
      ALLOW_DEMO_SEED: 'yes',
      ALLOW_REMOTE_DEMO_SEED: 'no',
    },
  });
}

/**
 * Run raw SQL through the Prisma CLI (no psql on the host). Returns whether
 * it succeeded — `prisma db execute` reports success/failure, not rows.
 */
function prismaDbExecute(databaseUrl: string, sql: string): { ok: boolean; output: string } {
  try {
    const output = execSync('pnpm --filter @faltu/db exec prisma db execute --stdin', {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: databaseUrl } as Record<string, string>,
      input: sql,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { ok: true, output };
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    return { ok: false, output: String(e.stderr ?? e.stdout ?? e.message ?? err) };
  }
}

/** Claim a fresh disposable database; never replace an existing one. */
export function ensureTestDatabase(
  db: IsolatedTestDb,
  execute = prismaDbExecute,
): IsolatedTestDb {
  // CREATE is the ownership claim. Never drop or reuse an existing database.
  console.log(`[integration] creating disposable test database "${db.dbName}"`);
  const created = execute(db.adminUrl, `CREATE DATABASE "${db.dbName}";`);
  if (!created.ok) {
    throw new Error(
      `could not create the test database "${db.dbName}" — use a fresh disposable name; no existing database was removed`,
    );
  }
  return db;
}

/** Drop ONLY the guarded test database (never anything else). */
function dropTestDatabase(db: IsolatedTestDb): void {
  // Re-validate before touching anything: the URL must still be a test DB and
  // must not be the working development database.
  const check = assertIsolatedTestDatabase({
    testUrl: db.url,
    devUrl: readRootEnv('DATABASE_URL'),
    nodeEnv: process.env['NODE_ENV'],
  });
  if (check.dbName !== db.dbName) return; // never touch a different database
  const dropped = prismaDbExecute(db.adminUrl, `DROP DATABASE IF EXISTS "${db.dbName}" WITH (FORCE);`);
  if (dropped.ok) {
    console.log(`[integration] dropped disposable test database "${db.dbName}"`);
  } else {
    console.warn(`[integration] could not drop the test database: ${dropped.output.slice(0, 200)}`);
  }
}

let serverProc: ChildProcess | undefined;
/** Set only by our own teardown, so a real crash is never mistaken for shutdown. */
let serverExiting = false;
let ownedTestDb: IsolatedTestDb | undefined;

/**
 * Do not let background timers keep Node alive when Vitest exits before
 * global teardown completes. Browser-style numeric handles are ignored.
 */
export function unrefTimer(timer: unknown): void {
  if (timer === null || typeof timer !== 'object' || !('unref' in timer)) return;
  const unref = timer.unref;
  if (typeof unref === 'function') unref.call(timer);
}

let riderPingTimer: ReturnType<typeof setInterval> | undefined;

// Match packages/db/prisma/seed.ts. Moving these riders on the first heartbeat
// can make the speed guard reject both positions before a test has started.
const RIDER_POSITIONS = [
  { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', lat: 28.461, lng: 77.028 },
  { id: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', lat: 28.44, lng: 77.05 },
];

type RiderRequest = (url: string, init: RequestInit) => Promise<Response>;

export async function pingRiderPositions(request: RiderRequest = fetch): Promise<void> {
  // One deadline covers both sequential logins and pings, shorter than the heartbeat.
  const signal = AbortSignal.timeout(10_000);
  for (const rider of RIDER_POSITIONS) {
    const login = await request(`${SERVER_URL}/auth/dev-login`, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: rider.id, role: 'rider' }),
    });
    if (!login.ok) throw new Error(`Integration rider login failed (HTTP ${login.status})`);
    const { token } = await login.json() as { token?: unknown };
    if (typeof token !== 'string' || !token.trim()) throw new Error('Integration rider login missing token');
    const ping = await request(`${SERVER_URL}/dispatch/location`, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ lat: rider.lat, lng: rider.lng }),
    });
    if (!ping.ok) throw new Error(`Integration rider location failed (HTTP ${ping.status})`);
  }
}

/**
 * Matching reads last assignment time and per-store counts. Insert only
 * historical observations for a fixture-only buyer, outside current payout
 * windows. No checkout, inventory mutation, proof, payment or external I/O.
 * A single PostgreSQL statement rolls back all rows on any postcondition failure.
 */
export async function seedDispatchHistory(
  db: IsolatedTestDb,
  execute: (url: string, sql: string) => { ok: boolean } | Promise<{ ok: boolean }>,
): Promise<void> {
  const target = assertIsolatedTestDatabase({
    testUrl: db.url, devUrl: readRootEnv('DATABASE_URL'), nodeEnv: process.env['NODE_ENV'],
  });
  if (target.dbName !== db.dbName) throw new Error('Mismatched dispatch history database');

  const result = await execute(target.url, `
    DO $fixture$
    DECLARE
      buyer CONSTANT text := 'af000000-0000-4000-8000-000000000001';
      rider CONSTANT text := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      finished CONSTANT timestamp := CURRENT_TIMESTAMP - INTERVAL '90 days';
      shop text;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM "User" WHERE id = rider AND role = 'rider' AND "deletedAt" IS NULL) THEN
        RAISE EXCEPTION 'Missing dispatch fixture rider';
      END IF;
      INSERT INTO "User" (id, role, "createdAt", "updatedAt") VALUES (buyer, 'buyer', finished, finished);

      FOREACH shop IN ARRAY ARRAY['22222222-2222-4222-8222-222222222222', '61000000-0000-4000-8000-000000000001']
      LOOP
        INSERT INTO "Order" (id, "buyerId", "storeId", status, "paymentMethod", "createdAt", "deliveredAt", "updatedAt")
          SELECT gen_random_uuid()::text, buyer, shop, 'DELIVERED', 'COD', finished, finished, finished
          FROM generate_series(1, 2);

        INSERT INTO "DispatchAssignment" (id, "orderId", "riderId", status, "createdAt", "updatedAt")
          SELECT gen_random_uuid()::text, id, rider, 'ASSIGNED', finished, finished
          FROM "Order" WHERE "buyerId" = buyer AND "storeId" = shop;

        IF (SELECT count(DISTINCT o.id) FROM "Order" o
              JOIN "DispatchAssignment" a ON a."orderId" = o.id
              WHERE o."buyerId" = buyer AND o."storeId" = shop
                AND o.status = 'DELIVERED' AND o."deliveredAt" IS NOT NULL
                AND a."riderId" = rider AND a.status = 'ASSIGNED') <> 2 THEN
          RAISE EXCEPTION 'Incomplete dispatch fixture history';
        END IF;
      END LOOP;
    END
    $fixture$;
  `);
  if (!result.ok) throw new Error('Could not seed and verify dispatch history');
  console.log('[integration] fixture: dispatch history seeded (two assignments per store)');
}

export async function setup(): Promise<void> {
  // Fail closed before anything else happens.
  const testDb = assertIsolatedTestDatabase({
    testUrl: readRootEnv('TEST_DATABASE_URL'),
    devUrl: readRootEnv('DATABASE_URL'),
    nodeEnv: process.env['NODE_ENV'],
  });
  console.log(`[integration] isolated test database: ${testDb.dbName} on ${testDb.host}:${testDb.port}`);

  // Require an externally provisioned, exclusive fresh Redis instance before
  // creating the database or seeding anything. Never flush or stop shared services.
  const redisUrl = resolveIntegrationRedis(
    readRootEnv('TEST_REDIS_URL'),
    readRootEnv('REDIS_URL'),
    readRootEnv('REDIS_FALLBACK_URL'),
  );
  const probe = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
  try {
    await probe.connect();
    const keyspace = await probe.info('keyspace');
    if (await probe.dbsize() !== 0 || /^db\d+:keys=[1-9]/m.test(keyspace)) {
      throw new Error('Integration Redis is not empty — provision a fresh dedicated instance');
    }
  } finally {
    probe.disconnect();
  }

  ownedTestDb = ensureTestDatabase(testDb);
  try {
    await startIntegration(ownedTestDb, redisUrl);
  } catch (error) {
    // Vitest may not call global teardown when setup rejects.
    await teardown();
    throw error;
  }
}

async function startIntegration(testDb: IsolatedTestDb, redisUrl: string): Promise<void> {
  // The newly created test database is empty: pushing the schema cannot lose
  // data, so no destructive flag and no agent-detection evasion.
  prisma('db push', testDb.url, redisUrl);
  prisma('db seed', testDb.url, redisUrl);
  await seedDispatchHistory(testDb, prismaDbExecute);

  // The suite's API base URL — exported for the test workers.
  process.env['API_URL'] = SERVER_URL;
  process.env['MONOLITH_BASE_URL'] = SERVER_URL;

  // Our own monolith, bound to the TEST database on a dedicated port. A dev
  // server on :3000 is deliberately NOT reused: it would point the suite at
  // the working database.
  if (await reachable(`http://localhost:${SERVER_PORT}`, SERVER_PORT)) {
    throw new Error(
      `port ${SERVER_PORT} is already in use — set INTEGRATION_PORT to a free port for the integration suite`,
    );
  }
  // Spawn the monolith directly. Routing this through `pnpm --filter ... dev`
  // made pnpm print ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL for our own SIGTERM
  // teardown on every successful run, and `tsx watch` inserts a supervisor
  // process the harness cannot own.
  const monolithDir = resolve(ROOT, 'apps/backend/monolith');
  const tsxCli = resolve(monolithDir, 'node_modules/tsx/dist/cli.mjs');
  serverExiting = false;
  serverProc = spawn(process.execPath, [tsxCli, 'src/server.ts'], {
    cwd: monolithDir,
    stdio: 'inherit',
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: testDb.url,
      REDIS_URL: redisUrl,
      REDIS_FALLBACK_URL: '',
      TYPESENSE_URL: '',
      PORT: String(SERVER_PORT),
      // OTP_HMAC_SECRET: shared resolver — must be a real ≥32-char secret in raw
      // process.env — @faltu/utils/auth getSecretKey() rejects unset AND the
      // .env placeholder `<your-jwt-secret>`; env.ts's zod default doesn't
      // apply at sign/verify time.
      OTP_HMAC_SECRET: resolveOtpHmacSecret(),
      RATE_LIMIT_MAX: '100000',
      // Dev-login is enabled only for this disposable monolith. The Vitest
      // integration harness remains NODE_ENV=test; the DB is guarded above.
      NODE_ENV: 'development',
      // Default lifecycle integration must not contact a real or external PSP.
      // YouPI adapter tests use their own isolated provider fixtures.
      YOUPI_SANDBOX_ENABLED: '0',
      AUTH_DEV_LOGIN: readRootEnv('AUTH_DEV_LOGIN') ?? '1',
    },
  });
  if (!(await waitForServer(SERVER_PORT, 60_000))) {
    throw new Error(`Monolith did not start on :${SERVER_PORT} within 60s`);
  }

  // A monolith that dies mid-suite is a failure, not a teardown.
  serverProc.once('exit', (code, signal) => {
    if (serverExiting) return;
    console.error(
      `[integration] monolith exited unexpectedly (code=${code}, signal=${signal}) - the suite will fail`,
    );
    process.exitCode = 1;
  });

  // Riders on shift + a heartbeat, so the dispatch matcher has candidates.
  await pingRiderPositions();
  riderPingTimer = setInterval(() => {
    void pingRiderPositions().catch(() => console.warn('[integration] rider heartbeat failed'));
  }, 15_000);
  unrefTimer(riderPingTimer);
}

export async function teardown(): Promise<void> {
  if (riderPingTimer) {
    clearInterval(riderPingTimer);
    riderPingTimer = undefined;
  }
  if (serverProc?.pid && serverProc.exitCode === null && serverProc.signalCode === null) {
    serverExiting = true;
    const exited = new Promise<boolean>((r) => serverProc?.once('exit', () => r(true)));
    try {
      process.kill(-serverProc.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
    const soft = await Promise.race([
      exited,
      new Promise<boolean>((r) => {
        const timeout = setTimeout(() => r(false), 2000);
        unrefTimer(timeout);
      }),
    ]);
    if (!soft) {
      try {
        process.kill(-serverProc.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }
  serverProc = undefined;
  const dbToDrop = ownedTestDb;
  ownedTestDb = undefined;
  if (dbToDrop) dropTestDatabase(dbToDrop);
}
