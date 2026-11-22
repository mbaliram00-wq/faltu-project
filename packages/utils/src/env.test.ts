import { readFileSync } from 'node:fs';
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

  it('includes every assigned local web workspace in default CORS origins', async () => {
    const { getEnv, getCorsOrigins, resetEnvCache } = await import('./env.js');
    const previous = process.env['CORS_ORIGINS'];
    try {
      delete process.env['CORS_ORIGINS'];
      resetEnvCache();
      const origins = getCorsOrigins(getEnv());
      for (const port of [5173, 5174, 5175, 5176, 5177, 5178, 5180, 5181, 5182]) {
        expect(origins).toContain(`http://localhost:${port}`);
        expect(origins).toContain(`http://127.0.0.1:${port}`);
      }
    } finally {
      if (previous === undefined) delete process.env['CORS_ORIGINS'];
      else process.env['CORS_ORIGINS'] = previous;
      resetEnvCache();
    }
  });

  it('parses every assigned local web workspace origin from .env.example', async () => {
    const { getEnv, getCorsOrigins, resetEnvCache } = await import('./env.js');
    const envExample = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    const corsSetting = envExample.split('\n').find((line) => line.startsWith('CORS_ORIGINS='));
    if (!corsSetting) throw new Error('.env.example is missing CORS_ORIGINS');
    const previous = process.env['CORS_ORIGINS'];
    try {
      process.env['CORS_ORIGINS'] = corsSetting.slice('CORS_ORIGINS='.length);
      resetEnvCache();
      const origins = getCorsOrigins(getEnv());
      for (const port of [5173, 5174, 5175, 5176, 5177, 5178, 5180, 5181, 5182]) {
        expect(origins).toContain(`http://localhost:${port}`);
        expect(origins).toContain(`http://127.0.0.1:${port}`);
      }
    } finally {
      if (previous === undefined) delete process.env['CORS_ORIGINS'];
      else process.env['CORS_ORIGINS'] = previous;
      resetEnvCache();
    }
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

describe('production environment safety', () => {
  const productionDefaults = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://faltu:DbProd8K4sN7vP3mR9xT2cW6aH5qL1zB@postgres:5432/faltu?schema=public&sslmode=require',
    REDIS_URL: 'rediss://:RedisProd8K4sN7vP3mR9xT2cW6aH5qL1zB@redis-state:6379',
    REDIS_FALLBACK_URL: 'rediss://:FallbackRedisProd8K4sN7vP3mR9xT2cW6aH5qL1zB@redis-fallback:6379',
    RATE_LIMIT_MAX: '200',
    OTP_HMAC_SECRET: 'OtpProd8K4sN7vP3mR9xT2cW6aH5qL1zB_random_secret',
    PAYMENT_WEBHOOK_SECRET: 'PaymentProd8K4sN7vP3mR9xT2cW6aH5qL1zB_random_secret',
    AUTH_DEV_LOGIN: '0',
    RIDER_MASKED_CALL_ENABLED: '0',
    RIDER_MASKED_CALL_PRIVACY_APPROVED: '0',
    API_URL: 'https://api.faltu.app',
    CORS_ORIGINS: 'https://faltu.app,https://admin.faltu.app',
  };

  async function withProductionEnv(overrides: Record<string, string>, run: (getEnv: () => unknown) => void) {
    const keys = new Set([...Object.keys(productionDefaults), ...Object.keys(overrides)]);
    const previous = new Map([...keys].map((key) => [key, process.env[key]]));
    for (const [key, value] of Object.entries({ ...productionDefaults, ...overrides })) process.env[key] = value;
    const { getEnv, resetEnvCache } = await import('./env.js');
    resetEnvCache();
    try {
      run(getEnv);
    } finally {
      for (const key of keys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetEnvCache();
    }
  }

  it('accepts explicit production-safe database, Redis, secret and HTTPS settings', async () => {
    await withProductionEnv({}, (getEnv) => expect(getEnv()).toMatchObject({ NODE_ENV: 'production', AUTH_DEV_LOGIN: '0' }));
  });

  it('rejects production PostgreSQL URLs without TLS enforcement', async () => {
    await withProductionEnv({ DATABASE_URL: 'postgresql://faltu:DbProd8K4sN7vP3mR9xT2cW6aH5qL1zB@postgres:5432/faltu?schema=public' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects production limiter values that activate test scaling', async () => {
    await withProductionEnv({ RATE_LIMIT_MAX: '100000' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects production database loopback aliases', async () => {
    await withProductionEnv({ DATABASE_URL: 'postgresql://faltu:DbProd8K4sN7vP3mR9xT2cW6aH5qL1zB@127.0.0.2:5432/faltu?sslmode=require' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects plaintext fallback Redis', async () => {
    await withProductionEnv({ REDIS_FALLBACK_URL: 'redis://:FallbackRedisProd8K4sN7vP3mR9xT2cW6aH5qL1zB@redis-fallback:6379' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects low-diversity production secrets', async () => {
    await withProductionEnv({ OTP_HMAC_SECRET: 'a'.repeat(64) }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects the committed development database password', async () => {
    await withProductionEnv({ DATABASE_URL: 'postgresql://faltu:werpassword@postgres:5432/faltu' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects plaintext or weakly protected production Redis', async () => {
    await withProductionEnv({ REDIS_URL: 'redis://:RedisProd8K4sN7vP3mR9xT2cW6aH5qL1zB@redis-state:6379' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects a fallback Redis URL that reuses the primary Redis password', async () => {
    await withProductionEnv({
      REDIS_FALLBACK_URL: 'rediss://:RedisProd8K4sN7vP3mR9xT2cW6aH5qL1zB@redis-fallback:6379',
    }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects placeholder Razorpay key identifiers and provider secrets', async () => {
    await withProductionEnv({
      RAZORPAY_KEY_ID: '<your-razorpay-key-id>',
      RAZORPAY_KEY_SECRET: '<your-razorpay-key-secret>',
      RAZORPAY_WEBHOOK_SECRET: 'RazorpayWebhook8K4sN7vP3mR9xT2cW6aH5qL1zB_random',
    }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('accepts a configured provider-issued Razorpay key pair without imposing the HMAC-key length rule', async () => {
    await withProductionEnv({
      RAZORPAY_KEY_ID: 'rzp_live_1234567890',
      RAZORPAY_KEY_SECRET: 's3cr3tKey890AbCdEf12',
      RAZORPAY_WEBHOOK_SECRET: 'RazorpayWebhook8K4sN7vP3mR9xT2cW6aH5qL1zB_random',
    }, (getEnv) => {
      expect(getEnv()).toMatchObject({ NODE_ENV: 'production' });
    });
  });

  it('keeps masked rider calling disabled by default', async () => {
    await withProductionEnv({}, (getEnv) => {
      expect(getEnv()).toMatchObject({ RIDER_MASKED_CALL_ENABLED: '0' });
    });
  });

  it('rejects enabling masked rider calls without the approved provider setup', async () => {
    await withProductionEnv({ RIDER_MASKED_CALL_ENABLED: '1' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('requires explicit privacy approval even when Exotel credentials are complete', async () => {
    await withProductionEnv({
      RIDER_MASKED_CALL_ENABLED: '1',
      EXOTEL_LEADASSIST_TENANT_ID: 'tenant-123',
      EXOTEL_LEADASSIST_ACCOUNT_SID: 'account-123',
      EXOTEL_LEADASSIST_TOKEN: 'ExotelLeadAssistToken_2026_12_345',
      EXOTEL_LEADASSIST_DURATION_SEC: '600',
    }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('accepts an explicitly configured Lead Assist account and an approved TTL', async () => {
    await withProductionEnv({
      RIDER_MASKED_CALL_ENABLED: '1',
      RIDER_MASKED_CALL_PRIVACY_APPROVED: '1',
      EXOTEL_LEADASSIST_TENANT_ID: 'tenant-123',
      EXOTEL_LEADASSIST_ACCOUNT_SID: 'account-123',
      EXOTEL_LEADASSIST_TOKEN: 'ExotelLeadAssistToken_2026_12_345',
      EXOTEL_LEADASSIST_DURATION_SEC: '600',
    }, (getEnv) => {
      expect(getEnv()).toMatchObject({ RIDER_MASKED_CALL_ENABLED: '1', EXOTEL_LEADASSIST_DURATION_SEC: 600 });
    });
  });

  it('rejects weak or placeholder Lead Assist tokens and missing TTL', async () => {
    await withProductionEnv({
      RIDER_MASKED_CALL_ENABLED: '1',
      RIDER_MASKED_CALL_PRIVACY_APPROVED: '1',
      EXOTEL_LEADASSIST_TENANT_ID: 'tenant-123',
      EXOTEL_LEADASSIST_ACCOUNT_SID: 'account-123',
      EXOTEL_LEADASSIST_TOKEN: 'placeholder',
      EXOTEL_LEADASSIST_DURATION_SEC: '600',
    }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
    await withProductionEnv({
      RIDER_MASKED_CALL_ENABLED: '1',
      RIDER_MASKED_CALL_PRIVACY_APPROVED: '1',
      EXOTEL_LEADASSIST_TENANT_ID: 'tenant-123',
      EXOTEL_LEADASSIST_ACCOUNT_SID: 'account-123',
      EXOTEL_LEADASSIST_TOKEN: 'ExotelLeadAssistToken_2026_12_345',
    }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });

  it('rejects development webhook secrets and non-HTTPS public origins', async () => {
    await withProductionEnv({ PAYMENT_WEBHOOK_SECRET: 'dev-webhook-secret-change-me', CORS_ORIGINS: 'http://faltu.app' }, (getEnv) => {
      expect(() => getEnv()).toThrow('process.exit');
    });
  });
});
