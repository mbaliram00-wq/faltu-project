import { describe, it, expect, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE, SESSION_COOKIE, attachCookieAuth, clearAuthCookies, csrfGuard, requireCookieAuth, setAuthCookies } from './cookies.js';
import { createSession, expressAuth } from '@faltu/utils/auth';
import type { SessionKv } from '@faltu/utils/auth';

process.env['OTP_HMAC_SECRET'] = 'cookie-test-secret-not-for-production';

const store = new Map<string, string>();
const kv: SessionKv = {
  get: async (k) => store.get(k) ?? null,
  set: async (k, v) => { store.set(k, v); },
  del: async (k) => { store.delete(k); },
};
async function mintToken(sub: string, role: string): Promise<string> {
  const { token } = await createSession(kv, { sub, role });
  return token;
}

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
    setAuthCookies(res, 'opaque.token.here');
    const out = setCookies();
    expect(out).toContain(`${SESSION_COOKIE}=opaque.token.here`);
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

describe('production session-cookie hardening', () => {
  it('uses a Secure __Host- cookie and expires the legacy name', async () => {
    const previousNodeEnv = process.env['NODE_ENV'];
    vi.resetModules();
    process.env['NODE_ENV'] = 'production';
    try {
      const productionCookies = await import('./cookies.js');
      const { res, setCookies } = mockRes();
      productionCookies.setAuthCookies(res, 'opaque.production');
      const out = setCookies();
      const sessionLine = out.split(String.fromCharCode(10)).find((line) => line.startsWith('__Host-faltu_session=opaque.production'));
      expect(sessionLine).toBeDefined();
      expect(sessionLine).toContain('Secure');
      expect(sessionLine).toContain('Path=/');
      expect(sessionLine).not.toContain('Domain=');
      expect(out).toContain('faltu_session=; Max-Age=0; Path=/; SameSite=Strict; Secure');

      const cleared = mockRes();
      productionCookies.clearAuthCookies(cleared.res);
      const clearLines = cleared.setCookies();
      expect(clearLines).toContain('__Host-faltu_session=; Max-Age=0; Path=/; SameSite=Strict; Secure');
      expect(clearLines).toContain('faltu_session=; Max-Age=0; Path=/; SameSite=Strict; Secure');
    } finally {
      process.env['NODE_ENV'] = previousNodeEnv;
      vi.resetModules();
    }
  });
});

describe('csrfGuard', () => {
  it('skips mutating requests without a session cookie', () => {
    const { next, status } = call(csrfGuard, mockReq(), mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('skips CSRF only after expressAuth resolves a valid bearer session', async () => {
    const token = await mintToken('bearer-user', 'buyer');
    const req = mockReq({
      headers: {
        authorization: `Bearer ${token}`,
        cookie: `${SESSION_COOKIE}=cookie-token; ${CSRF_COOKIE}=cookie-csrf`,
      },
    });
    await new Promise<void>((resolve) => {
      void expressAuth(kv)(req, mockRes().res, (() => resolve()) as NextFunction);
    });
    expect((req as unknown as { authSource?: string }).authSource).toBe('bearer');
    const { next: passed, status } = call(csrfGuard, req, mockRes().res);
    expect(passed).toBe(true);
    expect(status).toBe(0);
  });

  it('does not skip CSRF for a cookie session with an unrelated Authorization scheme', async () => {
    const token = await mintToken('cookie-basic-user', 'buyer');
    const req = mockReq({
      headers: {
        authorization: 'Basic dXNlcjpwYXNz',
        cookie: `${SESSION_COOKIE}=${token}; ${CSRF_COOKIE}=csrf-value`,
      },
    });
    await new Promise<void>((resolve) => {
      void attachCookieAuth(kv)(req, mockRes().res, (() => resolve()) as NextFunction);
    });
    expect((req as unknown as { authSource?: string }).authSource).toBe('cookie');
    const { next: passed, status } = call(csrfGuard, req, mockRes().res);
    expect(passed).toBe(false);
    expect(status).toBe(403);
  });

  it('does not skip CSRF for an empty Bearer header plus a valid session cookie', async () => {
    const token = await mintToken('cookie-empty-bearer-user', 'buyer');
    const req = mockReq({
      headers: {
        authorization: 'Bearer ',
        cookie: `${SESSION_COOKIE}=${token}; ${CSRF_COOKIE}=csrf-value`,
      },
    });
    await new Promise<void>((resolve) => {
      void expressAuth(kv)(req, mockRes().res, (() => resolve()) as NextFunction);
    });
    await new Promise<void>((resolve) => {
      void attachCookieAuth(kv)(req, mockRes().res, (() => resolve()) as NextFunction);
    });
    expect((req as unknown as { authSource?: string }).authSource).toBe('cookie');
    const { next: passed, status } = call(csrfGuard, req, mockRes().res);
    expect(passed).toBe(false);
    expect(status).toBe(403);
  });

  it('skips non-mutating methods', () => {
    const req = mockReq({ method: 'GET', headers: { cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b` } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('skips CSRF when cookie present but does not resolve to a valid session', () => {
    // Cookie `a` is invalid and no auth middleware ran, so authSource is
    // undefined — not 'cookie'. CSRF only protects live cookie sessions; a
    // stale cookie that doesn't resolve must not false-positive 403. The
    // route's own auth middleware still 401s if auth is required.
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=a; ${CSRF_COOKIE}=b` } });
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });

  it('passes when a live cookie session has a matching x-csrf-token', async () => {
    const token = await mintToken('cookie-csrf-ok', 'buyer');
    const req = mockReq({
      headers: {
        cookie: `${SESSION_COOKIE}=${token}; ${CSRF_COOKIE}=b`,
        'x-csrf-token': 'b',
      },
    });
    await new Promise<void>((resolve) => {
      void attachCookieAuth(kv)(req, mockRes().res, (() => resolve()) as NextFunction);
    });
    expect((req as unknown as { authSource?: string }).authSource).toBe('cookie');
    const { next, status } = call(csrfGuard, req, mockRes().res);
    expect(next).toBe(true);
    expect(status).toBe(0);
  });
});

describe('requireCookieAuth', () => {
  it('accepts valid session cookie and attaches user', async () => {
    const token = await mintToken('u1', 'buyer');
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    const result = await new Promise<{ next: boolean; status: number }>((resolve) => {
      const res = {
        status: (code: number) => ({ json: () => resolve({ next: false, status: code }) }),
      } as unknown as Response;
      void requireCookieAuth(kv)(req, res, (() => resolve({ next: true, status: 0 })) as NextFunction);
    });
    expect(result.next).toBe(true);
    expect((req as unknown as { user: { sub: string } }).user.sub).toBe('u1');
    expect((req as unknown as { authSource?: string }).authSource).toBe('cookie');
  });

  it('401 without bearer or valid cookie', async () => {
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=garbage` } });
    const result = await new Promise<{ next: boolean; status: number }>((resolve) => {
      const res = {
        status: (code: number) => ({ json: () => resolve({ next: false, status: code }) }),
      } as unknown as Response;
      void requireCookieAuth(kv)(req, res, (() => resolve({ next: true, status: 0 })) as NextFunction);
    });
    expect(result.next).toBe(false);
    expect(result.status).toBe(401);
  });
});

describe('attachCookieAuth', () => {
  it('attaches cookie user but never rejects anonymous requests', async () => {
    const token = await mintToken('u2', 'buyer');
    const req = mockReq({ headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    const nexted = await new Promise<boolean>((resolve) => {
      void attachCookieAuth(kv)(req, mockRes().res, (() => resolve(true)) as NextFunction);
    });
    expect(nexted).toBe(true);
    expect((req as unknown as { user: { sub: string } }).user.sub).toBe('u2');
    expect((req as unknown as { authSource?: string }).authSource).toBe('cookie');

    const anon = mockReq();
    const anonNexted = await new Promise<boolean>((resolve) => {
      void attachCookieAuth(kv)(anon, mockRes().res, (() => resolve(true)) as NextFunction);
    });
    expect(anonNexted).toBe(true);
  });
});