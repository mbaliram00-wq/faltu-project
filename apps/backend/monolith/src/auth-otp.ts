import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const OTP_TTL_SEC = 300;
const SEND_MAX = 5;
const VERIFY_MAX = 5;
const SEND_TTL_SEC = 3600;
const VERIFY_TTL_SEC = 900;
const REFRESH_TTL_SEC = 7 * 24 * 3600;

/**
 * Server-driven OTP policy (Swiggy parity): the client renders the countdown
 * and never decides length/expiry itself.
 */
export const OTP_POLICY = {
  otpLength: 6,
  expiresIn: OTP_TTL_SEC,
  resendAfter: 60,
} as const;

export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?\d{10,15}$/.test(trimmed)) return null;
  return trimmed;
}

/** Redis key namespaces (rate-limit counters, one per phone). */
export const otpSendKey = (phone: string): string => `faltu:auth:otp:send:${phone}`;
export const otpVerifyKey = (phone: string): string => `faltu:auth:otp:verify:${phone}`;

export function hashOtp(phone: string, code: string): string {
  return createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

export async function issueOtp(kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> }, phone: string): Promise<string> {
  const code = String(randomInt(0, 10 ** OTP_POLICY.otpLength)).padStart(OTP_POLICY.otpLength, '0');
  await kv.set(`faltu:auth:otp:${phone}`, hashOtp(phone, code), OTP_TTL_SEC);
  return code;
}

export async function checkOtp(kv: { get: (k: string) => Promise<string | null>; del: (k: string) => Promise<unknown> }, phone: string, code: string): Promise<boolean> {
  const stored = await kv.get(`faltu:auth:otp:${phone}`);
  if (!stored) return false;
  const a = Buffer.from(stored, 'utf8');
  const b = Buffer.from(hashOtp(phone, code), 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  await kv.del(`faltu:auth:otp:${phone}`);
  return true;
}

export async function bumpPhoneLimit(kv: { incr: (k: string) => Promise<number>; expire: (k: string, ttlSec: number) => Promise<unknown> }, key: string, max: number, ttlSec: number): Promise<boolean> {
  const n = await kv.incr(key);
  await kv.expire(key, ttlSec);
  return n <= max;
}

export async function issueRefreshToken(
  kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> },
  userId: string,
  jti?: string,
): Promise<string> {
  const token = randomBytes(32).toString('hex');
  // The session id rides along so a refresh re-mints into the same session
  // (logout revokes it).
  await kv.set(`faltu:auth:refresh:${token}`, jti ? `${userId}:${jti}` : userId, REFRESH_TTL_SEC);
  return token;
}

export async function verifyRefreshToken(
  kv: { get: (k: string) => Promise<string | null>; del: (k: string) => Promise<unknown> },
  token: string,
): Promise<{ userId: string; jti?: string } | null> {
  const raw = await kv.get(`faltu:auth:refresh:${token}`);
  if (!raw) return null;
  await kv.del(`faltu:auth:refresh:${token}`);
  const sep = raw.indexOf(':');
  if (sep === -1) return { userId: raw };
  return { userId: raw.slice(0, sep), jti: raw.slice(sep + 1) };
}

export const OTP_LIMITS = { SEND_MAX, VERIFY_MAX, SEND_TTL_SEC, VERIFY_TTL_SEC, REFRESH_TTL_SEC };
