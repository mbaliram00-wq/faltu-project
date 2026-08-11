/**
 * Trusted OTP (Adaptive Risk step-up, roadmap 146): short-lived single-use
 * numeric codes for medium-risk login step-up. Codes are stored hashed
 * (HMAC-SHA256, constant-time verify), single-use, 5-attempt limit.
 * Delivery (SMS/WhatsApp gateway) is a caller seam.
 */

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export interface OtpKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { ttlSec?: number }): Promise<void>;
  del(key: string): Promise<void>;
}

export interface OtpRecord {
  codeHash: string;
  attempts: number;
  expiresAt: number;
}

export const OTP_DIGITS = 6;
export const OTP_TTL_SEC = 600;
export const OTP_MAX_ATTEMPTS = 5;

export class OtpError extends Error {
  readonly code: 'EXPIRED' | 'INVALID' | 'TOO_MANY_ATTEMPTS';
  constructor(code: 'EXPIRED' | 'INVALID' | 'TOO_MANY_ATTEMPTS', message: string) {
    super(message);
    this.name = 'OtpError';
    this.code = code;
  }
}

const keyFor = (userId: string, purpose: string) => `werone:otp:${purpose}:${userId}`;

const hash = (code: string) => createHmac('sha256', 'werone-otp').update(code).digest('hex');

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export async function issueOtp(
  kv: OtpKv,
  input: { userId: string; purpose: string; ttlSec?: number },
  deliver: (code: string) => Promise<void> = async (code: string) => {
    void code;
  },
): Promise<{ expiresAt: number; attempts: number }> {
  const code = String(randomInt(0, 10 ** OTP_DIGITS)).padStart(OTP_DIGITS, '0');
  const ttlSec = input.ttlSec ?? OTP_TTL_SEC;
  const record: OtpRecord = {
    codeHash: hash(code),
    attempts: 0,
    expiresAt: Date.now() + ttlSec * 1000,
  };
  await kv.set(keyFor(input.userId, input.purpose), JSON.stringify(record), { ttlSec });
  await deliver(code);
  return { expiresAt: record.expiresAt, attempts: 0 };
}

export async function verifyOtp(
  kv: OtpKv,
  input: { userId: string; purpose: string; code: string },
  now = Date.now(),
): Promise<void> {
  const key = keyFor(input.userId, input.purpose);
  const raw = await kv.get(key);
  if (!raw) throw new OtpError('EXPIRED', 'No active OTP for this login');
  let record: OtpRecord;
  try {
    record = JSON.parse(raw) as OtpRecord;
  } catch {
    await kv.del(key);
    throw new OtpError('EXPIRED', 'Corrupt OTP record');
  }
  if (record.expiresAt < now) {
    await kv.del(key);
    throw new OtpError('EXPIRED', 'OTP expired');
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    await kv.del(key);
    throw new OtpError('TOO_MANY_ATTEMPTS', 'Too many failed attempts; request a new code');
  }
  if (!safeEqual(record.codeHash, hash(input.code))) {
    record.attempts += 1;
    const remainingSec = Math.max(1, Math.ceil((record.expiresAt - now) / 1000));
    await kv.set(key, JSON.stringify(record), { ttlSec: remainingSec });
    throw new OtpError('INVALID', 'Invalid code');
  }
  await kv.del(key);
}

/** In-memory OTP store for tests. */
export function memOtpKv(): OtpKv & { records: Map<string, { value: string; ttlSec: number }> } {
  const records = new Map<string, { value: string; ttlSec: number }>();
  return {
    records,
    async get(key) {
      return records.get(key)?.value ?? null;
    },
    async set(key, value, opts) {
      records.set(key, { value, ttlSec: opts?.ttlSec ?? OTP_TTL_SEC });
    },
    async del(key) {
      records.delete(key);
    },
  };
}
