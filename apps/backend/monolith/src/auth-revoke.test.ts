import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { isSessionRevoked, revocationGuard, revokeSession } from './auth-revoke.js';

function memKv() {
  const m = new Map<string, string>();
  return {
    m,
    set: vi.fn(async (k: string, v: string) => { m.set(k, v); }),
    get: vi.fn(async (k: string) => m.get(k) ?? null),
    del: vi.fn(async (k: string) => { m.delete(k); }),
  };
}

function mockReq(user?: { jti?: string }): Request {
  return { headers: {}, ...(user ? { user } : {}) } as unknown as Request;
}

function mockRes(): { res: Response; status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> } {
  const status = vi.fn();
  const json = vi.fn();
  const res = { status, json } as unknown as Response;
  status.mockReturnValue(res);
  json.mockReturnValue(res);
  return { res, status, json };
}

describe('revokeSession', () => {
  it('marks the session id revoked', async () => {
    const kv = memKv();
    expect(await isSessionRevoked(kv, 'jti-1')).toBe(false);
    await revokeSession(kv, 'jti-1');
    expect(await isSessionRevoked(kv, 'jti-1')).toBe(true);
    expect(await isSessionRevoked(kv, 'jti-2')).toBe(false);
  });
});

describe('revocationGuard', () => {
  it('passes anonymous requests through', async () => {
    const kv = memKv();
    const next = vi.fn() as unknown as NextFunction;
    await revocationGuard(kv)(mockReq(), mockRes().res, next);
    expect(next).toHaveBeenCalled();
  });

  it('passes a live session through', async () => {
    const kv = memKv();
    const next = vi.fn() as unknown as NextFunction;
    await revocationGuard(kv)(mockReq({ jti: 'jti-1' }), mockRes().res, next);
    expect(next).toHaveBeenCalled();
  });

  it('rejects a revoked session with 401', async () => {
    const kv = memKv();
    await revokeSession(kv, 'jti-1');
    const { res, status, json } = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    await revocationGuard(kv)(mockReq({ jti: 'jti-1' }), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({ error: { code: 'UNAUTHORIZED', message: 'Session revoked' } });
  });
});
