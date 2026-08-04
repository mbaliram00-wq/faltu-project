/**
 * BFF Pattern lite (Roadmap Phase 3.5, ADR-024): web apps authenticate via
 * HttpOnly session cookies instead of JS-visible tokens. Double-submit CSRF
 * (readable csrf cookie echoed back in X-CSRF-Token header on mutating
 * verbs). Hand-rolled cookie parsing — no dependency.
 */

import type { Request, Response, NextFunction } from 'express';
import type { AuthPayload } from './auth.js';

export interface CookieOptions {
  name?: string;
  /** set true behind TLS */
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  /** seconds; undefined = session cookie */
  maxAgeSec?: number;
  path?: string;
}

export const SESSION_COOKIE = 'werone_session';
export const CSRF_COOKIE = 'werone_csrf';

/** RFC 6265 basic parse: `a=1; b=2` → {a:'1', b:'2'}. */
export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function serializeCookie(name: string, value: string, opts: CookieOptions = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path ?? '/'}`);
  if (opts.maxAgeSec !== undefined) parts.push(`Max-Age=${opts.maxAgeSec}`);
  parts.push(`SameSite=${opts.sameSite ?? 'Strict'}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

/** HttpOnly session cookie carrying the JWT. */
export function setSessionCookie(
  res: Response,
  token: string,
  opts: CookieOptions = {},
): void {
  const name = opts.name ?? SESSION_COOKIE;
  res.append('Set-Cookie', serializeCookie(name, token, opts));
}

export function clearSessionCookie(res: Response, opts: CookieOptions = {}): void {
  const name = opts.name ?? SESSION_COOKIE;
  res.append('Set-Cookie', serializeCookie(name, '', { ...opts, maxAgeSec: 0 }));
}

/** Read the session token from the request cookie. */
export function readSessionToken(req: Request, opts: CookieOptions = {}): string | null {
  const cookies = parseCookies(req.headers['cookie']);
  return cookies[opts.name ?? SESSION_COOKIE] ?? null;
}

/** Issue a readable CSRF cookie (double-submit partner). */
export function issueCsrf(res: Response, opts: CookieOptions = {}): string {
  const token = crypto.randomUUID();
  res.append('Set-Cookie', serializeCookie(opts.name ?? CSRF_COOKIE, token, opts));
  return token;
}

export function readCsrf(req: Request, opts: CookieOptions = {}): string | null {
  const cookies = parseCookies(req.headers['cookie']);
  return cookies[opts.name ?? CSRF_COOKIE] ?? null;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Double-submit CSRF: mutating requests must echo the csrf cookie value in
 * the X-CSRF-Token header. Cookie + header must both be present and match.
 */
export function csrfProtect(opts: CookieOptions = {}): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const cookieToken = readCsrf(req, opts);
    const headerToken = req.headers['x-csrf-token'];
    if (!cookieToken || headerToken !== cookieToken) {
      res.status(403).json({ error: { code: 'CSRF_FAILED', message: 'CSRF token mismatch' } });
      return;
    }
    next();
  };
}

export interface BffAuthOpts {
  /** verify the session cookie JWT → AuthPayload (jose jwtVerify seam) */
  verifyToken: (token: string) => Promise<AuthPayload | null>;
  cookie?: CookieOptions;
  /** challenge mutating requests without a session */
  requireAuth?: boolean;
}

/**
 * Cookie auth middleware: session cookie JWT → req.user. Anonymous fallback
 * when no cookie (public routes), unless requireAuth.
 */
export function bffAuth(opts: BffAuthOpts): (req: Request, _res: Response, next: NextFunction) => void {
  return (req: Request, _res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const token = readSessionToken(req, opts.cookie);
        if (token) {
          const user = await opts.verifyToken(token);
          if (user) {
            (req as unknown as Record<string, unknown>).user = user;
            next();
            return;
          }
        }
        if (opts.requireAuth) {
          _res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
          return;
        }
        next();
      } catch {
        next();
      }
    })();
  };
}
