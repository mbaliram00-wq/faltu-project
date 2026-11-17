/**
 * Server-side session revocation.
 *
 * An opaque access token remains valid while its Redis session record exists,
 * so clearing client state alone cannot end a session. Every token minted
 * for one login shares a session id (`jti`); logout
 * writes that id to a deny-list and the guard rejects the whole session —
 * including tokens re-minted later (outlet switch, refresh).
 */
import type { Request, Response, NextFunction } from 'express';
import { SESSION_REVOKED_PREFIX } from '@faltu/utils/auth';
import type { AuthPayload } from '@faltu/utils/auth';

export const REVOKED_PREFIX = SESSION_REVOKED_PREFIX;
/** Matches the 7-day refresh-token lifetime — a revoked id is useless after it. */
const REVOKE_TTL_SEC = 7 * 24 * 3600;

export interface RevokeKv {
  set: (k: string, v: string, ttlSec: number) => Promise<unknown>;
  get: (k: string) => Promise<string | null>;
  del: (k: string) => Promise<unknown>;
}

export function revokedKey(jti: string): string {
  return `${REVOKED_PREFIX}${jti}`;
}

export async function revokeSession(kv: RevokeKv, jti: string): Promise<void> {
  await kv.set(revokedKey(jti), '1', REVOKE_TTL_SEC);
}

export async function isSessionRevoked(kv: RevokeKv, jti: string): Promise<boolean> {
  return (await kv.get(revokedKey(jti))) !== null;
}

/** Reject requests whose session was revoked. No-op for anonymous requests. */
export function revocationGuard(kv: RevokeKv) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
    if (user?.jti && (await isSessionRevoked(kv, user.jti))) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Session revoked' } });
      return;
    }
    next();
  };
}
