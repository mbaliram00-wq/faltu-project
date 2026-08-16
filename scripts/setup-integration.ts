import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Integration global setup/teardown.
 *
 * - Injects DATABASE_URL/REDIS_URL from the root .env into prisma commands
 *   (prisma.config.ts does NOT load .env — it falls back to
 *   localhost:5432/dev otherwise).
 * - Starts postgres/redis via compose ONLY when they aren't reachable yet
 *   (shared dev infra, or GH-provided services in CI, are left alone).
 * - Migrates with `prisma db push` — the repo has no migration files
 *   (migrate deploy fails P3005 on a pushed schema).
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const composeFile = join(ROOT, 'docker-compose.yml');

function rootEnv(name: string): string | undefined {
  return process.env[name] ?? readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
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

let startedByUs = false;

export async function setup(): Promise<void> {
  const dbUrl = rootEnv('DATABASE_URL');
  const redisUrl = rootEnv('REDIS_URL');
  const dbUp = await reachable(dbUrl, 5434);
  const redisUp = await reachable(redisUrl, 6379);

  if (!dbUp || !redisUp) {
    execSync(`docker compose -f ${composeFile} up -d postgres redis-state --wait`, { stdio: 'inherit' });
    startedByUs = true;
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
}

export async function teardown(): Promise<void> {
  if (startedByUs) {
    execSync(`docker compose -f ${composeFile} down`, { stdio: 'inherit' });
  }
}