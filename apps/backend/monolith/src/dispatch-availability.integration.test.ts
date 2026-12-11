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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { prisma } from '@faltu/db';

const BASE = process.env['API_URL'] ?? process.env['MONOLITH_BASE_URL'] ?? 'http://localhost:3199';
const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://localhost:6379/1';

let redis: Redis;
let riderId: string;
let buyerId: string;

async function fetchJson(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, body };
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
  body: { online: boolean; heartbeat?: boolean },
): Promise<{ status: number; body: any }> {
  return fetchJson('/dispatch/availability', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function stored(): Promise<{ online?: boolean; sid?: string } | null> {
  const raw = await redis.get(`faltu:rider:availability:${riderId}`);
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

  it('a new login claims presence on explicit toggle; the retired session cannot renew', async () => {
    const oldSession = await login(riderId);
    const newSession = await login(riderId);

    const on = await setAvailability(oldSession, { online: true });
    expect(on.body.online).toBe(true);
    const oldSid = (await stored())?.sid;
    expect(oldSid).toBeTruthy();

    // New login's heartbeat does not steal ownership.
    await setAvailability(newSession, { online: true, heartbeat: true });
    expect((await stored())?.sid).toBe(oldSid);

    // Explicit toggle from the new login takes over.
    const claim = await setAvailability(newSession, { online: true });
    expect(claim.body.online).toBe(true);
    const newSid = (await stored())?.sid;
    expect(newSid).toBeTruthy();
    expect(newSid).not.toBe(oldSid);

    // The retired session can no longer extend presence.
    const before = await redis.get(`faltu:rider:availability:${riderId}`);
    const staleBeat = await setAvailability(oldSession, { online: true, heartbeat: true });
    expect(staleBeat.body.online).toBe(true);
    expect(await redis.get(`faltu:rider:availability:${riderId}`)).toBe(before);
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
