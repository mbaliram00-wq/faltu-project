/**
 * auth-otp atomicity — REAL Redis proofs (not the memKv contract shim).
 *
 * The unit suite (auth-otp.test.ts) mirrors OTP_CONSUME_SCRIPT in JS to cover
 * result-code handling; only Redis guarantees the GET/DEL interleaving is
 * impossible. These tests run the actual Lua script under concurrent load:
 *
 *   - two simultaneous verifications of one valid OTP → exactly one success
 *   - a consumed OTP cannot be reused (no fresh-mint race either)
 *   - wrong codes never delete the challenge (attempts survive)
 *   - attempt-counter INCR stays capped under concurrency
 *
 * Miss/expired-path tests are in the unit suite (challenge absence is
 * backend-independent). Runs via `pnpm test:integration` — the config points
 * workers at isolated Redis DB 1.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import {
  bumpPhoneLimit,
  checkOtp,
  hashOtp,
  issueOtp,
  normalizePhone,
  otpChallengeKey,
  otpVerifyKey,
} from './auth-otp.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

let redis: Redis;

beforeAll(async () => {
  redis = new Redis(rootEnv('REDIS_URL') ?? 'redis://localhost:6379/1', { maxRetriesPerRequest: null });
});

afterAll(() => {
  void redis?.quit();
});

const kv = {
  eval: (script: string, numKeys: number, ...args: (string | number)[]) =>
    redis.eval(script, numKeys, ...args) as Promise<unknown>,
  incr: (k: string) => redis.incr(k),
  expire: (k: string, ttlSec: number) => redis.expire(k, ttlSec),
};

/** Fresh phone per test so rate-limit counters never collide. */
const freshPhone = (): string => `9${String(Date.now()).slice(-9)}`;

describe('atomic OTP consumption (real Redis, Lua)', () => {
  it('two simultaneous verifies of one valid OTP succeed exactly once', async () => {
    const phone = normalizePhone(freshPhone()) as string;
    const code = await issueOtp({ set: (k, v, ttl) => redis.set(k, v, 'EX', ttl) }, phone);

    // Round 1: both fire concurrently against the same challenge key.
    const [a, b] = await Promise.all([checkOtp(kv, phone, code), checkOtp(kv, phone, code)]);
    expect([a, b].filter(Boolean).length).toBe(1);

    // Round 2: the loser (or a retry) cannot resurrect the consumed OTP.
    expect(await checkOtp(kv, phone, code)).toBe(false);
    expect(await redis.get(otpChallengeKey(phone))).toBeNull();
  });

  it('five simultaneous verifies — one win, four fails, key gone', async () => {
    const phone = normalizePhone(freshPhone()) as string;
    const code = await issueOtp({ set: (k, v, ttl) => redis.set(k, v, 'EX', ttl) }, phone);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => checkOtp(kv, phone, code)),
    );
    expect(results.filter(Boolean).length).toBe(1);
    expect(await redis.get(otpChallengeKey(phone))).toBeNull();
  });

  it('wrong codes keep the challenge alive; the right code still verifies', async () => {
    const phone = normalizePhone(freshPhone()) as string;
    const code = await issueOtp({ set: (k, v, ttl) => redis.set(k, v, 'EX', ttl) }, phone);
    const wrong = await Promise.all([
      checkOtp(kv, phone, '000000'),
      checkOtp(kv, phone, '111111'),
      checkOtp(kv, phone, '222222'),
    ]);
    expect(wrong.filter(Boolean).length).toBe(0);
    expect(await redis.get(otpChallengeKey(phone))).toBe(hashOtp(phone, code));
    expect(await checkOtp(kv, phone, code)).toBe(true);
  });

  it('verify attempt limit holds under concurrent failures (atomic INCR)', async () => {
    const key = otpVerifyKey(normalizePhone(freshPhone()) as string);
    const verdicts = await Promise.all(
      Array.from({ length: 8 }, () => bumpPhoneLimit(kv, key, 3, 900)),
    );
    expect(verdicts.filter(Boolean).length).toBe(3);
  });

  it('equivalent Indian formats share one challenge key end-to-end', async () => {
    const code = await issueOtp(
      { set: (k, v, ttl) => redis.set(k, v, 'EX', ttl) },
      normalizePhone('9876543210') as string,
    );
    // Same OTP verifies whether the caller (hypothetically) passed either format.
    expect(await checkOtp(kv, normalizePhone('+919876543210') as string, code)).toBe(true);
  });
});
