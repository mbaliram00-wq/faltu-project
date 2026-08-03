import { describe, it, expect, beforeAll } from 'vitest';

describe('getEnv', () => {
  beforeAll(() => {
    process.env['DATABASE_URL'] = 'postgresql://localhost:5432/test';
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    process.env['JWT_SECRET'] = 'a'.repeat(32);
  });

  it('returns defaults for unset optional vars', async () => {
    const { getEnv, getCorsOrigins } = await import('./env.js');
    const env = getEnv();
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.DATABASE_URL).toBe('postgresql://localhost:5432/test');
    expect(env.ENABLE_PROTOTYPES).toBe(false);
    const origins = getCorsOrigins(env);
    expect(origins).toContain(env.API_URL);
    expect(origins.some((o) => o.includes('5173'))).toBe(true);
  });
});

