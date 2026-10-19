import type { Request } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import type { AuthPayload } from '@faltu/utils/auth';

export type RateLimitKey = (req: Request) => string;

const authOf = (req: Request): AuthPayload | undefined =>
  (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;

export const ipKey: RateLimitKey = (req) => ipKeyGenerator(req.ip ?? 'unknown');

export const userIdKey: RateLimitKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');

export const riderIdKey: RateLimitKey = (req) => authOf(req)?.sub ?? ipKeyGenerator(req.ip ?? 'unknown');

export const adminKey: RateLimitKey = (req) => {
  const auth = authOf(req);
  return auth?.role === 'admin' ? `admin:${auth.sub}` : ipKeyGenerator(req.ip ?? 'unknown');
};