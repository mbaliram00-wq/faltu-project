import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const OTP_TTL_SEC = 300;
const SEND_MAX = 5;
const VERIFY_MAX = 5;
const SEND_TTL_SEC = 3600;
const VERIFY_TTL_SEC = 900;
const REFRESH_TTL_SEC = 7 * 24 * 3600;

export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?\d{10,15}$/.test(trimmed)) return null;
  return trimmed;
}

export function hashOtp(phone: string, code: string): string {
  return createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

export async function issueOtp(kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> }, phone: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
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

export async function issueRefreshToken(kv: { set: (k: string, v: string, ttlSec: number) => Promise<unknown> }, userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await kv.set(`faltu:auth:refresh:${token}`, userId, REFRESH_TTL_SEC);
  return token;
}

export async function verifyRefreshToken(kv: { get: (k: string) => Promise<string | null>; del: (k: string) => Promise<unknown> }, token: string): Promise<string | null> {
  const userId = await kv.get(`faltu:auth:refresh:${token}`);
  if (!userId) return null;
  await kv.del(`faltu:auth:refresh:${token}`);
  return userId;
}

export const OTP_LIMITS = { SEND_MAX, VERIFY_MAX, SEND_TTL_SEC, VERIFY_TTL_SEC, REFRESH_TTL_SEC };
