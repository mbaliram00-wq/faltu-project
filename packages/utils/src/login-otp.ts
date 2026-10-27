/**
 * Shared phone-OTP client. Apps render their own screens; they must not
 * reimplement send/verify or invent a role. `role` / `acceptRoles` are
 * constraints the server checks against the database.
 */
import { toPhoneE164 } from './phone.js';

export interface OtpPolicy {
  otpLength: number;
  expiresIn: number;
  resendAfter: number;
  remainingAttempts: number;
}

export interface OtpSession {
  token: string;
  refreshToken?: string;
  userId: string;
  role: string;
  storeId: string | null;
}

export class LoginOtpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'LoginOtpError';
    this.status = status;
    this.code = code;
  }
}

const LEGACY_AUTH_KEYS = [
  'faltu_token',
  'faltu_refresh',
  'faltu_admin_token',
  'faltu_partner_token',
  'faltu_rider_token',
  'faltu_picker_token',
  'faltu_restaurant_token',
  'faltu_manager_token',
  'faltu_supplier_token',
  'faltu_support_token',
  'faltu_kitchen_token',
];

/** Drop bearer tokens left in localStorage by older builds. Cookies are the browser session. */
export function clearLegacyAuthStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    for (const key of LEGACY_AUTH_KEYS) localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

export function readCsrfHeader(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const raw = document.cookie.split('; ').find((c) => c.startsWith('faltu_csrf='));
  if (!raw) return {};
  const value = decodeURIComponent(raw.slice('faltu_csrf='.length));
  return value ? { 'x-csrf-token': value } : {};
}

/**
 * Rotate the HttpOnly refresh cookie into a fresh access cookie.
 * The returned token is for the WebSocket only — do not persist it.
 */
export async function restoreBrowserSession(baseUrl: string): Promise<string | null> {
  clearLegacyAuthStorage();
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...readCsrfHeader() },
      body: '{}',
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { token?: string } | null;
  return body?.token ?? null;
}

/** Same-origin path only. Rejects protocol-relative and absolute URLs. */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.includes('://')) {
    return '/';
  }
  return raw;
}

async function post<T>(baseUrl: string, path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new LoginOtpError(0, 'NETWORK', 'Network error. Check your connection and try again.');
  }
  const json = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  if (!res.ok) {
    throw new LoginOtpError(
      res.status,
      json.error?.code ?? 'HTTP_ERROR',
      json.error?.message ?? `Request failed (${res.status})`,
    );
  }
  return json as T;
}

export async function sendLoginOtp(
  baseUrl: string,
  phone: string,
  opts?: { role?: string; acceptRoles?: string[] },
): Promise<OtpPolicy> {
  const e164 = toPhoneE164(phone);
  if (!e164) throw new LoginOtpError(400, 'BAD_REQUEST', 'Enter a valid 10-digit mobile number');
  return post<OtpPolicy>(baseUrl, '/auth/otp/send', {
    phone: e164,
    ...(opts?.role ? { role: opts.role } : {}),
  });
}

export async function verifyLoginOtp(
  baseUrl: string,
  phone: string,
  code: string,
  opts?: { role?: string; acceptRoles?: string[] },
): Promise<OtpSession> {
  const e164 = toPhoneE164(phone);
  const digits = code.replace(/\D/g, '');
  if (!e164) throw new LoginOtpError(400, 'BAD_REQUEST', 'Enter a valid 10-digit mobile number');
  if (digits.length < 4) throw new LoginOtpError(400, 'BAD_REQUEST', 'Enter the code from the SMS');
  return post<OtpSession>(baseUrl, '/auth/otp/verify', {
    phone: e164,
    code: digits,
    ...(opts?.role ? { role: opts.role } : {}),
    ...(opts?.acceptRoles ? { acceptRoles: opts.acceptRoles } : {}),
  });
}
