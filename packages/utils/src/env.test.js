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
    it('accepts explicit production secrets', async () => {
        const { getEnv, resetEnvCache } = await import('./env.js');
        const prevNode = process.env['NODE_ENV'];
        const prevHook = process.env['PAYMENT_WEBHOOK_SECRET'];
        const prevJwt = process.env['JWT_SECRET'];
        process.env['NODE_ENV'] = 'production';
        process.env['PAYMENT_WEBHOOK_SECRET'] = 'p'.repeat(40);
        process.env['JWT_SECRET'] = 'j'.repeat(40);
        resetEnvCache();
        const env = getEnv();
        expect(env.PAYMENT_WEBHOOK_SECRET).toBe('p'.repeat(40));
        process.env['NODE_ENV'] = prevNode;
        process.env['PAYMENT_WEBHOOK_SECRET'] = prevHook;
        process.env['JWT_SECRET'] = prevJwt;
        resetEnvCache();
    });
});
//# sourceMappingURL=env.test.js.map