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
 * Fail closed for scripts that mutate test or demo data through an endpoint.
 * Remote staging targets require an explicit opt-in; production is never
 * an allowed target.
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
  if (target.username || target.password || target.search || target.hash) {
    throw new Error(`Refusing ${label}: credentials, query strings and fragments are not allowed in target URLs.`);
  }

  const hostname = target.hostname.toLowerCase();
  const loopback = hostname.startsWith('127.');
  if (!LOCAL_HOSTS.has(hostname) && !loopback) {
    const labels = hostname.replace(/^\[|\]$/g, '').split(/[.-]/).filter(Boolean);
    const explicitlyProduction = labels.some((part) =>
      ['prod', 'production', 'live', 'primary'].includes(part),
    );
    if (explicitlyProduction) {
      throw new Error(`Refusing ${label}: production-like target hostnames are never allowed for E2E fixtures.`);
    }
    if (env.ALLOW_REMOTE_E2E_TARGETS !== 'yes') {
      throw new Error(
        `Refusing ${label}: non-local targets require ALLOW_REMOTE_E2E_TARGETS=yes (production remains blocked).`,
      );
    }
    const nonProductionLabels = new Set([
      'dev', 'development', 'test', 'testing', 'staging', 'stage', 'e2e', 'qa', 'sandbox',
    ]);
    if (!labels.some((part) => nonProductionLabels.has(part))) {
      throw new Error(
        `Refusing ${label}: remote E2E targets must include a dev/test/staging/e2e environment label.`,
      );
    }
  }
}
