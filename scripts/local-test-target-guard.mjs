import { pathToFileURL } from 'node:url';

const PRODUCTION_HOSTS = new Set(['api.faltu.com', 'faltu.com', 'www.faltu.com']);

const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'host.docker.internal',
  'postgres',
  'monolith',
  '10.0.2.2',
]);

/**
 * Fail closed for scripts that mutate demo/test accounts, orders, or fixtures
 * through HTTP(S), WS(S), or Redis endpoints. Remote staging targets require an
 * explicit opt-in; production is never an allowed target.
 */
export function assertLocalTestTarget(rawUrl, label, env = process.env) {
  if (env.NODE_ENV === 'production') {
    throw new Error(`Refusing ${label}: NODE_ENV=production is never allowed for test fixtures.`);
  }

  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    throw new Error(`Refusing ${label}: URL is invalid.`);
  }

  if (!['http:', 'https:', 'ws:', 'wss:', 'redis:', 'rediss:'].includes(target.protocol)) {
    throw new Error(`Refusing ${label}: only HTTP(S), WS(S), and Redis targets are supported.`);
  }

  const hostname = target.hostname.toLowerCase().replace(/\.$/, '');
  if (PRODUCTION_HOSTS.has(hostname) || hostname.endsWith('.faltu.com')) {
    throw new Error(`Refusing ${label}: documented Faltu production hosts are never valid E2E targets.`);
  }
  const octets = hostname.split('.');
  const loopback = octets.length === 4
    && octets[0] === '127'
    && octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  if (!LOCAL_HOSTS.has(hostname) && !loopback && env.ALLOW_REMOTE_E2E_TARGETS !== 'yes') {
    throw new Error(
      `Refusing ${label}: non-local targets require ALLOW_REMOTE_E2E_TARGETS=yes (production remains blocked).`,
    );
  }
}

// CLI form for Bash wrappers: node scripts/local-test-target-guard.mjs <url> [label]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [rawUrl, label = 'API_URL'] = process.argv.slice(2);
  try {
    assertLocalTestTarget(rawUrl ?? process.env.API_URL ?? 'http://localhost:3000', label);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
