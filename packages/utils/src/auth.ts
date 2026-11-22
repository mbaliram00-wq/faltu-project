import { randomBytes, createHash } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export interface AuthPayload {
  sub: string;
  role: string;
  storeId?: string;
  jti?: string;
  /** SHA-256 token session key; server-internal and never accepted from clients. */
  sessionId?: string;
  cnf?: { jkt: string };
  restricted?: boolean;
}

export const STORE_SCOPED_ROLES = new Set(['picker', 'packer', 'kitchen', 'manager', 'supplier']);

export function otpHmacSecret(): string {
  const secret = process.env['OTP_HMAC_SECRET'];
  if (!secret || secret === '<your-otp-hmac-secret>') {
    throw new Error('OTP_HMAC_SECRET must be set to a valid secret');
  }
  return secret;
}

export interface SessionKv {
  get: (k: string) => Promise<string | null>;
  set: (k: string, v: string, ttlSec: number) => Promise<unknown>;
  del: (k: string) => Promise<unknown>;
}

/** Redis adapter for security-sensitive session mutations that must be atomic. */
export interface AtomicSessionKv extends SessionKv {
  eval: (script: string, numKeys: number, ...args: (string | number)[]) => Promise<unknown>;
}

const SESSION_TTL_SEC = 24 * 3600;

/** Shared deny-list prefix used by HTTP and WebSocket session validation. */
export const SESSION_REVOKED_PREFIX = 'faltu:auth:revoked:';
// Preserve token → session-family lookup for the full refresh-token window.
const SESSION_FAMILY_TTL_SEC = 7 * 24 * 3600;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionKey(sessionId: string): string {
  return `faltu:auth:session:${sessionId}`;
}

export function sessionFamilyKey(sessionId: string): string {
  return `faltu:auth:session-family:${sessionId}`;
}

export async function createSession(
  kv: SessionKv,
  payload: Omit<AuthPayload, 'jti'> & { jti?: string },
  ttlSec: number = SESSION_TTL_SEC,
): Promise<{ token: string; sessionId: string }> {
  const token = randomBytes(32).toString('base64url');
  const sessionId = hashToken(token);
  const familyId = payload.jti ?? sessionId;
  const record = JSON.stringify({
    sub: payload.sub,
    role: payload.role,
    storeId: payload.storeId,
    // jti identifies the revocable login/session family. Older sessions
    // without this field continue to use their token-specific session ID.
    jti: familyId,
    restricted: payload.restricted ?? false,
    cnf: payload.cnf,
    createdAt: Date.now(),
  });
  await kv.set(sessionKey(sessionId), record, ttlSec);
  // Logout may race with refresh, which removes the access-session record.
  // Retain a short-lived family index so logout can still revoke the family.
  await kv.set(sessionFamilyKey(sessionId), familyId, SESSION_FAMILY_TTL_SEC);
  return { token, sessionId };
}

export async function resolveSession(kv: SessionKv, token: string): Promise<AuthPayload | null> {
  if (!token) return null;
  try {
    const sessionId = hashToken(token);
    const raw = await kv.get(sessionKey(sessionId));
    if (!raw) return null;
    const data = JSON.parse(raw) as {
      sub: string;
      role: string;
      storeId?: string;
      jti?: string;
      restricted?: boolean;
      cnf?: { jkt: string };
    };
    if (typeof data.sub !== 'string') return null;
    return {
      sub: data.sub,
      role: data.role ?? 'buyer',
      storeId: data.storeId,
      jti: data.jti ?? sessionId,
      sessionId,
      restricted: data.restricted === true ? true : undefined,
      cnf: data.cnf,
    };
  } catch {
    return null;
  }
}

export async function resolveSessionFamily(kv: SessionKv, token: string): Promise<string | null> {
  if (!token) return null;
  const sessionId = hashToken(token);
  const familyId = await kv.get(sessionFamilyKey(sessionId));
  if (familyId) return familyId;
  // Compatibility for sessions created before the family index existed.
  const raw = await kv.get(sessionKey(sessionId));
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { jti?: unknown };
    return typeof data.jti === 'string' ? data.jti : sessionId;
  } catch {
    return null;
  }
}

export async function revokeSession(kv: SessionKv, sessionIdOrToken: string): Promise<void> {
  const sessionId = sessionIdOrToken.length === 64 ? sessionIdOrToken : hashToken(sessionIdOrToken);
  await kv.del(sessionKey(sessionId));
}

/**
 * Atomically patch a live session without extending its lifetime.
 *
 * A GET → SET sequence can resurrect a session if logout/revocation deletes
 * the key between those commands. Redis executes this script atomically with
 * DEL, so either this patch happens before revocation (and DEL wins) or after
 * it (and the missing key is rejected). PTTL is retained; persistent or
 * expired keys are rejected because issued access sessions must have a TTL.
 */
export const UPDATE_SESSION_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then return 0 end

local data = cjson.decode(raw)
local patch = cjson.decode(ARGV[1])
if patch.role ~= nil then data.role = patch.role end
if patch.storeId ~= nil then data.storeId = patch.storeId end
if patch.restricted ~= nil then data.restricted = patch.restricted end

redis.call('SET', KEYS[1], cjson.encode(data), 'PX', ttl)
return 1
`;

export async function updateSession(
  kv: AtomicSessionKv,
  sessionId: string,
  patch: Partial<Pick<AuthPayload, 'role' | 'storeId' | 'restricted'>>,
): Promise<boolean> {
  const result = await kv.eval(
    UPDATE_SESSION_SCRIPT,
    1,
    sessionKey(sessionId),
    JSON.stringify(patch),
  );
  return Number(result) === 1;
}

export function expressAuth(kv: SessionKv) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers['authorization'];
    let token: string | undefined;
    if (header?.startsWith('Bearer ')) token = header.slice(7);
    if (!token) {
      next();
      return;
    }
    const user = await resolveSession(kv, token);
    if (!user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session' } });
      return;
    }
    const requestContext = req as unknown as Record<string, unknown>;
    requestContext['user'] = user;
    // Only a successfully resolved bearer token may bypass browser CSRF checks.
    requestContext['authSource'] = 'bearer';
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    return;
  }
  next();
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
    if (!user || !roles.includes(user.role)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
      return;
    }
    next();
  };
}

export function requireUnrestricted(req: Request, res: Response, next: NextFunction): void {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  if (user?.restricted) {
    res.status(403).json({ error: { code: 'RESTRICTED', message: 'Verify your identity to continue' } });
    return;
  }
  next();
}