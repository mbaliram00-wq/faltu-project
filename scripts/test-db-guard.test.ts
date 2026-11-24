import { describe, expect, it } from 'vitest';
import {
  assertIsolatedTestDatabase,
  isSameDatabase,
  maskDatabaseUrl,
  TestDbGuardError,
} from './test-db-guard.js';

const TEST_URL = 'postgresql://faltu:secret@localhost:5434/faltudb_test';
const DEV_URL = 'postgresql://faltu:secret@localhost:5434/faltudb';

describe('integration test database guard', () => {
  it('accepts a dedicated, identifiable test database', () => {
    const cfg = assertIsolatedTestDatabase({ testUrl: TEST_URL, devUrl: DEV_URL, nodeEnv: 'test' });
    expect(cfg.dbName).toBe('faltudb_test');
    expect(cfg.host).toBe('localhost');
    expect(cfg.port).toBe(5434);
    expect(cfg.adminUrl).toContain('/postgres');
  });

  it('fails closed when TEST_DATABASE_URL is missing', () => {
    expect(() => assertIsolatedTestDatabase({ testUrl: undefined, devUrl: DEV_URL })).toThrow(
      /TEST_DATABASE_URL is not set/,
    );
  });

  it('rejects an unparseable URL', () => {
    expect(() => assertIsolatedTestDatabase({ testUrl: 'not a url' })).toThrow(/not a valid URL/);
  });

  it('rejects a non-postgres URL', () => {
    expect(() => assertIsolatedTestDatabase({ testUrl: 'mysql://u:p@host:3306/faltudb_test' })).toThrow(
      /must be a postgres connection string/,
    );
  });

  it('rejects a URL without a database name', () => {
    expect(() => assertIsolatedTestDatabase({ testUrl: 'postgresql://u:p@localhost:5434/' })).toThrow(
      /does not name a database/,
    );
  });

  it('rejects a database that is not identifiable as a test database', () => {
    const scratch = 'postgresql://faltu:secret@localhost:5434/faltudb_scratch';
    expect(() => assertIsolatedTestDatabase({ testUrl: scratch, devUrl: DEV_URL })).toThrow(
      /identifiable as a test database/,
    );
    for (const name of ["test'fixture", 'test%61', `test${'x'.repeat(60)}`]) {
      expect(() => assertIsolatedTestDatabase({
        testUrl: `postgresql://faltu:secret@localhost:5434/${name}`, devUrl: DEV_URL,
      })).toThrow(/safe database name/);
    }
    expect(assertIsolatedTestDatabase({
      testUrl: 'postgresql://faltu:secret@localhost:5434/test-db', devUrl: DEV_URL,
    }).dbName).toBe('test-db');
  });

  it('rejects the working development database', () => {
    expect(() =>
      assertIsolatedTestDatabase({ testUrl: DEV_URL, devUrl: DEV_URL }),
    ).toThrow(/working development database/);
  });

  it('rejects the dev database even when the name contains "test"', () => {
    const devNamed = 'postgresql://faltu:secret@localhost:5434/devtest';
    expect(() => assertIsolatedTestDatabase({ testUrl: devNamed, devUrl: devNamed })).toThrow(
      /working development database/,
    );
    for (const host of ['LOCALHOST', 'localhost.', '127.0.0.1']) {
      expect(() => assertIsolatedTestDatabase({
        testUrl: `postgresql://faltu:secret@${host}:5434/devtest`, devUrl: devNamed,
      })).toThrow(/working development database/);
    }
    expect(() => assertIsolatedTestDatabase({
      testUrl: 'postgresql://localhost:5432/devtest', devUrl: devNamed,
    })).toThrow(/working development database/);
    expect(() => assertIsolatedTestDatabase({
      testUrl: devNamed, devUrl: 'postgresql://localhost:5434/dev%74est',
    })).toThrow(/working development database/);
    expect(() => assertIsolatedTestDatabase({ testUrl: TEST_URL, devUrl: 'invalid' })).toThrow(/DATABASE_URL/);
    expect(assertIsolatedTestDatabase({
      testUrl: 'postgresql://127.0.0.1:5434/faltudb_test', devUrl: DEV_URL,
    }).dbName).toBe('faltudb_test');
  });

  it('rejects ambiguous connection targets and unsupported or repeated options', () => {
    for (const suffix of ['?host=other.example', '?dbname=faltudb', '?schema=public&schema=public', '?schema=private', '#ignored']) {
      expect(() => assertIsolatedTestDatabase({ testUrl: TEST_URL + suffix, devUrl: DEV_URL })).toThrow(/TEST_DATABASE_URL/);
    }
    for (const url of ['postgresql:///faltudb_test', 'postgresql://%2Ftmp/faltudb_test', 'postgresql://localhost,other.example/faltudb_test']) {
      expect(() => assertIsolatedTestDatabase({ testUrl: url, devUrl: DEV_URL })).toThrow(/TEST_DATABASE_URL/);
    }
    for (const suffix of ['?dbname=faltudb_test', '?host=other.example', '#ignored']) {
      expect(() => assertIsolatedTestDatabase({ testUrl: TEST_URL, devUrl: DEV_URL + suffix })).toThrow(/DATABASE_URL/);
    }
    expect(assertIsolatedTestDatabase({ testUrl: TEST_URL + '?schema=public', devUrl: DEV_URL + '?schema=public&sslmode=require' }).dbName).toBe('faltudb_test');
  });

  it('rejects production', () => {
    expect(() =>
      assertIsolatedTestDatabase({ testUrl: TEST_URL, devUrl: DEV_URL, nodeEnv: 'production' }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('never leaks credentials in error messages', () => {
    let message = '';
    try {
      assertIsolatedTestDatabase({ testUrl: 'postgresql://faltu:hunter2@localhost:5434/faltudb' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('faltu:');
  });

  it('masks credentials but keeps the target identifiable', () => {
    const masked = maskDatabaseUrl(TEST_URL);
    expect(masked).not.toContain('secret');
    expect(masked).toContain('faltudb_test');
    expect(masked).toContain('localhost:5434');
  });

  it('detects the same database across host/port/name differences', () => {
    expect(isSameDatabase('postgresql://u:p@localhost:5434/db', 'postgresql://u:p@localhost:5434/db')).toBe(true);
    expect(isSameDatabase('postgresql://u:p@localhost:5434/db', 'postgresql://u:p@localhost:5432/db')).toBe(false);
    expect(isSameDatabase('postgresql://u:p@localhost:5434/db', 'postgresql://u:p@localhost:5434/other')).toBe(false);
    expect(isSameDatabase('postgresql://u:p@localhost/db', 'postgresql://u:p@localhost:5432/db')).toBe(true);
  });

  it('throws a typed error', () => {
    expect(() => assertIsolatedTestDatabase({ testUrl: undefined })).toThrow(TestDbGuardError);
  });
});
