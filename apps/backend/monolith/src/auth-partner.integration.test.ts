import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashOtp, normalizePhone } from './auth-otp.js';

const BASE = process.env['MONOLITH_BASE_URL'] ?? 'http://localhost:3000';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

async function fetchJson(path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = (await res.json()) as any;
  return { status: res.status, body };
}

/** Phone unique per run so repeated runs do not collide on User.phone. */
const PHONE = `9${String(Date.now()).slice(-9)}`;

let plantOtp: (phone: string, code?: string) => Promise<void>;
let delKey: (key: string) => Promise<void>;
let prisma: {
  store: { deleteMany: (a: { where: { id: string } }) => Promise<unknown> };
  user: { deleteMany: (a: { where: { id: string } }) => Promise<unknown> };
};

/**
 * The OTP is only ever sent over SMS, so the test plants the same digest the
 * server would store (HMAC-SHA256 keyed by OTP_HMAC_SECRET, canonical phone) and
 * verifies with that code.
 */
async function plantOtpFor(phone: string, code = '123456'): Promise<void> {
  await plantOtp(phone, code);
}

/** Server-side identity is canonical (FALTU_AUTH_AUDIT.md Phase 2). */
const CANONICAL_PHONE = normalizePhone(PHONE) ?? PHONE;

describe('partner auth (registration -> login -> approval gate -> logout)', () => {
  let userId: string | null = null;
  let storeId: string | null = null;
  let token = '';
  let refreshToken = '';

  beforeAll(async () => {
    // The harness may start the monolith for us — wait for it.
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`${BASE}/health`);
        if (res.ok) break;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    process.env['REDIS_URL'] ??= rootEnv('REDIS_URL') ?? 'redis://localhost:6379';
    process.env['DATABASE_URL'] ??= rootEnv('DATABASE_URL') ?? '';
    const { Redis } = await import('ioredis');
    const client = new Redis(process.env['REDIS_URL']);
    plantOtp = async (phone: string, code = '123456') => {
      const canonical = normalizePhone(phone) ?? phone;
      await client.set(`faltu:auth:otp:${canonical}`, hashOtp(canonical, code), 'EX', '300');
    };
    delKey = async (key: string) => {
      await client.del(key);
    };
    const db = await import('@faltu/db');
    prisma = db.prisma as unknown as typeof prisma;
  });

  afterAll(async () => {
    if (storeId) await prisma.store.deleteMany({ where: { id: storeId } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    await delKey(`faltu:auth:otp:${CANONICAL_PHONE}`);
    await delKey(`faltu:auth:otp:${PHONE}`);
  });

  it('registers a restaurant and returns the server-driven OTP policy', async () => {
    const { status, body } = await fetchJson('/auth/partner/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Integration Owner',
        phone: PHONE,
        restaurantName: 'Integration Kitchen',
        location: 'Koramangala',
        cuisine: 'Italian',
      }),
    });
    expect(status).toBe(202);
    expect(body.otpLength).toBe(6);
    expect(body.expiresIn).toBe(300);
    expect(body.resendAfter).toBe(60);
    expect(body.remainingAttempts).toBeGreaterThan(0);
  });

  it('refuses a partner OTP for a phone with no restaurant', async () => {
    const { status, body } = await fetchJson('/auth/otp/send', {
      method: 'POST',
      body: JSON.stringify({ phone: `8${String(Date.now()).slice(-9)}`, role: 'partner' }),
    });
    expect(status).toBe(404);
    expect(body.error.code).toBe('PARTNER_NOT_REGISTERED');
  });

  it('verifies the OTP and creates the partner with a closed restaurant', async () => {
    await plantOtpFor(PHONE);
    const { status, body } = await fetchJson('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: PHONE, code: '123456', role: 'partner' }),
    });
    expect(status).toBe(200);
    expect(body.role).toBe('partner');
    expect(body.outlets).toHaveLength(1);
    expect(body.outlets[0].name).toBe('Integration Kitchen');
    expect(body.outlets[0].isOpen).toBe(false);
    token = body.token;
    refreshToken = body.refreshToken;
    userId = body.userId;
    storeId = body.storeId;
  });

  it('lists the outlet for the partner', async () => {
    const { status, body } = await fetchJson('/me/stores', { headers: { authorization: `Bearer ${token}` } });
    expect(status).toBe(200);
    expect(body.stores).toHaveLength(1);
    expect(body.stores[0].id).toBe(storeId);
  });

  it('blocks the partner from opening intake before admin approval', async () => {
    const { status, body } = await fetchJson(`/stores/${storeId}/intake`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'OPEN' }),
    });
    expect(status).toBe(403);
    expect(body.error.message).toMatch(/approval/i);
  });

  it('lets an admin approve the restaurant, then the partner may open intake', async () => {
    const admin = await fetchJson('/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify({ userId: ADMIN_ID, role: 'admin' }),
    });
    expect(admin.status).toBe(200);
    const approve = await fetchJson(`/stores/${storeId}/approve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin.body.token}` },
    });
    expect(approve.status).toBe(200);
    expect(approve.body.approvedAt).toBeTruthy();

    const open = await fetchJson(`/stores/${storeId}/intake`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode: 'OPEN' }),
    });
    expect(open.status).toBe(200);
    expect(open.body.intakeMode).toBe('OPEN');
  });

  it('refreshes into the same session', async () => {
    const { status, body } = await fetchJson('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ token: refreshToken }),
    });
    expect(status).toBe(200);
    expect(body.token).toBeTruthy();
    token = body.token;
    refreshToken = body.refreshToken;
  });

  it('revokes the session on logout', async () => {
    const out = await fetchJson('/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ token: refreshToken }),
    });
    expect(out.status).toBe(200);

    const after = await fetchJson('/me/stores', { headers: { authorization: `Bearer ${token}` } });
    expect(after.status).toBe(401);

    // The refresh token is dead too.
    const refresh = await fetchJson('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ token: refreshToken }),
    });
    expect(refresh.status).toBe(401);
  });
});
