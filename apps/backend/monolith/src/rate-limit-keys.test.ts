import { describe, it, expect } from 'vitest';
import type { Request } from 'express';
import RedisStore from 'rate-limit-redis';
import {
  ipKey,
  userIdKey,
  riderIdKey,
  adminKey,
  RATE_LIMIT_NAMESPACES,
  rateLimitPrefix,
} from './rate-limit-keys.js';

const req = (over: Record<string, unknown> = {}): Request =>
  ({
    ip: '1.2.3.4',
    headers: {},
    ...over,
  }) as Request;

describe('rate-limit keys', () => {
  it('ipKey falls back to unknown', () => {
    expect(ipKey(req())).toBe('1.2.3.4');
    expect(ipKey(req({ ip: undefined }))).toBe('unknown');
  });

  it('userIdKey prefers auth sub over ip', () => {
    expect(userIdKey(req())).toBe('1.2.3.4');
    expect(userIdKey(req({ user: { sub: 'u1', role: 'buyer' } }))).toBe('u1');
  });

  it('adminKey scopes admins, else ip', () => {
    expect(adminKey(req({ user: { sub: 'u1', role: 'admin' } }))).toBe('admin:u1');
    expect(adminKey(req({ user: { sub: 'u1', role: 'buyer' } }))).toBe('1.2.3.4');
  });
});

describe('rate-limit counter namespaces (#470)', () => {
  it('has exactly the ten limiter families, each named once', () => {
    expect([...RATE_LIMIT_NAMESPACES]).toEqual([
      'global',
      'auth',
      'orders-post',
      'cart',
      'location-ingest',
      'admin',
      'webhook',
      'public',
      'catalog',
      'ai',
    ]);
    expect(new Set(RATE_LIMIT_NAMESPACES).size).toBe(RATE_LIMIT_NAMESPACES.length);
  });

  it('builds a stable rl:<family>: prefix', () => {
    expect(rateLimitPrefix('auth')).toBe('rl:auth:');
    expect(rateLimitPrefix('orders-post')).toBe('rl:orders-post:');
    expect(rateLimitPrefix('global')).toBe('rl:global:');
  });

  it('no two families collide, and no prefix contains another', () => {
    const prefixes = RATE_LIMIT_NAMESPACES.map(rateLimitPrefix);
    expect(new Set(prefixes).size).toBe(RATE_LIMIT_NAMESPACES.length);
    for (const a of prefixes) {
      for (const b of prefixes) {
        if (a === b) continue;
        expect(b.startsWith(a)).toBe(false);
      }
    }
    // The default rate-limit-redis prefix must be unreachable: every write is
    // namespaced, so the shared `rl:` key can never be produced by this helper.
    expect(prefixes.every((p) => p.startsWith('rl:') && p.length > 'rl:'.length)).toBe(true);
  });

  it('counter keys for the same identity differ per family', () => {
    // The defect: all families wrote rl:127.0.0.1. Now each family owns a key.
    const keys = new Set(RATE_LIMIT_NAMESPACES.map((ns) => `${rateLimitPrefix(ns)}127.0.0.1`));
    expect(keys.size).toBe(RATE_LIMIT_NAMESPACES.length);
  });
});

// Fake one-Redis backend: both stores share one Map, exactly like two
// limiters sharing one Redis. EVALSHA emulates the increment/get Lua scripts
// (SCRIPT LOAD returns a fake sha per script); keys recorded in the Map are
// the real prefixed keys RedisStore computed.
function fakeRedis() {
  const db = new Map<string, number>();
  const sendCommand = async (...args: string[]): Promise<number | string | (number | string | boolean)[]> => {
    const [cmd, ...rest] = args;
    if (cmd === 'SCRIPT') return rest.join(' ').includes('INCR') ? 'sha-inc' : 'sha-get';
    const key = cmd === 'EVALSHA' ? rest[2] : rest[0];
    if (!key) throw new Error(`fake redis: missing key for ${cmd}`);
    if (cmd === 'EVALSHA') {
      if (rest[0] === 'sha-inc') {
        const n = (db.get(key) ?? 0) + 1;
        db.set(key, n);
        return [n, Number(rest[3])];
      }
      return [db.get(key) ?? false, 60_000];
    }
    if (cmd === 'DECR') { db.set(key, (db.get(key) ?? 0) - 1); return db.get(key) ?? 0; }
    if (cmd === 'DEL') { db.delete(key); return 1; }
    throw new Error(`fake redis: unexpected ${cmd}`);
  };
  return { db, sendCommand };
}

const initStore = (store: RedisStore) =>
  store.init({ windowMs: 60_000 } as unknown as Parameters<RedisStore['init']>[0]);

describe('rate-limit RedisStore isolation (#470)', () => {
  it('keeps guest traffic out of auth while sharing the auth budget between replicas', async () => {
    const redis = fakeRedis();
    const store = (family: 'global' | 'public' | 'auth') =>
      new RedisStore({ prefix: rateLimitPrefix(family), sendCommand: redis.sendCommand });
    const global = store('global');
    const browse = store('public');
    const first = store('auth');
    const second = store('auth');
    await Promise.all([global, browse, first, second].map(initStore));
    const identity = ipKey(req());
    for (let i = 0; i < 12; i++) {
      await global.increment(identity);
      await browse.increment(identity);
    }
    for (let hits = 1; hits <= 11; hits++) {
      await global.increment(identity);
      const replica = hits % 2 ? first : second;
      expect((await replica.increment(identity)).totalHits).toBe(hits);
    }
    expect(redis.db.get(rateLimitPrefix('global') + identity)).toBe(23);
    expect(redis.db.get(rateLimitPrefix('public') + identity)).toBe(12);
    expect(redis.db.get(rateLimitPrefix('auth') + identity)).toBe(11);
  });

  it('default prefix shares budget across stores; namespace prefixes isolate', async () => {
    const key = '1.2.3.4';

    // Defect arm (pre-patch logic): two stores, no prefix -> one counter.
    const shared = fakeRedis();
    const a = new RedisStore({ sendCommand: shared.sendCommand });
    const b = new RedisStore({ sendCommand: shared.sendCommand });
    await initStore(a); await initStore(b);
    await a.increment(key); await a.increment(key);
    expect((await b.increment(key)).totalHits).toBe(3); // B spent A's budget
    expect([...shared.db.keys()]).toEqual(['rl:1.2.3.4']);

    // Patched arm: server.ts passes prefix: rateLimitPrefix(namespace).
    const iso = fakeRedis();
    const auth = new RedisStore({ prefix: rateLimitPrefix('auth'), sendCommand: iso.sendCommand });
    const catalog = new RedisStore({ prefix: rateLimitPrefix('catalog'), sendCommand: iso.sendCommand });
    await initStore(auth); await initStore(catalog);
    await auth.increment(key); await auth.increment(key);
    expect((await catalog.increment(key)).totalHits).toBe(1); // own budget
    expect([...iso.db.keys()].sort()).toEqual(['rl:auth:1.2.3.4', 'rl:catalog:1.2.3.4']);
  });
});
