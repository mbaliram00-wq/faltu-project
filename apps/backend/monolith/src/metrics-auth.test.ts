import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Response } from 'express';
import { readMetricsToken, tokenMatches, metricsAuthMiddleware } from './metrics-auth.js';

function req(headers: Record<string, string>) {
  return { headers: { ...headers } } as unknown as Parameters<
    ReturnType<typeof metricsAuthMiddleware>
  >[0];
}

const res = {} as Response;
const next = () => {};

describe('metrics auth', () => {
  it('reads the token from the env first', () => {
    expect(readMetricsToken({ METRICS_TOKEN: 'from-env' })).toBe('from-env');
  });

  it('falls back to the protected file and trims it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faltu-metrics-'));
    const file = join(dir, 'metrics-token');
    writeFileSync(file, '  file-token\n');
    expect(readMetricsToken({ METRICS_TOKEN_FILE: file })).toBe('file-token');
  });

  it('is undefined when neither is set or the file is missing (admin auth only)', () => {
    expect(readMetricsToken({})).toBeUndefined();
    expect(readMetricsToken({ METRICS_TOKEN_FILE: '/nope/not-here' })).toBeUndefined();
  });

  it('compares tokens without leaking length or content', () => {
    expect(tokenMatches('abc', 'abc')).toBe(true);
    expect(tokenMatches('abc', 'abd')).toBe(false);
    expect(tokenMatches('abc', 'abcd')).toBe(false);
    expect(tokenMatches(undefined, 'abc')).toBe(false);
  });

  it('moves a matching bearer credential to x-metrics-token', () => {
    const middleware = metricsAuthMiddleware('secret');
    const r = req({ authorization: 'Bearer secret' });
    middleware(r, res, next);
    expect(r.headers['x-metrics-token']).toBe('secret');
    expect(r.headers.authorization).toBeUndefined();
  });

  it('leaves a non-matching bearer untouched (JWT path stays intact)', () => {
    const middleware = metricsAuthMiddleware('secret');
    const r = req({ authorization: 'Bearer some.jwt.value' });
    middleware(r, res, next);
    expect(r.headers.authorization).toBe('Bearer some.jwt.value');
    expect(r.headers['x-metrics-token']).toBeUndefined();
  });

  it('is a no-op when no credential is configured', () => {
    const middleware = metricsAuthMiddleware(undefined);
    const r = req({ authorization: 'Bearer whatever' });
    middleware(r, res, next);
    expect(r.headers.authorization).toBe('Bearer whatever');
  });
});
