import { describe, expect, it, vi } from 'vitest';
import { ensureTestDatabase, unrefTimer } from './setup-integration.js';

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
