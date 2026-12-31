/**
 * ADR-024 BFF token management — HttpOnly cookie auth alongside opaque bearer
 * sessions. No cookie-parser dependency: cookies are parsed locally and tokens
 * are generated from URL-safe random bytes.
 */
import type { Request, Response, NextFunction } from 'express';
import { resolveSession, type AuthPayload, type SessionKv } from '@faltu/utils/auth';

const secure = process.env['NODE_ENV'] === 'production';
const LEGACY_SESSION_COOKIE = 'faltu_session';
export const SESSION_COOKIE = secure ? '__Host-faltu_session' : LEGACY_SESSION_COOKIE;
export const CSRF_COOKIE = 'faltu_csrf';
/** HttpOnly refresh credential. Browsers never read it; native clients still get the JSON field. */
export const REFRESH_COOKIE = 'faltu_refresh';
const COOKIE_MAX_AGE_SEC = 24 * 3600;
const REFRESH_MAX_AGE_SEC = 7 * 24 * 3600;

function sessionCookieHeader(token: string): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    'HttpOnly',
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
    'Path=/',
    'SameSite=Strict',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

/** Issue session (HttpOnly) + CSRF double-submit cookies alongside a login. */
export function setAuthCookies(res: Response, token: string, refreshToken?: string): void {
  // Remove the pre-hardening cookie on production hosts. The prefixed cookie
  // is host-only by browser enforcement and cannot be set by a sibling domain.
  if (secure) {
    res.append('Set-Cookie', `${LEGACY_SESSION_COOKIE}=; Max-Age=0; Path=/; SameSite=Strict; Secure`);
  }
  res.append('Set-Cookie', sessionCookieHeader(token));
  res.append(
    'Set-Cookie',
    [
      `${CSRF_COOKIE}=${crypto.randomUUID()}`,
      `Max-Age=${COOKIE_MAX_AGE_SEC}`,
      'Path=/',
      'SameSite=Strict',
      ...(secure ? ['Secure'] : []),
    ].join('; '),
  );
  if (refreshToken) {
    res.append(
      'Set-Cookie',
      [
        `${REFRESH_COOKIE}=${refreshToken}`,
        'HttpOnly',
        `Max-Age=${REFRESH_MAX_AGE_SEC}`,
        'Path=/auth',
        'SameSite=Strict',
        ...(secure ? ['Secure'] : []),
      ].join('; '),
    );
  }
}

/** Expire both cookies (logout / session teardown). */
export function clearAuthCookies(res: Response): void {
  const sessionNames = [...new Set([SESSION_COOKIE, LEGACY_SESSION_COOKIE])];
  for (const name of sessionNames) {
    res.append('Set-Cookie', `${name}=; Max-Age=0; Path=/; SameSite=Strict${secure ? '; Secure' : ''}`);
  }
  res.append('Set-Cookie', `${CSRF_COOKIE}=; Max-Age=0; Path=/; SameSite=Strict${secure ? '; Secure' : ''}`);
  res.append('Set-Cookie', `${REFRESH_COOKIE}=; HttpOnly; Max-Age=0; Path=/auth; SameSite=Strict${secure ? '; Secure' : ''}`);
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers['cookie'];
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}

/** Read one cookie off the request (no cookie-parser dep). */
export function readCookie(req: Request, name: string): string | undefined {
  return parseCookies(req)[name];
}

/** Bearer first (expressAuth ran already), then HttpOnly session cookie. */
async function resolveUser(kv: SessionKv, req: Request): Promise<AuthPayload | undefined> {
  const existing = (req as unknown as Record<string, unknown>).user as AuthPayload | undefined;
  if (existing) return existing;
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return undefined;
  const user = await resolveSession(kv, token);
  if (user) {
    const requestContext = req as unknown as Record<string, unknown>;
    requestContext['user'] = user;
    requestContext['authSource'] = 'cookie';
  }
  return user ?? undefined;
}

/** Global: cookie-authed requests behave like bearer-authed (never rejects). */
export function attachCookieAuth(kv: SessionKv) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    await resolveUser(kv, req);
    next();
  };
}

/** Per-route: cookie or bearer required (401 when neither). */
export function requireCookieAuth(kv: SessionKv) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!(await resolveUser(kv, req))) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      return;
    }
    next();
  };
}

/**
 * Double-submit CSRF: mutating requests authenticated by cookie must echo
 * the non-HttpOnly CSRF cookie in `x-csrf-token`. Only a bearer credential
 * that expressAuth successfully resolved is exempt; header presence alone is
 * never treated as proof of bearer authentication.
 */
// Auth entry and teardown endpoints must not be blocked by a stale cookie
// session: a leftover HttpOnly session cookie can resolve while the bearer
// token is already invalid, which would otherwise turn every re-login into a
// 403 CSRF_INVALID. These routes establish or clear the session themselves.
const CSRF_EXEMPT_PATHS = new Set(['/auth/dev-login', '/auth/otp/verify', '/auth/logout']);

export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  const authSource = (req as unknown as Record<string, unknown>)['authSource'];
  if (CSRF_EXEMPT_PATHS.has(req.path)) {
    next();
    return;
  }
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }
  // CSRF only protects live cookie-authenticated sessions. A stale cookie
  // that doesn't resolve to a session (authSource undefined) must not cause
  // a false-positive 403 — the route's own auth middleware still 401s if
  // authentication is required.
  if (authSource !== 'cookie') {
    next();
    return;
  }
  const cookies = parseCookies(req);
  if (req.headers['x-csrf-token'] !== cookies[CSRF_COOKIE]) {
    res.status(403).json({ error: { code: 'CSRF_INVALID', message: 'Missing or invalid CSRF token' } });
    return;
  }
  next();
}
