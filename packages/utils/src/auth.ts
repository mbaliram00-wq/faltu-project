import { randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { Request, Response, NextFunction } from 'express';

export interface AuthPayload {
  sub: string;
  role: string;
  storeId?: string;
  /**
   * Session id (JWT `jti`). Tokens re-minted for the same login (refresh,
   * outlet switch) keep it, so logout can revoke the whole session at once.
   */
  jti?: string;
  /** RFC 9449: proof-of-possession key thumbprint when token is DPoP-bound. */
  cnf?: { jkt: string };
  /** True when risk engine downgraded the session (step-up/high-risk login). */
  restricted?: boolean;
}

function getSecretKey(): Uint8Array {
  const secret = process.env['JWT_SECRET'];
  if (!secret || secret === '<your-jwt-secret>') {
    throw new Error('JWT_SECRET must be set to a valid secret');
  }
  return new TextEncoder().encode(secret);
}

export async function expressAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers['authorization'];
  if (!header?.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = header.slice(7);
  const user = await verifyToken(token);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' } });
    return;
  }
  (req as unknown as Record<string, unknown>).user = user;
  next();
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

/** Reject risk-downgraded (restricted) sessions on sensitive actions. */
export function requireUnrestricted(req: Request, res: Response, next: NextFunction): void {
  const user = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  if (user?.restricted) {
    res.status(403).json({ error: { code: 'RESTRICTED', message: 'Verify your identity to continue' } });
    return;
  }
  next();
}

export async function signToken(payload: AuthPayload, opts: { cnf?: { jkt: string } } = {}): Promise<string> {
  return new SignJWT({
    sub: payload.sub,
    role: payload.role,
    storeId: payload.storeId,
    ...(payload.restricted ? { restricted: true } : {}),
    ...(opts.cnf ? { cnf: { jkt: opts.cnf.jkt } } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(payload.jti ?? randomUUID())
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getSecretKey());
}

/** Verify a JWT against JWT_SECRET; null on any failure (non-throwing). */
export async function verifyToken(token: string): Promise<AuthPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (typeof payload['sub'] !== 'string') return null;
    const cnf = payload['cnf'] as { jkt?: string } | undefined;
    return {
      sub: payload['sub'],
      role: (payload['role'] as string) ?? 'buyer',
      storeId: payload['storeId'] as string | undefined,
      ...(typeof payload['jti'] === 'string' ? { jti: payload['jti'] } : {}),
      ...(payload['restricted'] === true ? { restricted: true } : {}),
      ...(cnf && typeof cnf.jkt === 'string' ? { cnf: { jkt: cnf.jkt } } : {}),
    };
  } catch {
    return null;
  }
}
