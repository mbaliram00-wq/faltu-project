export function resolveIntegrationRedis(testUrl: string | undefined, devUrl = 'redis://localhost:6379', fallbackUrl?: string): string {
  // Only an explicitly provisioned loopback Redis instance, using database 0.
  // The seed's raw RESP connection does not support AUTH, TLS or SELECT.
  const match = /^redis:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/0$/.exec(testUrl ?? '');
  if (!match || match[0] !== testUrl || Number(match[1]) > 65535 || Number(match[1]) === 6379) {
    throw new Error('TEST_REDIS_URL must point to a fresh dedicated loopback Redis instance on a non-default port, using /0');
  }
  const port = Number(match[1]);
  for (const raw of [devUrl, fallbackUrl]) {
    if (!raw) continue;
    let target;
    try {
      target = new URL(raw);
      if (!['redis:', 'rediss:'].includes(target.protocol) || !target.hostname || target.search || target.hash) throw new Error();
    } catch {
      throw new Error('Cannot verify working Redis endpoint');
    }
    if (Number(target.port || 6379) === port) throw new Error('TEST_REDIS_URL must not use the port of a working Redis endpoint');
  }
  return match[0];
}
