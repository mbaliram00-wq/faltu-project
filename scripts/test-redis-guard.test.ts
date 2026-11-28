import { describe, expect, it } from 'vitest';
import { resolveIntegrationRedis } from './test-redis-guard.js';

const GOOD = 'redis://127.0.0.1:6380/0';

describe('integration Redis guard', () => {
  it('requires a dedicated explicit endpoint', () => {
    expect(() => resolveIntegrationRedis(undefined)).toThrow(/TEST_REDIS_URL/);
    expect(resolveIntegrationRedis(GOOD)).toBe(GOOD);
  });

  it('rejects shared and ambiguous endpoints', () => {
    for (const url of [
      'redis://localhost:6379/1',
      'redis://127.0.0.1:6379/0',
      'redis://127.0.0.1:6380/1',
      'redis://127.0.0.1:6380/0?db=1',
      'redis://127.0.0.1:6380/0#x',
      'redis://remote:6380/0',
      'rediss://127.0.0.1:6380/0',
      'redis://secret@127.0.0.1:6380/0',
      'redis://127.0.0.1:6380/0\n',
      'redis://127.0.0.1:65536/0',
    ]) expect(() => resolveIntegrationRedis(url)).toThrow(/TEST_REDIS_URL/);
  });

  it('rejects dev and fallback port collisions even across host aliases', () => {
    expect(() => resolveIntegrationRedis(GOOD, 'redis://localhost:6380/1')).toThrow(/working Redis/);
    expect(() => resolveIntegrationRedis(GOOD, 'redis://localhost:6379', 'redis://other:6380')).toThrow(/working Redis/);
    expect(() => resolveIntegrationRedis(GOOD, 'not-a-url')).toThrow(/working Redis/);
    expect(() => resolveIntegrationRedis(GOOD, 'redis://localhost:6379?port=6380')).toThrow(/working Redis/);
  });
});
