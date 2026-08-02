import { describe, it, expect } from 'vitest';
import type { Request, Response } from 'express';
import {
  parseCookies,
  serializeCookie,
  setSessionCookie,
  readSessionToken,
  clearSessionCookie,
  issueCsrf,
  csrfProtect,
  bffAuth,
} from './bff.js';

function fakeReq(over: Partial<Request> = {}): Request {
  return { headers: {}, method: 'GET', ...over } as Request;
}

function fakeRes(): Response & { cookies: string[] } {
  const res = { cookies: [] } as unknown as Response & { cookies: string[] };
  res.append = (field: string, value: string) => {
    if (field === 'Set-Cookie') res.cookies.push(value);
    return res;
  };
  res.status = () => res;
  res.json = () => res;
  return res;
}

describe('cookies', () => {
  it('parses RFC 6265 header', () => {
    expect(parseCookies('a=1; b=hello%20world; c=%40x')).toEqual({
      a: '1',
      b: 'hello world',
      c: '@x',
    });
    expect(parseCookies(undefined)).toEqual({});
  });

  it('serialize includes Path/Max-Age/SameSite', () => {
    const c = serializeCookie('s', 'tok', { sameSite: 'Strict', maxAgeSec: 3600 });
    expect(c).toContain('Path=/');
    expect(c).toContain('Max-Age=3600');
    expect(c).toContain('SameSite=Strict');
    expect(c).not.toContain('Secure');
    const sec = serializeCookie('s', 'tok', { secure: true });
    expect(sec).toContain('Secure');
  });

  it('session cookie roundtrip', () => {
    const res = fakeRes();
    setSessionCookie(res, 'jwt-token', { maxAgeSec: 86_400 });
    expect(res.cookies[0]).toContain('werone_session=jwt-token');
    expect(res.cookies[0]).toContain('Max-Age=86400');
    const req = fakeReq({ headers: { cookie: res.cookies[0] } });
    expect(readSessionToken(req)).toBe('jwt-token');
  });

  it('clear zeroes max-age', () => {
    const res = fakeRes();
    clearSessionCookie(res);
    expect(res.cookies[0]).toContain('Max-Age=0');
  });
});

describe('csrf', () => {
  it('issues + echoes token (double submit)', () => {
    const res = fakeRes();
    const token = issueCsrf(res);
    const cookie = res.cookies[0]!;
    expect(cookie).toContain(`werone_csrf=${token}`);
    const req = fakeReq({
      method: 'POST',
      headers: { cookie, 'x-csrf-token': token },
    });
    const next = () => {};
    let passed = false;
    csrfProtect()(req, res, () => {
      passed = true;
      next();
    });
    expect(passed).toBe(true);
  });

  it('rejects mismatch on mutating method', () => {
    const res = fakeRes();
    const token = issueCsrf(res);
    const req = fakeReq({
      method: 'DELETE',
      headers: { cookie: res.cookies[0]!, 'x-csrf-token': 'wrong' },
    });
    let status = 0;
    res.status = (code: number) => {
      status = code;
      return res;
    };
    csrfProtect()(req, res, () => {
      throw new Error('should not pass');
    });
    expect(status).toBe(403);
  });

  it('skips safe methods', () => {
    const req = fakeReq({ method: 'GET', headers: {} });
    let passed = false;
    csrfProtect()(req, fakeRes(), () => {
      passed = true;
    });
    expect(passed).toBe(true);
  });
});

describe('bffAuth', () => {
  it('attaches user from valid cookie', async () => {
    const res = fakeRes();
    setSessionCookie(res, 'tok');
    const req = fakeReq({ headers: { cookie: res.cookies[0]! } }) as Request & { user?: unknown };
    const mw = bffAuth({
      verifyToken: async (t) => (t === 'tok' ? { sub: 'u1', role: 'buyer' } : null),
    });
    await new Promise<void>((resolve) => {
      mw(req, res, () => resolve());
    });
    expect(req.user).toMatchObject({ sub: 'u1', role: 'buyer' });
  });

  it('anonymous fallback without cookie', async () => {
    const req = fakeReq();
    const mw = bffAuth({ verifyToken: async () => null });
    let passed = false;
    await new Promise<void>((resolve) => {
      mw(req, fakeRes(), () => {
        passed = true;
        resolve();
      });
    });
    expect(passed).toBe(true);
  });

  it('requireAuth rejects missing cookie', async () => {
    const res = fakeRes();
    let status = 0;
    res.status = (code: number) => {
      status = code;
      return res;
    };
    const mw = bffAuth({ verifyToken: async () => null, requireAuth: true });
    // middleware rejects without calling next — response ends itself
    await new Promise<void>((resolve) => {
      mw(fakeReq(), res, () => resolve());
      setTimeout(resolve, 10);
    });
    expect(status).toBe(401);
  });
});
