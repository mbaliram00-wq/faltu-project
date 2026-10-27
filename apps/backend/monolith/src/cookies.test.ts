import { describe, it, expect } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE, SESSION_COOKIE, attachCookieAuth, clearAuthCookies, csrfGuard, requireCookieAuth, setAuthCookies } from './cookies.js';
import { signToken } from '@faltu/utils/auth';

process.env['JWT_SECRET'] = 'cookie-test-secret-not-for-production';

function mockRes(): { res: Response; setCookies: () => string } {
  const headers: string[] = [];
  const res = {
    append: (_name: string, v: string) => {
      headers.push(v);
      return res;
    },
    status: (code: number) => ({ json: () => ({ statusCode: code }) }),
  } as unknown as Response;
  return { res, setCookies: () => headers.join('\n') };
}

function mockReq(over: Partial<Request> = {}): Request {
  return {
    headers: {},
    method: 'POST',
    ...over,
  } as Request;
}

function call(
  mw: (req: Request, res: Response, next: NextFunction) => void,
  req: Request,
  res: Response,
): { next: boolean; status: number } {
  let status = 0;
  let next = false;
  const wrappedRes = {
    ...res,
    status: (code: number) => {
      status = code;
      return { json: () => undefined };
    },
  } as unknown as Response;
  mw(req, wrappedRes, (() => {
    next = true;
  }) as NextFunction);
  return { next, status };
}

describe('setAuthCookies', () => {
  it('sets HttpOnly session + non-HttpOnly csrf cookies (SameSite=Strict, 24h)', () => {
    const { res, setCookies } = mockRes();
    setAuthCookies(res, 'jwt.token.here');
    const out = setCookies();
    expect(out).toContain(`${SESSION_COOKIE}=jwt.token.here`);
    expect(out).toContain('HttpOnly');
    expect(out).toContain('SameSite=Strict');
    expect(out).toContain('Max-Age=86400');
    expect(out).toMatch(new RegExp(`${CSRF_COOKIE}=[0-9a-f-]{36}`));
    const csrfLine = out.split('\n').find((l) => l.startsWith(`${CSRF_COOKIE}=`))!;
    expect(csrfLine).not.toContain('HttpOnly');
  });

  it('clearAuthCookies expires both cookies', () => {
    const { res, setCookies } = mockRes();
    clearAuthCookies(res);
    const out = setCookies();
    expect(out).toContain(`${SESSION_COOKIE}=; Max-Age=0; Path=/; SameSite=Strict`);
    expect(out).toContain(`${CSRF_COOKIE}=; Max-Age=0; Path=/; SameSite=Strict`);
    expect(out).toContain('faltu_refresh=; HttpOnly; Max-Age=0; Path=/auth; SameSite=Strict');
  });
});

describe('csrfGuard', () => {
  it('skips mutating requests without a session cookie', () => {
    const { next, status } = call(csrfGuard, mockReq(), mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('skips when Authorization header present (bearer — CSRF not applicable)', () => {
    const req = mockReq({ headers: { authorization: 'Bearer x', cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b` } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('skips non-mutating methods', () => {
    const req = mockReq({ method: 'GET', headers: { cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b` } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('403 when session cookie present but x-csrf-token missing', () => {
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b` } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(false);
    expect(status).toBe(403);
  });

  it('passes when x-csrf-token matches csrf cookie', () => {
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b`, 'x-csrf-token': 'b' } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });
});

describe('requireCookieAuth', () => {
  it('accepts valid session cookie and attaches user', async () => {
    const token = await signToken({ sub: 'u1', role: 'buyer' });
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    const result = await new Promise<{ next: boolean; status: number }>((resolve) => {
      const res = {
        status: (code: number) => ({ json: () => resolve({ next: false, status: code }) }),
      } as unknown as Response;
      void requireCookieAuth(req, res, (() => resolve({ next: true, status: 0 })) as NextFunction);
    });
    expect(result.next).toBe(true);
    expect((req as unknown as { user: { sub: string } }).user.sub).toBe('u1');
  });

  it('401 without bearer or valid cookie', async () => {
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=garbage` } });
    const result = await new Promise<{ next: boolean; status: number }>((resolve) => {
      const res = {
        status: (code: number) => ({ json: () => resolve({ next: false, status: code }) }),
      } as unknown as Response;
      void requireCookieAuth(req, res, (() => resolve({ next: true, status: 0 })) as NextFunction);
    });
    expect(result.next).toBe(false);
    expect(result.status).toBe(401);
  });
});

describe('attachCookieAuth', () => {
  it('attaches cookie user but never rejects anonymous requests', async () => {
    const token = await signToken({ sub: 'u2', role: 'buyer' });
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    const nexted = await new Promise<boolean>((resolve) => {
      void attachCookieAuth(req, mockRes().res, (() => resolve(true)) as NextFunction);
    });
    expect(nexted).toBe(true);
    expect((req as unknown as { user: { sub: string } }).user.sub).toBe('u2');

    const anon = mockReq();
    const anonNexted = await new Promise<boolean>((resolve) => {
      void attachCookieAuth(anon, mockRes().res, (() => resolve(true)) as NextFunction);
    });
    expect(anonNexted).toBe(true);
  });
});