import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptedRoles,
  bumpPhoneLimit,
  checkOtp,
  classifyStaffAssignment,
  staffAssignmentAllowsAuthentication,
  decideOtpIdentity,
  devLoginEnabled,
  hashOtp,
  issueOtp,
  issueRefreshToken,
  legacyPhoneVariants,
  normalizePhone,
  OTP_CONSUME_SCRIPT,
  OTP_POLICY,
  otpChallengeKey,
  otpSendKey,
  otpVerifyKey,
  REFRESH_CONSUME_SCRIPT,
  refreshKey,
  refreshRoleMatches,
  verifyRefreshToken,
} from './auth-otp.js';
import { revokeSession } from './auth-revoke.js';

// hashOtp is keyed by OTP_HMAC_SECRET — fixtures carry a test secret, never empty.
process.env['OTP_HMAC_SECRET'] ??= 'unit-test-secret-thirty-two-chars-minimum';

function memKv() {
  const m = new Map<string, string>();
  return {
    m,
    set: vi.fn(async (k: string, v: string) => { m.set(k, v); }),
    get: vi.fn(async (k: string) => m.get(k) ?? null),
    del: vi.fn(async (k: string) => { m.delete(k); }),
    incr: vi.fn(async (k: string) => { const n = (parseInt(m.get(k) ?? '0', 10) || 0) + 1; m.set(k, String(n)); return n; }),
    expire: vi.fn(async () => {}),
    ttl: vi.fn(async (k: string): Promise<number> => m.has(k) ? 3600 : -2),
    // Not the real Lua engine — mirrors OTP_CONSUME_SCRIPT and
    // REFRESH_CONSUME_SCRIPT's contracts so result handling is covered;
    // atomicity itself is proven by *.integration.test.ts against real Redis.
    eval: vi.fn(async (script: string, _n: number, ...args: unknown[]) => {
      const [k, arg2] = args as [string, string];
      if (script === OTP_CONSUME_SCRIPT) {
        const digest = arg2;
        const stored = m.get(k);
        if (!stored) return 0;
        if (stored !== digest) return 1;
        m.delete(k);
        return 2;
      }
      if (script === REFRESH_CONSUME_SCRIPT) {
        const revokedPrefix = arg2;
        const stored = m.get(k);
        if (!stored) return '';
        const firstSep = stored.indexOf(':');
        const secondSep = firstSep < 0 ? -1 : stored.indexOf(':', firstSep + 1);
        const jti = firstSep < 0
          ? undefined
          : secondSep < 0
            ? stored.slice(firstSep + 1)
            : stored.slice(firstSep + 1, secondSep);
        if (jti && m.has(revokedPrefix + jti)) { m.delete(k); return ''; }
        m.delete(k);
        return stored;
      }
      throw new Error(`unknown script in test shim: ${script}`);
    }),
  };
}

describe('normalizePhone', () => {
  it('canonicalizes equivalent Indian formats to one identity', () => {
    expect(normalizePhone('9876543210')).toBe('+919876543210');
    expect(normalizePhone('+919876543210')).toBe('+919876543210');
    expect(normalizePhone(' 98765 43210 ')).toBe('+919876543210');
  });

  it('rejects non-numeric and too-short', () => {
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });

  it('legacy variants: bare and +-stripped forms, most-realistic first', () => {
    expect(legacyPhoneVariants('+919876543210')).toEqual(['9876543210', '919876543210']);
    expect(legacyPhoneVariants('9876543210')).toEqual([]);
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
    expect(kv.m.has(otpChallengeKey('9876543210'))).toBe(true);
  });

  it('check with no key returns false', async () => {
    const kv = memKv();
    expect(await checkOtp(kv, '9876543210', '123456')).toBe(false);
  });

  it('equivalent formats share one challenge key', () => {
    expect(otpChallengeKey(normalizePhone('9876543210') as string)).toBe(
      otpChallengeKey(normalizePhone('+919876543210') as string),
    );
  });

  it('a kv without eval never passes verification (no insecure fallback)', async () => {
    const kv = memKv();
    await issueOtp(kv, '9876543210');
    const bare = { ...kv, eval: undefined } as unknown as typeof kv;
    await expect(checkOtp(bare, '9876543210', '123456')).rejects.toThrow();
  });
});

describe('hashOtp (HMAC)', () => {
  it('is deterministic and not plain sha256(phone:code)', () => {
    const digest = hashOtp('9876543210', '123456');
    expect(digest).toBe(hashOtp('9876543210', '123456'));
    expect(digest).not.toBe(createHash('sha256').update('9876543210:123456').digest('hex'));
  });

  it('depends on the server secret (keyed, not public)', () => {
    const digest = hashOtp('9876543210', '123456');
    process.env['OTP_HMAC_SECRET'] = 'a-completely-different-secret-twelve';
    try {
      expect(hashOtp('9876543210', '123456')).not.toBe(digest);
    } finally {
      process.env['OTP_HMAC_SECRET'] = 'unit-test-secret-thirty-two-chars-minimum';
    }
  });
});

describe('bumpPhoneLimit', () => {
  it('sets a fixed-window expiry once, without extending it on every request', async () => {
    const kv = memKv();
    expect(await bumpPhoneLimit(kv, 'global', 2, 3600)).toBe(true);
    expect(await bumpPhoneLimit(kv, 'global', 2, 3600)).toBe(true);
    expect(kv.expire).toHaveBeenCalledTimes(1);
    expect(kv.expire).toHaveBeenCalledWith('global', 3600);
  });

  it('repairs a counter that exists without a TTL', async () => {
    const kv = memKv();
    kv.m.set('legacy', '3');
    kv.ttl.mockResolvedValueOnce(-1);
    expect(await bumpPhoneLimit(kv, 'legacy', 5, 3600)).toBe(true);
    expect(kv.expire).toHaveBeenCalledWith('legacy', 3600);
  });

  it('allows up to max then rejects', async () => {
    const kv = memKv();
    for (let i = 0; i < 5; i++) {
      expect(await bumpPhoneLimit(kv, 'k', 5, 3600)).toBe(true);
    }
    expect(await bumpPhoneLimit(kv, 'k', 5, 3600)).toBe(false);
  });
});

describe('OTP_POLICY', () => {
  it('is server-driven: length, expiry and resend cooldown', () => {
    expect(OTP_POLICY.otpLength).toBe(6);
    expect(OTP_POLICY.expiresIn).toBe(300);
    expect(OTP_POLICY.resendAfter).toBe(60);
  });
});

describe('rate-limit keys', () => {
  it('namespaces send and verify counters per phone (canonical form)', () => {
    expect(otpSendKey('+919876543210')).toBe('faltu:auth:otp:send:+919876543210');
    expect(otpVerifyKey('+919876543210')).toBe('faltu:auth:otp:verify:+919876543210');
  });
});

describe('refresh tokens', () => {
  it('binds the issuance role and session family to the refresh credential', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', 'jti-1', 'partner');
    const session = await verifyRefreshToken(kv, token);
    expect(session).toEqual({ userId: 'u1', jti: 'jti-1', role: 'partner' });
  });

  it('stores the role even when the login has no session-family id', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', undefined, 'buyer');
    const session = await verifyRefreshToken(kv, token);
    expect(session).toEqual({ userId: 'u1', role: 'buyer' });
  });

  it('fails closed for legacy refresh credentials without an issuance role', () => {
    expect(refreshRoleMatches(undefined, 'buyer')).toBe(false);
    expect(refreshRoleMatches('buyer', 'admin')).toBe(false);
    expect(refreshRoleMatches('buyer', 'buyer')).toBe(true);
  });

  it('parses legacy role-less refresh rows so the route can require OTP again', async () => {
    const kv = memKv();
    kv.m.set(refreshKey('legacy-refresh'), 'u1:jti-legacy');
    const session = await verifyRefreshToken(kv, 'legacy-refresh');
    expect(session).toEqual({ userId: 'u1', jti: 'jti-legacy' });
    expect(refreshRoleMatches(session?.role, 'buyer')).toBe(false);
  });

  it('is single-use', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', 'jti-1', 'buyer');
    expect(await verifyRefreshToken(kv, token)).not.toBeNull();
    expect(await verifyRefreshToken(kv, token)).toBeNull();
  });

  it('a revoked session cannot be resurrected — consume fails closed', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', 'jti-1', 'buyer');
    await revokeSession(kv, 'jti-1');
    expect(await verifyRefreshToken(kv, token)).toBeNull();
    expect(kv.m.has('faltu:auth:refresh:' + token)).toBe(false);
  });

  it('a Redis eval failure is an authentication failure, never success', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', 'jti-1', 'buyer');
    const broken = { ...kv, eval: vi.fn(async () => { throw new Error('ECONNREFUSED'); }) };
    await expect(verifyRefreshToken(broken, token)).rejects.toThrow('ECONNREFUSED');
  });

  it('five concurrent consumers of one credential rotate exactly once (contract level)', async () => {
    const kv = memKv();
    const token = await issueRefreshToken(kv, 'u1', 'jti-1', 'buyer');
    const results = await Promise.all(Array.from({ length: 5 }, () => verifyRefreshToken(kv, token)));
    expect(results.filter(Boolean).length).toBe(1);
    expect(await verifyRefreshToken(kv, token)).toBeNull();
  });
});

describe('devLoginEnabled', () => {
  it('allows only explicitly enabled development environments', () => {
    expect(devLoginEnabled('development', '1')).toBe(true);
    expect(devLoginEnabled('development', '0')).toBe(false);
    expect(devLoginEnabled('test', '1')).toBe(false);
    expect(devLoginEnabled('production', '1')).toBe(false);
    expect(devLoginEnabled('staging', '1')).toBe(false);
    expect(devLoginEnabled(undefined, '1')).toBe(false);
  });
});

describe('decideOtpIdentity', () => {
  it('creates a buyer only for the public buyer path', () => {
    expect(decideOtpIdentity(['buyer'], null)).toBe('create-buyer');
    expect(decideOtpIdentity(['rider'], null)).toBe('role-mismatch');
    expect(decideOtpIdentity(['picker', 'packer'], null)).toBe('role-mismatch');
  });

  it('does not promote an existing account and does not echo a role', () => {
    expect(decideOtpIdentity(['rider'], { role: 'buyer' })).toBe('role-mismatch');
    expect(decideOtpIdentity(['picker', 'packer'], { role: 'packer' })).toBe('sign-in');
    expect(decideOtpIdentity(['admin'], { role: 'admin', deletedAt: new Date() })).toBe('disabled');
  });
});

describe('acceptedRoles', () => {
  it('treats acceptRoles as a constraint and ignores junk', () => {
    expect(acceptedRoles('buyer', ['picker', 'packer', '<script>'])).toEqual(['picker', 'packer', 'script']);
    expect(acceptedRoles(undefined, undefined)).toEqual(['buyer']);
    expect(acceptedRoles('rider', undefined)).toEqual(['rider']);
  });
});

describe('staffAssignmentAllowsAuthentication', () => {
  it('requires an active persisted assignment for store-scoped roles', () => {
    expect(staffAssignmentAllowsAuthentication('manager', { state: 'active', storeId: 'store-1' })).toBe(true);
    expect(staffAssignmentAllowsAuthentication('manager', { state: 'disabled' })).toBe(false);
    expect(staffAssignmentAllowsAuthentication('manager', { state: 'unassigned' })).toBe(false);
  });

  it('does not require Staff assignments for non-store-scoped roles', () => {
    expect(staffAssignmentAllowsAuthentication('buyer', { state: 'skip' })).toBe(true);
    expect(staffAssignmentAllowsAuthentication('admin', { state: 'skip' })).toBe(true);
  });
});

describe('classifyStaffAssignment', () => {
  it('skips non-store roles and fails closed when every assignment is inactive', () => {
    expect(classifyStaffAssignment('rider', [])).toEqual({ state: 'skip' });
    expect(classifyStaffAssignment('picker', [])).toEqual({ state: 'unassigned' });
    expect(classifyStaffAssignment('picker', [{ storeId: 's1', active: false }])).toEqual({ state: 'disabled' });
    expect(classifyStaffAssignment('manager', [{ storeId: 's1', active: true }])).toEqual({ state: 'active', storeId: 's1' });
  });
});
