import { describe, expect, it, vi } from 'vitest';
import { bumpPhoneLimit, checkOtp, hashOtp, issueOtp, normalizePhone } from './auth-otp.js';

function memKv() {
  const m = new Map<string, string>();
  return {
    m,
    set: vi.fn(async (k: string, v: string) => { m.set(k, v); }),
    get: vi.fn(async (k: string) => m.get(k) ?? null),
    del: vi.fn(async (k: string) => { m.delete(k); }),
    incr: vi.fn(async (k: string) => { const n = (parseInt(m.get(k) ?? '0', 10) || 0) + 1; m.set(k, String(n)); return n; }),
    expire: vi.fn(async () => {}),
  };
}

describe('normalizePhone', () => {
  it('accepts 10-digit and +91 formats', () => {
    expect(normalizePhone('9876543210')).toBe('9876543210');
    expect(normalizePhone('+919876543210')).toBe('+919876543210');
  });

  it('rejects non-numeric and too-short', () => {
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });
});

describe('issueOtp + checkOtp', () => {
  it('issue then check succeeds once and fails the second time', async () => {
    const kv = memKv();
    const code = await issueOtp(kv, '9876543210');
    expect(code).toMatch(/^\d{6}$/);
    expect(await checkOtp(kv, '9876543210', code)).toBe(true);
    expect(await checkOtp(kv, '9876543210', code)).toBe(false);
  });

  it('wrong code does not delete the key', async () => {
    const kv = memKv();
    await issueOtp(kv, '9876543210');
    expect(await checkOtp(kv, '9876543210', '000000')).toBe(false);
    expect(kv.m.has('faltu:auth:otp:9876543210')).toBe(true);
  });

  it('check with no key returns false', async () => {
    const kv = memKv();
    expect(await checkOtp(kv, '9876543210', '123456')).toBe(false);
  });

  it('hashOtp is deterministic', () => {
    expect(hashOtp('9876543210', '123456')).toBe(hashOtp('9876543210', '123456'));
  });
});

describe('bumpPhoneLimit', () => {
  it('allows up to max then rejects', async () => {
    const kv = memKv();
    for (let i = 0; i < 5; i++) {
      expect(await bumpPhoneLimit(kv, 'k', 5, 3600)).toBe(true);
    }
    expect(await bumpPhoneLimit(kv, 'k', 5, 3600)).toBe(false);
  });
});
