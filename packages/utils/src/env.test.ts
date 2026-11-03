import { describe, it, expect, beforeAll } from 'vitest';

describe('getEnv', () => {
  beforeAll(() => {
    process.env['DATABASE_URL'] = 'postgresql://localhost:5432/test';
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    process.env['OTP_HMAC_SECRET'] = 'a'.repeat(32);
  });

  it('returns defaults for unset optional vars', async () => {
    const { getEnv, getCorsOrigins } = await import('./env.js');
    const env = getEnv();
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.DATABASE_URL).toBe('postgresql://localhost:5432/test');
    const origins = getCorsOrigins(env);
    expect(origins).toContain(env.API_URL);
    expect(origins.some((o) => o.includes('5173'))).toBe(true);
  });

  it('AUTH_DEV_LOGIN and TRUST_PROXY default off', async () => {
    const { getEnv, resetEnvCache } = await import('./env.js');
    resetEnvCache();
    const env = getEnv();
    expect(env.AUTH_DEV_LOGIN).toBe('0');
    expect(env.TRUST_PROXY).toBe('0');
  });

  it('rejects the dev webhook/JWT secrets in production', async () => {
    const { getEnv, resetEnvCache } = await import('./env.js');
    const prev = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    process.env['PAYMENT_WEBHOOK_SECRET'] = 'dev-webhook-secret-change-me';
    resetEnvCache();
    expect(() => getEnv()).toThrow('process.exit'); // boot-time hard fail
    process.env['NODE_ENV'] = prev;
    process.env['PAYMENT_WEBHOOK_SECRET'] = 'dev-webhook-secret-change-me';
    resetEnvCache();
  });

  it('rejects AUTH_DEV_LOGIN=1 outside development', async () => {
    const { getEnv, resetEnvCache } = await import('./env.js');
    const prevNode = process.env['NODE_ENV'];
    const prevAuth = process.env['AUTH_DEV_LOGIN'];
    const prevWebhook = process.env['PAYMENT_WEBHOOK_SECRET'];
    const prevOtp = process.env['OTP_HMAC_SECRET'];
    try {
      process.env['AUTH_DEV_LOGIN'] = '1';
      process.env['PAYMENT_WEBHOOK_SECRET'] = 'p'.repeat(40);
      process.env['OTP_HMAC_SECRET'] = 'j'.repeat(40);
      for (const nodeEnv of ['test', 'production']) {
        process.env['NODE_ENV'] = nodeEnv;
        resetEnvCache();
        expect(() => getEnv()).toThrow('process.exit');
      }
    } finally {
      process.env['NODE_ENV'] = prevNode;
      process.env['AUTH_DEV_LOGIN'] = prevAuth;
      process.env['PAYMENT_WEBHOOK_SECRET'] = prevWebhook;
      process.env['OTP_HMAC_SECRET'] = prevOtp;
      resetEnvCache();
    }
  });
});

