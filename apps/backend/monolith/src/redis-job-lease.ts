import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { logger as applicationLogger } from '@faltu/utils/logger';

const RENEW_JOB_LEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('EXPIRE', KEYS[1], ARGV[2])
end
return 0
`;
export const RELEASE_JOB_LEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/**
 * Renewable owner-token lease for singleton background jobs. A fixed EX lock
 * could lapse while a slow database sweep was still running, allowing a
 * second monolith instance to overlap it. Renew at one third of the TTL and
 * release only when this worker still owns the key.
 */
export async function runWithRedisJobLease(
  redis: Pick<Redis, 'set' | 'eval'>,
  logger: Pick<typeof applicationLogger, 'warn' | 'error'>,
  key: string,
  ttlSeconds: number,
  failureMessage: string,
  work: () => Promise<void>,
): Promise<void> {
  const ownerToken = randomUUID();
  let acquired: string | null;
  try {
    acquired = await redis.set(key, ownerToken, 'EX', ttlSeconds, 'NX');
  } catch (err) {
    logger.warn({ err }, failureMessage);
    return;
  }
  if (acquired !== 'OK') return;

  const heartbeat = setInterval(() => {
    void redis.eval(
      RENEW_JOB_LEASE_SCRIPT,
      1,
      key,
      ownerToken,
      String(ttlSeconds),
    ).then((result) => {
      if (Number(result) !== 1) {
        clearInterval(heartbeat);
        logger.error({ key }, 'Background job lease ownership lost');
      }
    }).catch((err: unknown) => {
      // Do not assume the lease is lost on one transient Redis error; the
      // next heartbeat retries, while the existing TTL remains authoritative.
      logger.warn({ err, key }, 'Background job lease renewal failed');
    });
  }, Math.max(1_000, Math.floor((ttlSeconds * 1_000) / 3)));
  heartbeat.unref();

  try {
    await work();
  } catch (err) {
    logger.warn({ err }, failureMessage);
  } finally {
    clearInterval(heartbeat);
    try {
      await redis.eval(RELEASE_JOB_LEASE_SCRIPT, 1, key, ownerToken);
    } catch (err) {
      logger.warn({ err, key }, 'Background job lease release failed');
    }
  }
}
