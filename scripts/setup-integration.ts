import { execSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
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

/**
 * Seeded dispatch pool — both riders stand at the same point on purpose: the
 * matcher normalises every factor across the pool, so identical positions
 * make the distance factors tie instead of cancelling each other out.
 */
const RIDER_POSITIONS: { id: string; lat: number; lng: number }[] = [
  { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', lat: 28.4595, lng: 77.0266 },
  { id: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', lat: 28.60, lng: 77.15 },
];

/** Seed ids shared with the journey tests. */
const FIXTURE = {
  buyerId: '11111111-1111-4111-8111-111111111111',
  adminId: '99999999-9999-4999-8999-999999999999',
  partnerId: '88888888-8888-4888-8888-888888888888',
  pickerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  riderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  darkStoreId: '22222222-2222-4222-8222-222222222222',
  darkProductId: '33333333-3333-4333-8333-333333333333',
  menuStoreId: '61000000-0000-4000-8000-000000000001',
  menuProductId: '61000000-0000-4000-8000-000000000101',
} as const;

async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function devLogin(userId: string, role: string, storeId?: string): Promise<string | null> {
  const res = await api('POST', '/auth/dev-login', {
    body: { userId, role, ...(storeId ? { storeId } : {}) },
  });
  return res.status === 200 ? ((res.body as { token: string }).token ?? null) : null;
}

/**
 * Put the pool rider on shift: the dispatch matcher drops positions older
 * than 90s, so a rider app's heartbeat is part of the environment a delivery
 * journey needs. The suite therefore pings the pool riders every 15s (the
 * cadence a real rider app uses) for as long as the suite runs.
 */
async function pingRiderPositions(): Promise<void> {
  for (const rider of RIDER_POSITIONS) {
    try {
      const login = await fetch(`${SERVER_URL}/auth/dev-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: rider.id, role: 'rider' }),
      });
      if (!login.ok) continue;
      const { token } = (await login.json()) as { token: string };
      await fetch(`${SERVER_URL}/dispatch/location`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ lat: rider.lat, lng: rider.lng }),
      });
    } catch {
      /* best effort — the next tick retries */
    }
  }
}

/**
 * Give the pool rider dispatch history.
 *
 * The matcher scores riders on distance, rating, idle time, store familiarity
 * and surge acceptance, then normalises every factor across the pool and only
 * offers when the best score clears the "good match" threshold (0.5). On a
 * pristine database no rider has any history, so all factors tie at 0.5 and
 * every order escalates to ops instead of being offered to a rider — a
 * delivery journey cannot run.
 *
 * This fixture replays delivered orders for the journey test's rider (the
 * pool's other rider keeps none), at both seeded stores, so store familiarity
 * and idle time separate the two riders and the test's rider is the one the
 * matcher offers the order to. All of it is disposable test data inside the
 * isolated database.
 */
async function seedDispatchHistory(): Promise<void> {
  const buyer = await devLogin(FIXTURE.buyerId, 'buyer');
  const admin = await devLogin(FIXTURE.adminId, 'admin');
  const picker = await devLogin(FIXTURE.pickerId, 'picker', FIXTURE.darkStoreId);
  const partnerMenu = await devLogin(FIXTURE.partnerId, 'partner', FIXTURE.menuStoreId);
  const rider = await devLogin(FIXTURE.riderId, 'rider');
  const webhookSecret = readRootEnv('PAYMENT_WEBHOOK_SECRET') ?? 'dev-webhook-secret-change-me';
  if (!buyer || !admin || !picker || !partnerMenu || !rider) return;

  const stores = [
    // Dark store: the pick floor (picker) takes it to PACKED.
    { storeId: FIXTURE.darkStoreId, productId: FIXTURE.darkProductId, steps: ['PICKING', 'PACKED'], actor: picker },
    // Menu store: the kitchen (partner) takes it to PACKED.
    {
      storeId: FIXTURE.menuStoreId,
      productId: FIXTURE.menuProductId,
      steps: ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED'],
      actor: partnerMenu,
    },
    // A second dark-store run so the rider is familiar with that store too.
    { storeId: FIXTURE.darkStoreId, productId: FIXTURE.darkProductId, steps: ['PICKING', 'PACKED'], actor: picker },
    // A second menu-store run so the rider is familiar with that store too.
    {
      storeId: FIXTURE.menuStoreId,
      productId: FIXTURE.menuProductId,
      steps: ['STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED'],
      actor: partnerMenu,
    },
  ];

  for (const store of stores) {
    const created = await api('POST', '/orders', {
      token: buyer,
      body: { storeId: store.storeId, items: [{ productId: store.productId, quantity: 1 }] },
    });
    if (created.status >= 400) continue;
    const orderId = (created.body as { id: string }).id;

    const checkout = await api('POST', '/payments/checkout', { token: buyer, body: { orderId } });
    if (checkout.status >= 400) continue;
    const paymentId = (checkout.body as { id: string }).id;

    // Confirm the payment the way the PSP webhook would (HMAC over the raw body).
    const raw = JSON.stringify({ paymentId, gatewayTxId: `fixture_${Date.now()}` });
    const sig = createHmac('sha256', webhookSecret).update(raw).digest('hex');
    const paid = await fetch(`${SERVER_URL}/payments/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': sig,
        'x-webhook-secret': webhookSecret,
      },
      body: raw,
    });
    if (!paid.ok) continue;

    let packed = false;
    for (const status of store.steps) {
      const res = await api('PATCH', `/orders/${orderId}/status`, {
        token: store.actor,
        body: { status },
      });
      if (res.status >= 400) break;
      if (status === 'PACKED') packed = true;
    }
    if (!packed) {
      continue;
    }

    // Assign the pool rider and deliver — the assignment is the history the
    // matcher reads (idle time + store familiarity).
    const assigned = await api('POST', '/dispatch/assign', {
      token: admin,
      body: { orderId, riderId: FIXTURE.riderId },
    });
    if (assigned.status >= 400) {
      continue;
    }
    for (const status of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      await api('PATCH', `/orders/${orderId}/status`, { token: rider, body: { status } });
    }
  }
  console.log('[integration] fixture: dispatch history seeded');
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
  // The newly created test database is empty: pushing the schema cannot lose
  // data, so no destructive flag and no agent-detection evasion.
  prisma('db push', testDb.url, redisUrl);
  prisma('db seed', testDb.url, redisUrl);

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
    try {
      process.kill(-serverProc.pid!, 'SIGTERM');
    } catch {
      /* already gone */
    }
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
  // Riders with a delivery history, so the matcher can clear its threshold.
  await seedDispatchHistory();
  riderPingTimer = setInterval(() => void pingRiderPositions(), 15_000);
  unrefTimer(riderPingTimer);
}

export async function teardown(): Promise<void> {
  if (riderPingTimer) {
    clearInterval(riderPingTimer);
    riderPingTimer = undefined;
  }
  if (serverProc?.pid) {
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
  const dbToDrop = ownedTestDb;
  ownedTestDb = undefined;
  if (dbToDrop) dropTestDatabase(dbToDrop);
}
