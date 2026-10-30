import { describe, it, expect } from 'vitest';
import { createSession, resolveSession, revokeSession, requireUnrestricted, sessionKey } from './auth.js';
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

function makeKv() {
  const store = new Map<string, string>();
  return {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string, _ttl: number) => {
      store.set(k, v);
    },
    del: async (k: string) => {
      store.delete(k);
    },
    store,
  };
}

describe('createSession/resolveSession', () => {
  it('creates and resolves a session', async () => {
    const kv = makeKv();
    const { token, sessionId } = await createSession(kv as any, { sub: 'u1', role: 'buyer' });
    expect(typeof token).toBe('string');
    const resolved = await resolveSession(kv as any, token);
    expect(resolved).toMatchObject({ sub: 'u1', role: 'buyer', jti: sessionId, sessionId });
  });

  it('returns null for unknown token', async () => {
    const kv = makeKv();
    await expect(resolveSession(kv as any, 'nope')).resolves.toBeNull();
  });

  it('revokes a session', async () => {
    const kv = makeKv();
    const { token, sessionId } = await createSession(kv as any, { sub: 'u1', role: 'buyer' });
    await revokeSession(kv as any, sessionId);
    await expect(resolveSession(kv as any, token)).resolves.toBeNull();
  });

  it('revokes by raw token', async () => {
    const kv = makeKv();
    const { token } = await createSession(kv as any, { sub: 'u1', role: 'buyer' });
    await revokeSession(kv as any, token);
    await expect(resolveSession(kv as any, token)).resolves.toBeNull();
  });

  it('preserves a shared revocation family across rotated access credentials', async () => {
    const kv = makeKv();
    const familyId = 'login-family-1';
    const first = await createSession(kv as any, { sub: 'u1', role: 'buyer', jti: familyId });
    const successor = await createSession(kv as any, { sub: 'u1', role: 'buyer', jti: familyId });

    await expect(resolveSession(kv as any, first.token)).resolves.toMatchObject({ jti: familyId });
    await expect(resolveSession(kv as any, successor.token)).resolves.toMatchObject({ jti: familyId });
    await kv.set(`faltu:auth:revoked:${familyId}`, '1', 60);
    const resolvedSuccessor = await resolveSession(kv as any, successor.token);
    expect(resolvedSuccessor?.jti).toBe(familyId);
    expect((await kv.get(`faltu:auth:revoked:${resolvedSuccessor!.jti}`))).toBe('1');
  });
});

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

describe('requireUnrestricted', () => {
  it('blocks restricted sessions', async () => {
    const { requireUnrestricted } = await import('./auth.js');
    let statusCode = 0;
    const res = {
      status: (code: number) => {
        statusCode = code;
        return res;
      },
      json: () => res,
    } as unknown as Response;
    const req = { user: { restricted: true } } as unknown as Request;
    requireUnrestricted(req, res, (() => {}) as NextFunction);
    expect(statusCode).toBe(403);
  });
});