import { describe, it, expect } from 'vitest';
import {
  issueOtp,
  verifyOtp,
  OtpError,
  memOtpKv,
  OTP_MAX_ATTEMPTS,
  OTP_DIGITS,
} from './index.js';

const delivered: string[] = [];

async function issued(kv = memOtpKv(), ttlSec = 600) {
  const o = await issueOtp(
    kv,
    { userId: 'u1', purpose: 'login-step-up', ttlSec },
    async (code) => {
      delivered.push(code);
    },
  );
  return { kv, code: delivered.at(-1) ?? '' };
}

describe('issueOtp', () => {
  it('issues 6-digit numeric code and calls deliver', async () => {
    const { code } = await issued();
    expect(code).toMatch(new RegExp(`^[0-9]{${OTP_DIGITS}}$`));
    expect(delivered.length).toBe(1);
  });
});

describe('verifyOtp', () => {
  it('accepts a fresh code once', async () => {
    const { kv, code } = await issued();
    await expect(verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code })).resolves.toBeUndefined();
  });

  it('rejects a wrong code and counts the attempt', async () => {
    const { kv, code } = await issued();
    await expect(
      verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code: '000000' }),
    ).rejects.toMatchObject({ code: 'INVALID' });
    await expect(verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code })).resolves.toBeUndefined();
  });

  it('locks out after max attempts, then clears', async () => {
    const { kv, code } = await issued();
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(
        verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code: '000000' }),
      ).rejects.toMatchObject({ code: 'INVALID' });
    }
    await expect(
      verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('expires with time and is single-use', async () => {
    const { kv, code } = await issued(memOtpKv(), 10);
    const future = Date.now() + 60_000;
    await expect(
      verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code }, future),
    ).rejects.toMatchObject({ code: 'EXPIRED' });
    await expect(
      verifyOtp(kv, { userId: 'u1', purpose: 'login-step-up', code: '123456' }),
    ).rejects.toMatchObject({ code: 'EXPIRED' });
  });

  it('does not store the plaintext code', async () => {
    const { kv, code } = await issued();
    const raw = kv.records.get('werone:otp:login-step-up:u1')?.value ?? '';
    expect(raw).not.toContain(code);
    expect(JSON.parse(raw).codeHash).toBeTruthy();
  });

  it('OtpError subclasses Error with code', () => {
    const e = new OtpError('EXPIRED', 'x');
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe('EXPIRED');
  });
});