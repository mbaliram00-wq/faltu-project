/**
 * Atomic refresh-token rotation — real Redis + real route proofs.
 *
 * verifyRefreshToken used to be GET → compare → DEL: two simultaneous
 * /auth/refresh calls could both read the row, both consume it and BOTH mint
 * successor sessions for one login. The Lua script (REFRESH_CONSUME_SCRIPT)
 * makes validity + session-revocation check + consume one indivisible step;
 * these tests exercise that transition under controlled concurrency.
 *
 * Direct-Redis level proves script atomicity; the HTTP level proves the
 * route lifecycle (rotation chain, logout interaction, client contract).
 * Runs via `pnpm test:integration` (isolated Redis DB 1).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import { issueRefreshToken, verifyRefreshToken } from './auth-otp.js';
import { revokeSession } from './auth-revoke.js';
import { resolveSession } from '@faltu/utils/auth';
import { prisma } from '@faltu/db';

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
  set: (k: string, v: string, ttlSec: number) => redis.set(k, v, 'EX', ttlSec),
  get: (k: string) => redis.get(k),
  del: (k: string) => redis.del(k),
  eval: (script: string, numKeys: number, ...args: (string | number)[]) =>
    redis.eval(script, numKeys, ...args) as Promise<unknown>,
};

describe('atomic refresh consumption (real Redis, Lua)', () => {
  it('two simultaneous consumers of one credential rotate exactly once', async () => {
    const token = await issueRefreshToken(kv, 'u-conc', 'jti-conc', 'buyer');
    const [a, b] = await Promise.all([verifyRefreshToken(kv, token), verifyRefreshToken(kv, token)]);
    expect([a, b].filter(Boolean).length).toBe(1);
    // Loser cannot retry the same credential.
    expect(await verifyRefreshToken(kv, token)).toBeNull();
    expect(await redis.get(`faltu:auth:refresh:${token}`)).toBeNull();
  });

  it('a revoked session is consumed and fails closed — no replay, no rotation', async () => {
    const token = await issueRefreshToken(kv, 'u-revoked', 'jti-revoked', 'buyer');
    await revokeSession(kv, 'jti-revoked');
    const attempts = await Promise.all([
      verifyRefreshToken(kv, token),
      verifyRefreshToken(kv, token),
    ]);
    expect(attempts.filter(Boolean).length).toBe(0);
    expect(await redis.get(`faltu:auth:refresh:${token}`)).toBeNull();
  });

  it('five concurrent consumers — one win, four fails', async () => {
    const token = await issueRefreshToken(kv, 'u-x5', 'jti-x5', 'buyer');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => verifyRefreshToken(kv, token)),
    );
    expect(results.filter(Boolean).length).toBe(1);
  });
});

/**
 * Route level — same lifecycle through the spawned monolith's HTTP edge,
 * pinning the buyer/partner request contract { token } and rotation policy.
 */
const BASE = rootEnv('MONOLITH_BASE_URL') ?? 'http://localhost:3199';

async function fetchJson(path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, body };
}

describe('POST /auth/refresh lifecycle (real monolith)', () => {
  const SEED_BUYER = '11111111-1111-4111-8111-111111111111';

  /**
   * One login session exactly as the real login path materializes it:
   * dev-login supplies the bearer (its jti is the session id), the refresh
   * row is planted with issueRefreshToken like /auth/otp/verify does.
   */
  async function freshSession(): Promise<{ token: string; refreshToken: string }> {
    const login = await fetchJson('/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify({ userId: SEED_BUYER, role: 'buyer' }),
    });
    expect(login.status).toBe(200);
    const payload = await resolveSession(kv as unknown as Parameters<typeof resolveSession>[0], login.body.token);
    if (!payload?.jti) throw new Error('dev-login token had no jti');
    const refreshToken = await issueRefreshToken(kv, SEED_BUYER, payload.jti, 'buyer');
    return { token: login.body.token, refreshToken };
  }

  it('valid credential refreshes; old credential dies; successor rotates', async () => {
    const { refreshToken } = await freshSession();
    const first = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) });
    expect(first.status).toBe(200);
    expect(first.body.token).toBeTruthy();
    expect(first.body.refreshToken).toBeTruthy();
    expect(first.body.userId).toBe('11111111-1111-4111-8111-111111111111');

    // Old credential cannot retry.
    const replay = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) });
    expect(replay.status).toBe(401);

    // The successor follows the same rotation policy.
    const second = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: first.body.refreshToken }) });
    expect(second.status).toBe(200);
    expect(second.body.refreshToken).toBeTruthy();
  });

  it('rejects refresh after the account role changes and revokes the old access family', async () => {
    // Use an isolated identity so this mutation cannot affect other integration
    // tests that share the seeded buyer account.
    const phone = '+91' + randomUUID().replace(/-/g, '').slice(0, 10);
    const created = await prisma.user.create({ data: { phone, role: 'buyer' } });
    let accessToken: string | undefined;
    try {
      const login = await fetchJson('/auth/dev-login', {
        method: 'POST',
        body: JSON.stringify({ userId: created.id, role: 'buyer' }),
      });
      expect(login.status).toBe(200);
      accessToken = login.body.token;
      const payload = await resolveSession(kv as unknown as Parameters<typeof resolveSession>[0], login.body.token);
      if (!payload?.jti) throw new Error('temporary buyer session had no family id');
      const refreshToken = await issueRefreshToken(kv, created.id, payload.jti, 'buyer');

      await prisma.user.update({
        where: { id: created.id },
        data: { role: 'admin' },
      });

      const rejected = await fetchJson('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ token: refreshToken }),
      });
      expect(rejected.status).toBe(401);

      // Refresh mismatch revokes the same family, including the original
      // access credential issued before the database role changed.
      const oldAccess = await fetchJson('/orders', {
        headers: { authorization: 'Bearer ' + accessToken },
      });
      expect(oldAccess.status).toBe(401);
    } finally {
      await prisma.user.delete({ where: { id: created.id } });
    }
  });

  it('two simultaneous requests with one credential produce exactly one rotation', async () => {
    const { refreshToken } = await freshSession();
    const [r1, r2] = await Promise.all([
      fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) }),
      fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) }),
    ]);
    const wins = [r1, r2].filter((r) => r.status === 200);
    const losses = [r1, r2].filter((r) => r.status === 401);
    expect(wins.length).toBe(1);
    expect(losses.length).toBe(1);
    // Losing credential is dead and cannot mint a second session later.
    expect(losses[0]?.body.error?.code).toBe('OTP_INVALID');
    expect(losses[0]?.body.token).toBeUndefined();
    const loserRetry = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) });
    expect(loserRetry.status).toBe(401);
  });

  it('logout followed by refresh stays rejected', async () => {
    const { token, refreshToken } = await freshSession();
    const out = await fetchJson('/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ token: refreshToken }),
    });
    expect(out.status).toBe(200);
    const after = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) });
    expect(after.status).toBe(401);
  });

  it('concurrent logout and refresh cannot resurrect a revoked session', async () => {
    const { token, refreshToken } = await freshSession();
    const [, refreshInFlight] = await Promise.all([
      fetchJson('/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      }),
      fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) }),
    ]);
    if (refreshInFlight.status === 200) {
      // Rotation won the race — the successor refresh token retains the same
      // session-family ID, so logout's deny-list kills its next use too.
      const successor = refreshInFlight.body as { token: string; refreshToken: string };
      const revokedAccess = await fetchJson('/orders', { headers: { authorization: `Bearer ${successor.token}` } });
      expect(revokedAccess.status).toBe(401);
      const succ = await fetchJson('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ token: successor.refreshToken }),
      });
      expect(succ.status).toBe(401);
    }
    // Original credential is always dead.
    const original = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: refreshToken }) });
    expect(original.status).toBe(401);
  });

  it('unknown credential (missing = expired parity) fails closed', async () => {
    const res = await fetchJson('/auth/refresh', { method: 'POST', body: JSON.stringify({ token: 'not-a-token' }) });
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });
});
