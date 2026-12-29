import { describe, expect, it, vi } from 'vitest';
import { ensureTestDatabase, pingRiderPositions, seedDispatchHistory, unrefTimer } from './setup-integration.js';

/**
 * Focus: the unref helper must never throw and must never keep Node's event
 * loop alive, regardless of what handle shape callers pass (Node handles,
 * browser-style numeric ids, or junk from unexpected API versions).
 */
describe('unrefTimer', () => {
  it('unreferences a live Node timer handle', () => {
    const timer = setTimeout(() => {}, 30_000);
    expect(() => unrefTimer(timer)).not.toThrow();
    clearInterval(timer);
  });

  it('ignores browser-style numeric handles', () => {
    expect(() => unrefTimer(1234)).not.toThrow();
  });

  it('fails closed on null, undefined and non-object payloads', () => {
    expect(() => unrefTimer(null)).not.toThrow();
    expect(() => unrefTimer(undefined)).not.toThrow();
    expect(() => unrefTimer('timer')).not.toThrow();
  });

  it('does not invoke a non-function unref field', () => {
    expect(() => unrefTimer({ unref: 'not-a-function' })).not.toThrow();
  });
});


describe('disposable database creation ownership', () => {
  const db = {
    adminUrl: 'postgresql://localhost/postgres', url: 'postgresql://localhost/fixture_test',
    dbName: 'fixture_test', host: 'localhost', port: 5432,
  };

  it('never drops an existing database or claims ownership after a failed create', () => {
    for (const output of ['already exists', 'permission denied']) {
      const execute = vi.fn(() => ({ ok: false, output }));
      expect(() => ensureTestDatabase(db, execute)).toThrow(/could not create/);
      expect(execute.mock.calls).toEqual([[db.adminUrl, 'CREATE DATABASE "fixture_test";']]);
    }
  });

  it('returns ownership only after successful creation', () => {
    const execute = vi.fn(() => ({ ok: true, output: '' }));
    expect(ensureTestDatabase(db, execute)).toBe(db);
    expect(execute.mock.calls).toEqual([[db.adminUrl, 'CREATE DATABASE "fixture_test";']]);
  });
});

describe('integration dispatch fixtures', () => {
  type RiderRequest = NonNullable<Parameters<typeof pingRiderPositions>[0]>;
  const db = {
    adminUrl: 'postgresql://127.0.0.1/postgres', url: 'postgresql://127.0.0.1/faltu_history_test',
    dbName: 'faltu_history_test', host: '127.0.0.1', port: 5432,
  };

  it('writes and verifies historical assignments in a single statement on the test DB', async () => {
    const execute = vi.fn((_url: string, _sql: string) => ({ ok: true }));
    await seedDispatchHistory(db, execute);
    expect(execute).toHaveBeenCalledOnce();
    const [url, sql] = execute.mock.calls[0]!;
    expect(url).toBe(db.url);
    expect(sql).toContain('INSERT INTO "DispatchAssignment"');
    expect(sql).toContain('RAISE EXCEPTION');
    expect(sql).not.toMatch(/\b(?:UPDATE|DELETE|TRUNCATE|DROP|Payment|Refund)\b/i);
  });

  it('rejects a failed history insert or read-back without announcing success', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await expect(seedDispatchHistory(db, async () => ({ ok: false }))).rejects.toThrow(/dispatch history/);
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('refuses a mismatched, unguarded or shared target before invoking SQL', async () => {
    const execute = vi.fn(() => ({ ok: true }));
    await expect(seedDispatchHistory({ ...db, dbName: 'another_test' }, execute)).rejects.toThrow();
    await expect(seedDispatchHistory({ ...db, url: db.adminUrl }, execute)).rejects.toThrow();
    vi.stubEnv('DATABASE_URL', db.url);
    try {
      await expect(seedDispatchHistory(db, execute)).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('refreshes both seeded positions without a GPS jump, redirects or unbounded requests', async () => {
    const request = vi.fn<RiderRequest>(async url => String(url).endsWith('/auth/dev-login')
      ? Response.json({ token: 'fixture' })
      : Response.json({}));
    await pingRiderPositions(request);
    expect(request.mock.calls.map(([url, init]) => [new URL(String(url)).pathname, JSON.parse(String(init?.body))]))
      .toEqual([
        ['/auth/dev-login', { userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', role: 'rider' }],
        ['/dispatch/location', { lat: 28.461, lng: 77.028 }],
        ['/auth/dev-login', { userId: 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', role: 'rider' }],
        ['/dispatch/location', { lat: 28.44, lng: 77.05 }],
      ]);
    for (const [, init] of request.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.redirect).toBe('error');
    }
  });

  it('fails setup if a rider cannot log in or the second location is rejected', async () => {
    await expect(pingRiderPositions(async () => new Response(null, { status: 403 }))).rejects.toThrow(/403/);
    await expect(pingRiderPositions(async () => Response.json({}))).rejects.toThrow(/token/);
    const request = vi.fn<RiderRequest>()
      .mockResolvedValueOnce(Response.json({ token: 'fixture' }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ token: 'fixture' }))
      .mockResolvedValueOnce(new Response(null, { status: 422 }));
    await expect(pingRiderPositions(request)).rejects.toThrow(/422/);
    expect(request).toHaveBeenCalledTimes(4);
  });
});
