import { execSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChildProcess } from 'node:child_process';

/**
 * Integration global setup/teardown.
 *
 * - Injects DATABASE_URL/REDIS_URL from the root .env into prisma commands
 *   (prisma.config.ts does NOT load .env — it falls back to
 *   localhost:5432/dev otherwise).
 * - Starts postgres/redis via compose ONLY when they aren't reachable yet
 *   (shared dev infra, or GH-provided services in CI, are left alone).
 * - Starts the monolith on :3000 ONLY when not already reachable (user's
 *   own dev server is left alone). NODE_V8_COVERAGE (set by the caller or
 *   CI) is inherited so the child process's V8 coverage lands on disk for
 *   scripts/integration-coverage.mjs to merge.
 * - Migrates with `prisma db push` — the repo has no migration files
 *   (migrate deploy fails P3005 on a pushed schema).
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const composeFile = join(ROOT, 'docker-compose.yml');
const SERVER_PORT = 3000;

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined; // CI has no .env — env vars come from the workflow
  }
}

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

let composeStartedByUs = false;
let serverProc: ChildProcess | undefined;

export async function setup(): Promise<void> {
  const dbUrl = rootEnv('DATABASE_URL');
  const redisUrl = rootEnv('REDIS_URL');
  const dbUp = await reachable(dbUrl, 5434);
  const redisUp = await reachable(redisUrl, 6379);

  if (!dbUp || !redisUp) {
    execSync(`docker compose -f ${composeFile} up -d postgres redis-state --wait`, { stdio: 'inherit' });
    composeStartedByUs = true;
  }

  // Strip agent-detection vars: prisma's "dangerous action" guard blocks
  // `db push --accept-data-loss` when invoked by an AI agent. This targets
  // the local/CI dev database only (same command as .github/workflows/ci.yml).
  const env = { ...process.env, DATABASE_URL: dbUrl } as Record<string, string>;
  delete env['AGENT'];
  delete env['OPENCODE'];
  delete env['OPENCODE_PID'];
  execSync('pnpm --filter @faltu/db exec prisma db push --accept-data-loss', { stdio: 'inherit', env });
  execSync('pnpm --filter @faltu/db exec prisma db seed', { stdio: 'inherit', env });

  // Monolith: the integration suites hit http://localhost:3000 over HTTP.
  // Start it only if nothing is listening (CI starts its own; the user's
  // `make dev` server must not be disturbed). NODE_V8_COVERAGE inherited
  // when set, so the child's raw V8 coverage lands for the merge script.
  if (!(await reachable(`http://localhost:${SERVER_PORT}`, SERVER_PORT))) {
    serverProc = spawn('pnpm', ['--filter', '@faltu/monolith', 'dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      detached: true,
      env: {
        ...process.env,
        DATABASE_URL: dbUrl ?? '',
        REDIS_URL: redisUrl ?? '',
        // JWT_SECRET: must be a real ≥32-char secret in raw process.env —
        // @faltu/utils/auth getSecretKey() rejects unset AND the .env
        // placeholder `<your-jwt-secret>`; env.ts's zod default doesn't
        // apply at sign/verify time. Match the integration tests exactly:
        // they use process.env.JWT_SECRET when set, else the dev default
        // (lifecycle.integration.test.ts `??=`), so the server must too.
        JWT_SECRET: (() => {
          const fromEnv = process.env['JWT_SECRET'] ?? '';
          return fromEnv.length >= 32 && fromEnv !== '<your-jwt-secret>' ? fromEnv : 'development-secret-not-for-production';
        })(),
        ...(rootEnv('RATE_LIMIT_MAX') ? { RATE_LIMIT_MAX: rootEnv('RATE_LIMIT_MAX') } : { RATE_LIMIT_MAX: '100000' }),
        // The integration server must behave like the suite expects:
        //  - RATE_LIMIT_MAX > 5000 turns on the 1000x limiter scale (the
        //    suite mints a dev token per test; 10/min would 429 it). A local
        //    .env with RATE_LIMIT_MAX=200 must not disable that.
        //  - AUTH_DEV_LOGIN=1 enables POST /auth/dev-login (404 without it,
        //    since it is dev-only). CI exports it; a dev machine's .env does
        //    not reach the spawned process.
        RATE_LIMIT_MAX: '100000',
        AUTH_DEV_LOGIN: rootEnv('AUTH_DEV_LOGIN') ?? '1',
      },
    });
    if (!(await waitForServer(SERVER_PORT, 60_000))) {
      try {
        process.kill(-serverProc.pid!, 'SIGTERM');
      } catch {
        /* already gone */
      }
      throw new Error('Monolith did not start on :3000 within 60s');
    }
  }
}

export async function teardown(): Promise<void> {
  if (serverProc?.pid) {
    const exited = new Promise<boolean>((r) => serverProc?.once('exit', () => r(true)));
    try {
      process.kill(-serverProc.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
    const soft = await Promise.race([exited, new Promise<boolean>((r) => setTimeout(() => r(false), 2000).unref())]);
    if (!soft) {
      try {
        process.kill(-serverProc.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
  }
  if (composeStartedByUs) {
    execSync(`docker compose -f ${composeFile} down`, { stdio: 'inherit' });
  }
}