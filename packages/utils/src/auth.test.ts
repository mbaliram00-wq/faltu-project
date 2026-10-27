import { describe, it, expect, beforeAll } from 'vitest';
import { signToken, verifyToken, requireUnrestricted } from './auth.js';
import type { Request, Response, NextFunction } from 'express';

type Handler = (req: Request, res: Response, next: NextFunction) => void;

function mockReq(user?: Record<string, string>): Request {
  return { headers: {}, ...(user ? { user } : {}) } as unknown as Request;
}

function mockRes(): Response {
  let statusCode = 0;
  let body: unknown = null;
  const res = {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: unknown) => {
      body = data;
      return res;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  } as unknown as Response;
  return res;
}

describe('requireAuth', () => {
  it('passes when user is set', async () => {
    const { requireAuth } = await import('./auth.js');
    let called = false;
    requireAuth(mockReq({ sub: 'u1', role: 'buyer' }), mockRes(), (() => {
      called = true;
    }) as NextFunction);
    expect(called).toBe(true);
  });

  it('returns 401 when no user', async () => {
    const { requireAuth } = await import('./auth.js');
    let statusCode = 0;
    const res = {
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: () => res,
    } as unknown as Response;
    requireAuth(mockReq(), res, (() => {}) as NextFunction);
    expect(statusCode).toBe(401);
  });
});

describe('requireRole', () => {
  it('passes when role matches', async () => {
    const { requireRole } = await import('./auth.js');
    let called = false;
    requireRole('admin')(mockReq({ sub: 'u1', role: 'admin' }), mockRes(), (() => {
      called = true;
    }) as NextFunction);
    expect(called).toBe(true);
  });

  it('blocks when role mismatches', async () => {
    const { requireRole } = await import('./auth.js');
    let statusCode = 0;
    const res = {
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: () => res,
    } as unknown as Response;
    requireRole('admin')(mockReq({ sub: 'u1', role: 'buyer' }), res, (() => {}) as NextFunction);
    expect(statusCode).toBe(403);
  });
});

describe('signToken', () => {
  beforeAll(() => {
    process.env['JWT_SECRET'] = 'a'.repeat(32);
  });

  it('produces a JWT string', async () => {
    const token = await signToken({ sub: 'u1', role: 'buyer' });
    expect(typeof token).toBe('string');
    expect(token.split('.').length).toBe(3);
  });
});

describe('verifyToken', () => {
  beforeAll(() => {
    process.env['JWT_SECRET'] = 'a'.repeat(32);
  });

  it('round-trips a signed token to its payload', async () => {
    const token = await signToken({ sub: 'u1', role: 'rider', storeId: 's1' });
    await expect(verifyToken(token)).resolves.toEqual({
      sub: 'u1',
      role: 'rider',
      storeId: 's1',
      jti: expect.any(String),
    });
  });

  it('returns null for a garbage token', async () => {
    await expect(verifyToken('not.a.jwt')).resolves.toBeNull();
  });

  it('round-trips restricted flag in token', async () => {
    const token = await signToken({ sub: 'u1', role: 'buyer', restricted: true });
    await expect(verifyToken(token)).resolves.toEqual({
      sub: 'u1',
      role: 'buyer',
      restricted: true,
      jti: expect.any(String),
    });
  });

  it('keeps the session id when one is supplied (logout revokes the whole session)', async () => {
    const token = await signToken({ sub: 'u1', role: 'partner', jti: 'session-1' });
    const payload = await verifyToken(token);
    expect(payload?.jti).toBe('session-1');
  });

  it('mints a fresh session id per token', async () => {
    const a = await verifyToken(await signToken({ sub: 'u1', role: 'buyer' }));
    const b = await verifyToken(await signToken({ sub: 'u1', role: 'buyer' }));
    expect(a?.jti).not.toBe(b?.jti);
  });
});

describe('requireUnrestricted', () => {
  it('passes normal sessions', () => {
    const res = mockRes();
    let called = false;
    requireUnrestricted(mockReq({ sub: 'u1', role: 'buyer' }), res, () => {
      called = true;
    });
    expect(called).toBe(true);
    expect(res.statusCode).toBe(0);
  });

  it('rejects restricted sessions with 403', () => {
    const res = mockRes();
    requireUnrestricted(mockReq({ sub: 'u1', role: 'buyer', restricted: 'true' }), res, () => {
      throw new Error('should not call next');
    });
    expect(res.statusCode).toBe(403);
    expect(((res as unknown as { body: { error: { code: string } } }).body).error.code).toBe('RESTRICTED');
  });

  it('returns null when the secret does not match', async () => {
    const token = await signToken({ sub: 'u1', role: 'buyer' });
    process.env['JWT_SECRET'] = 'b'.repeat(32);
    try {
      await expect(verifyToken(token)).resolves.toBeNull();
    } finally {
      process.env['JWT_SECRET'] = 'a'.repeat(32);
    }
  });
});
