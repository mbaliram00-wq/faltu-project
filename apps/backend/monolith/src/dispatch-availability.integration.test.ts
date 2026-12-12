/**
 * Rider availability under real Redis + real HTTP routing (#399).
 *
 * Unit tests pin the store contract against an in-memory fake; this file
 * exercises the deployed path: monolith route -> Redis (real TTL/CAS) ->
 * offer gate inputs. Covers explicit-vs-heartbeat intent, session fencing,
 * no resurrection after expiry/offline and concurrent renewals after an
 * explicit offline. Runs via `pnpm test:integration`.
 */
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { prisma } from '@faltu/db';
import { resolveSession } from '@faltu/utils/auth';
import { issueRefreshToken } from './auth-otp.js';

const BASE = process.env['API_URL'] ?? process.env['MONOLITH_BASE_URL'] ?? 'http://localhost:3199';
const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379/1';
const KEY = (riderId: string) => `faltu:rider:availability:${riderId}`;

let redis: Redis;
let riderId: string;
let buyerId: string;

/** Minimal SessionKv for planting/resolving refresh material in tests. */
const kv = {
  get: (k: string) => redis.get(k),
  set: (k: string, v: string, ttlSec: number) => redis.set(k, v, 'EX', ttlSec),
  del: (k: string) => redis.del(k),
};

async function fetchJsonAt(
  base: string,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, body };
}

async function fetchJson(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: any }> {
  return fetchJsonAt(BASE, path, init);
}

/** dev-login mints a fresh opaque session: each call is a distinct login. */
async function login(userId: string): Promise<string> {
  const res = await fetchJson('/auth/dev-login', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

async function setAvailability(
  token: string,
  body: { online: boolean; heartbeat?: boolean; intent?: 'explicit' | 'heartbeat' },
): Promise<{ status: number; body: any }> {
  const payload =
    body.online && body.heartbeat !== true && body.intent === undefined
      ? { ...body, intent: 'explicit' as const }
      : body;
  return fetchJson('/dispatch/availability', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

/** Exactly what a client built before `intent` sends (toggle and keepalive). */
async function legacySetAvailability(
  token: string,
  online: boolean,
): Promise<{ status: number; body: any }> {
  return fetchJson('/dispatch/availability', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ online }),
  });
}

async function stored(): Promise<{ online?: boolean; sid?: string } | null> {
  const raw = await redis.get(KEY(riderId));
  return raw ? (JSON.parse(raw) as { online?: boolean; sid?: string }) : null;
}

beforeAll(async () => {
  redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  riderId = randomUUID();
  buyerId = randomUUID();
  await prisma.user.createMany({
    data: [
      { id: riderId, role: 'rider' },
      { id: buyerId, role: 'buyer' },
    ],
  });
});

afterAll(async () => {
  await redis.del(`faltu:rider:availability:${riderId}`);
  await prisma.user.deleteMany({ where: { id: { in: [riderId, buyerId] } } });
  await prisma.$disconnect();
  await redis.quit();
});

describe('POST /dispatch/availability (real monolith, real Redis)', () => {
  it('explicit online starts presence and a heartbeat extends it', async () => {
    const token = await login(riderId);
    const on = await setAvailability(token, { online: true });
    expect(on.status).toBe(200);
    expect(on.body.online).toBe(true);

    const beat = await setAvailability(token, { online: true, heartbeat: true });
    expect(beat.status).toBe(200);
    expect(beat.body.online).toBe(true);

    const ttl = await redis.ttl(`faltu:rider:availability:${riderId}`);
    expect(ttl).toBeGreaterThan(290);
  });

  it('a heartbeat never resurrects explicit offline or expired presence', async () => {
    const token = await login(riderId);
    await setAvailability(token, { online: true });
    const off = await setAvailability(token, { online: false });
    expect(off.body.online).toBe(false);

    const beat = await setAvailability(token, { online: true, heartbeat: true });
    expect(beat.status).toBe(200);
    expect(beat.body.online).toBe(false);
    expect(await redis.get(`faltu:rider:availability:${riderId}`)).toContain('"online":false');

    // Expiry (as after a crash/force-kill): presence gone, heartbeat denied.
    await redis.del(`faltu:rider:availability:${riderId}`);
    const expired = await setAvailability(token, { online: true, heartbeat: true });
    expect(expired.body.online).toBe(false);
    expect(await redis.get(`faltu:rider:availability:${riderId}`)).toBeNull();
  });

  it('an explicit toggle replaces an unreadable Redis record; heartbeat cannot', async () => {
    const token = await login(riderId);
    await redis.set(KEY(riderId), '{not json', 'EX', 300);

    const beat = await setAvailability(token, { online: true, intent: 'heartbeat' });
    expect(beat.body.online).toBe(false);
    expect(await redis.get(KEY(riderId))).toBe('{not json');

    const on = await setAvailability(token, { online: true });
    expect(on.body.online).toBe(true);
    expect((await stored())?.online).toBe(true);
  });

  it('a legacy client cannot resurrect offline presence; the upgrade error is explicit', async () => {
    const token = await login(riderId);
    await setAvailability(token, { online: true });
    await setAvailability(token, { online: false });

    // Old keepalive: {online:true} after an explicit offline must fail closed.
    const resurrect = await legacySetAvailability(token, true);
    expect(resurrect.status).toBe(409);
    expect(resurrect.body.error.code).toBe('CLIENT_UPGRADE_REQUIRED');
    expect((await stored())?.online).toBe(false);

    // Same after TTL expiry / no record at all.
    await redis.del(KEY(riderId));
    const absent = await legacySetAvailability(token, true);
    expect(absent.status).toBe(409);
    expect(await redis.get(KEY(riderId))).toBeNull();

    // Compatibility window: a legacy client may renew a live record and may
    // always go offline (safe direction); only offline→online is gated.
    await setAvailability(token, { online: true });
    const beforeRenew = await redis.get(KEY(riderId));
    const renew = await legacySetAvailability(token, true);
    expect(renew.status).toBe(200);
    expect(renew.body.online).toBe(true);
    expect(await redis.get(KEY(riderId))).not.toBe(beforeRenew);
    expect(await redis.ttl(KEY(riderId))).toBeGreaterThan(290);
    const off = await legacySetAvailability(token, false);
    expect(off.status).toBe(200);
    expect(off.body.online).toBe(false);
  });

  it('a second login renews live presence; explicit offline wins; heartbeat cannot revive', async () => {
    const oldSession = await login(riderId);
    const newSession = await login(riderId);

    const on = await setAvailability(oldSession, { online: true });
    expect(on.body.online).toBe(true);
    const before = await redis.get(KEY(riderId));

    // Presence is rider-level: another login keeps it alive instead of
    // silently letting it expire under a stale session fence.
    const beat = await setAvailability(newSession, { online: true, heartbeat: true });
    expect(beat.body.online).toBe(true);
    expect(await redis.get(KEY(riderId))).not.toBe(before);

    // Explicit offline from any live session wins for the whole rider.
    await setAvailability(oldSession, { online: false });
    const denied = await setAvailability(newSession, { online: true, heartbeat: true });
    expect(denied.body.online).toBe(false);

    // An explicit toggle is the only way back online.
    const reclaim = await setAvailability(newSession, { online: true });
    expect(reclaim.body.online).toBe(true);
    expect((await stored())?.online).toBe(true);
  });

  it('a refreshed access token keeps renewing presence (same login family)', async () => {
    const token = await login(riderId);
    const session = await resolveSession(kv, token);
    expect(session?.jti).toBeTruthy();
    const refresh = await issueRefreshToken(kv, riderId, session?.jti, 'rider');
    await setAvailability(token, { online: true });
    const before = await redis.get(KEY(riderId));

    const rotated = await fetchJson('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ token: refresh }),
    });
    expect(rotated.status).toBe(200);
    expect(rotated.body.token).toBeTruthy();

    const beat = await setAvailability(rotated.body.token, { online: true, heartbeat: true });
    expect(beat.body.online).toBe(true);
    expect(await redis.get(KEY(riderId))).not.toBe(before);
    expect(await redis.ttl(KEY(riderId))).toBeGreaterThan(290);
  });

  it('real Redis expiry ends presence; a later heartbeat cannot revive it', async () => {
    const token = await login(riderId);
    await setAvailability(token, { online: true });
    await redis.pexpire(KEY(riderId), 400);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(await redis.get(KEY(riderId))).toBeNull();

    const beat = await setAvailability(token, { online: true, heartbeat: true });
    expect(beat.body.online).toBe(false);
    expect(await redis.get(KEY(riderId))).toBeNull();
  });

  it('concurrent heartbeats after an explicit offline cannot revive presence', async () => {
    const token = await login(riderId);
    await setAvailability(token, { online: true });
    await setAvailability(token, { online: false });

    const beats = await Promise.all(
      Array.from({ length: 16 }, () => setAvailability(token, { online: true, heartbeat: true })),
    );
    for (const beat of beats) {
      expect(beat.status).toBe(200);
      expect(beat.body.online).toBe(false);
    }
    expect((await stored())?.online).toBe(false);
    const read = await fetchJson('/dispatch/availability', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.body.online).toBe(false);
  });

  it('refuses a non-rider and a missing session', async () => {
    const buyer = await login(buyerId);
    const denied = await setAvailability(buyer, { online: true });
    expect(denied.status).toBe(403);

    const anonymous = await fetchJson('/dispatch/availability', {
      method: 'POST',
      body: JSON.stringify({ online: true }),
    });
    expect(anonymous.status).toBe(401);
  });
});

describe('availability across two monolith instances (shared Redis)', () => {
  const SECOND_PORT = 3299;
  const SECOND_BASE = `http://localhost:${SECOND_PORT}`;
  let secondServer: ChildProcess | null = null;

  beforeAll(async () => {
    const monolithDir = resolve(process.cwd(), 'apps/backend/monolith');
    secondServer = spawn(
      process.execPath,
      [resolve(monolithDir, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'],
      {
        cwd: monolithDir,
        stdio: 'ignore',
        env: {
          ...process.env,
          PORT: String(SECOND_PORT),
          DATABASE_URL: process.env['DATABASE_URL'],
          REDIS_URL: process.env['REDIS_URL'],
          REDIS_FALLBACK_URL: '',
          TYPESENSE_URL: '',
          NODE_ENV: 'development',
          AUTH_DEV_LOGIN: '1',
          RATE_LIMIT_MAX: '100000',
        },
      },
    );
    const deadline = Date.now() + 30_000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${SECOND_BASE}/health`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!ready) throw new Error('second monolith instance did not become ready');
  }, 45_000);

  afterAll(async () => {
    if (!secondServer || secondServer.exitCode !== null) return;
    secondServer.kill('SIGTERM');
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        secondServer?.kill('SIGKILL');
        done();
      }, 5_000);
      secondServer?.once('exit', () => {
        clearTimeout(timer);
        done();
      });
    });
  }, 10_000);

  const beatAt = (base: string, token: string) =>
    fetchJsonAt(base, '/dispatch/availability', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ online: true, heartbeat: true }),
    });

  it('renewals and explicit offline converge across instances', async () => {
    const token = await login(riderId);
    await setAvailability(token, { online: true });

    for (let i = 0; i < 6; i++) {
      const res = await beatAt(i % 2 === 0 ? BASE : SECOND_BASE, token);
      expect(res.status).toBe(200);
      expect(res.body.online).toBe(true);
    }
    expect(await redis.ttl(KEY(riderId))).toBeGreaterThan(290);

    // Offline through the second instance is immediately visible to the first.
    const off = await fetchJsonAt(SECOND_BASE, '/dispatch/availability', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ online: false }),
    });
    expect(off.body.online).toBe(false);

    const beats = await Promise.all([
      beatAt(BASE, token),
      beatAt(SECOND_BASE, token),
      beatAt(BASE, token),
      beatAt(SECOND_BASE, token),
    ]);
    for (const beat of beats) expect(beat.body.online).toBe(false);
    expect((await stored())?.online).toBe(false);
  });
});
