import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import type { AuthPayload } from '@faltu/utils/auth';

export type RateLimitKey = (req: Request) => string;

/**
 * One Redis counter namespace per limiter family (issue #470). rate-limit-redis
 * defaults every store to the shared `rl:` keyspace, so a guest catalog burst
 * used to spend the auth endpoint's budget: one IP, one counter, one 429 across
 * all families. Namespaces must stay stable — changing one resets its counters.
 */
export const RATE_LIMIT_NAMESPACES = [
  'global',
  'auth',
  'orders-post',
  'cart',
  'location-ingest',
  'admin',
  'webhook',
  'public',
  'catalog',
  'ai',
] as const;

export type RateLimitNamespace = (typeof RATE_LIMIT_NAMESPACES)[number];

/** The Redis key prefix RedisStore appends its identity key to. */
export const rateLimitPrefix = (namespace: RateLimitNamespace): string => `rl:${namespace}:`;

const authOf = (req: Request): AuthPayload | undefined =>
  (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;

export const ipKey: RateLimitKey = (req) => ipKeyGenerator(req.ip ?? 'unknown');

export const userIdKey: RateLimitKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');

export const riderIdKey: RateLimitKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');

export const adminKey: RateLimitKey = (req) => {
  const auth = authOf(req);
  return auth?.role === 'admin' ? `admin:${auth.sub}` : ipKeyGenerator(req.ip ?? 'unknown');
};