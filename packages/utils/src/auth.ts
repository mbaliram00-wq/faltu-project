import { jwtVerify, SignJWT } from 'jose';
import type { Request, Response, NextFunction } from 'express';

export interface AuthPayload {
  sub: string;
  role: string;
  storeId?: string;
}

function getSecretKey(): Uint8Array {
  const secret = process.env['JWT_SECRET'];
  if (!secret || secret === '<your-jwt-secret>') {
    throw new Error('JWT_SECRET must be set to a valid secret');
  }
  return new TextEncoder().encode(secret);
}

export async function expressAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers['authorization'];
  if (!header?.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = header.slice(7);
  const user = await verifyToken(token);
  if (user) {
    (req as unknown as Record<string, unknown>).user = user;
  }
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

export async function signToken(payload: AuthPayload): Promise<string> {
  return new SignJWT({ sub: payload.sub, role: payload.role, storeId: payload.storeId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getSecretKey());
}

/** Verify a JWT against JWT_SECRET; null on any failure (non-throwing). */
export async function verifyToken(token: string): Promise<AuthPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (typeof payload['sub'] !== 'string') return null;
    return {
      sub: payload['sub'],
      role: (payload['role'] as string) ?? 'buyer',
      storeId: payload['storeId'] as string | undefined,
    };
  } catch {
    return null;
  }
}
