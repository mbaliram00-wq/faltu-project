/**
 * Partner sign-in for the console — Swiggy partner-app shape:
 * registered phone -> OTP -> session. The server decides the mode: a phone
 * with no restaurant yet answers 404 `PARTNER_NOT_REGISTERED` and the console
 * offers the registration form instead of a dead end.
 */
import { ApiError } from '@faltu/api-client';
import { toPhoneE164 } from '@faltu/utils/phone';

export interface OtpPolicy {
  otpLength: number;
  expiresIn: number;
  resendAfter: number;
  remainingAttempts: number;
}

export interface PartnerOutlet {
  id: string;
  name?: string | null;
  isOpen?: boolean;
  intakeMode?: string;
}

export interface PartnerSession {
  token: string;
  refreshToken: string;
  userId: string;
  role: string;
  storeId: string | null;
  outlets?: PartnerOutlet[];
}

export interface PartnerRegistration {
  name: string;
  phone: string;
  restaurantName: string;
  location?: string;
  cuisine?: string;
}

async function post<T>(
  baseUrl: string,
  path: string,
  body: unknown,
  token?: string | null,
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = (json['error'] ?? {}) as { code?: string; message?: string };
    throw new ApiError(res.status, err.code ?? 'HTTP_ERROR', err.message ?? `HTTP ${res.status}`);
  }
  return json as T;
}

/** Ask for a login OTP. Throws ApiError(404, PARTNER_NOT_REGISTERED) for unknown phones. */
export async function requestPartnerOtp(baseUrl: string, phone: string): Promise<OtpPolicy> {
  const e164 = toPhoneE164(phone);
  if (!e164) throw new ApiError(400, 'BAD_REQUEST', 'Enter a valid 10-digit phone number');
  return post<OtpPolicy>(baseUrl, '/auth/otp/send', { phone: e164, role: 'partner' });
}

/** Register a restaurant and send the OTP that activates it. */
export async function registerPartner(baseUrl: string, form: PartnerRegistration): Promise<OtpPolicy> {
  const e164 = toPhoneE164(form.phone);
  if (!e164) throw new ApiError(400, 'BAD_REQUEST', 'Enter a valid 10-digit phone number');
  return post<OtpPolicy>(baseUrl, '/auth/partner/register', { ...form, phone: e164 });
}

/** Verify the OTP and get the partner session (token + refresh token + outlets). */
export async function verifyPartnerOtp(
  baseUrl: string,
  phone: string,
  code: string,
): Promise<PartnerSession> {
  const e164 = toPhoneE164(phone);
  if (!e164) throw new ApiError(400, 'BAD_REQUEST', 'Enter a valid 10-digit phone number');
  return post<PartnerSession>(baseUrl, '/auth/otp/verify', { phone: e164, code: code.trim(), role: 'partner' });
}

/** Trade the refresh token for a fresh access token (same session). */
export async function refreshPartnerSession(
  baseUrl: string,
  refreshToken: string,
): Promise<{ token: string; refreshToken: string }> {
  return post<{ token: string; refreshToken: string }>(baseUrl, '/auth/refresh', { token: refreshToken });
}

/** End the session server-side (revokes the session id) and drop the cookies. */
export async function endPartnerSession(
  baseUrl: string,
  token: string | null,
  refreshToken: string | null,
): Promise<void> {
  await post<{ ok: boolean }>(
    baseUrl,
    '/auth/logout',
    { ...(refreshToken ? { token: refreshToken } : {}) },
    token,
  ).catch(() => undefined);
}
