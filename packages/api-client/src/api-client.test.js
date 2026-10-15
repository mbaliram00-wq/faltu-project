import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './index.js';
describe('createApiClient', () => {
    it('GET /health without auth header', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            statusText: 'OK',
            text: async () => JSON.stringify({ status: 'ok' }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            fetchImpl: fetchImpl,
        });
        const health = await client.health();
        expect(health.status).toBe('ok');
        expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/health', expect.objectContaining({ method: 'GET' }));
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(init.headers.Authorization).toBeUndefined();
    });
    it('attaches Bearer token and maps errors', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000/',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await expect(client.listOrders()).rejects.toMatchObject({
            name: 'ApiError',
            status: 401,
            code: 'UNAUTHORIZED',
        });
        expect(fetchImpl.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
            headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
        }));
        await expect(client.listOrders()).rejects.toBeInstanceOf(ApiError);
    });
    it('anonymous 401 does not signal session death (onUnauthorized skipped)', async () => {
        // Regression: pre-boot requests carry no Authorization header; their 401
        // lands after the stored token loads and must not wipe the live session.
        // The retry still runs so a mid-flight token load heals the request.
        const onUnauthorized = vi.fn();
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => null,
            onUnauthorized,
            fetchImpl: fetchImpl,
        });
        await expect(client.listOrders()).rejects.toMatchObject({ status: 401 });
        expect(onUnauthorized).not.toHaveBeenCalled();
        expect(fetchImpl).toHaveBeenCalledTimes(2); // original + healing retry
    });
    it('anonymous 401 heals when the token loaded mid-flight', async () => {
        const onUnauthorized = vi.fn();
        let current = null;
        const fetchImpl = vi.fn().mockImplementation(async (_url, init) => {
            const authed = Boolean(init?.headers?.Authorization);
            if (!authed) {
                current = 'tok'; // token becomes available after the first attempt
                return {
                    ok: false,
                    status: 401,
                    statusText: 'Unauthorized',
                    text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
                };
            }
            return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify([{ id: 'o1' }]) };
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => current,
            onUnauthorized,
            fetchImpl: fetchImpl,
        });
        const orders = await client.listOrders();
        expect(orders).toEqual([{ id: 'o1' }]);
        expect(onUnauthorized).not.toHaveBeenCalled();
    });
    it('401 with a bearer token signals session death and retries once', async () => {
        const onUnauthorized = vi.fn().mockResolvedValue(undefined);
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            onUnauthorized,
            fetchImpl: fetchImpl,
        });
        await expect(client.listOrders()).rejects.toMatchObject({ status: 401 });
        expect(onUnauthorized).toHaveBeenCalledTimes(1);
        expect(fetchImpl).toHaveBeenCalledTimes(2); // original + one retry
    });
    it('createPaymentCheckout sends orderId only by default', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            statusText: 'Created',
            text: async () => JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await client.createPaymentCheckout('o1');
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(JSON.parse(init.body)).toEqual({ orderId: 'o1' });
    });
    it('createPaymentCheckout sends Idempotency-Key header when key given', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            statusText: 'Created',
            text: async () => JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await client.createPaymentCheckout('o1', { idempotencyKey: 'checkout_o1' });
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(init.headers['Idempotency-Key']).toBe('checkout_o1');
        expect(JSON.parse(init.body ?? '')).toEqual({ orderId: 'o1' });
    });
    it('createPaymentCheckout omits Idempotency-Key header when key not given', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            statusText: 'Created',
            text: async () => JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await client.createPaymentCheckout('o1', { amountPaisa: 100 });
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(init.headers['Idempotency-Key']).toBeUndefined();
    });
    it('createOrder sends Idempotency-Key header when key given', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            statusText: 'Created',
            text: async () => JSON.stringify({ id: 'o1', userId: 'u1', storeId: 's1', status: 'CREATED', totalPaisa: 100 }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await client.createOrder({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] }, { idempotencyKey: 'order_s1_p1:1' });
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(init.headers['Idempotency-Key']).toBe('order_s1_p1:1');
        expect(JSON.parse(init.body ?? '')).toEqual({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] });
    });
    it('createOrder omits Idempotency-Key header when key not given', async () => {
        const fetchImpl = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            statusText: 'Created',
            text: async () => JSON.stringify({ id: 'o1', userId: 'u1', storeId: 's1', status: 'CREATED', totalPaisa: 100 }),
        });
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl: fetchImpl,
        });
        await client.createOrder({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] });
        const init = fetchImpl.mock.calls[0]?.[1];
        expect(init.headers['Idempotency-Key']).toBeUndefined();
    });
    it('getOpsMetrics + getOpsAlerts hit the admin ops routes with auth', async () => {
        const mockFetch = vi.fn(async (_url, init) => {
            const url = String(_url);
            return {
                ok: true,
                status: 200,
                statusText: 'OK',
                text: async () => JSON.stringify(url.endsWith('/ops/metrics')
                    ? {
                        activeByStatus: { PICKING: 2 },
                        velocity: { perMinute: 1.4, windowMinutes: 5, sampledAt: '2026-08-22T12:00:00.000Z' },
                        fleet: { availableRiders: 1, poolSize: 2, surgeMultiplier: 1 },
                        topSurgeZones: [{ cell: 'abc', demand: 3, supply: 1, multiplier: 1.5 }],
                    }
                    : { slaBreaches: [{ orderId: 'o1', status: 'PICKING', storeId: 's1', minutesStuck: 51 }] }),
            };
        });
        const fetchImpl = mockFetch;
        const client = createApiClient({
            baseUrl: 'http://localhost:3000',
            getToken: () => 'tok',
            fetchImpl,
        });
        const metrics = await client.getOpsMetrics();
        expect(metrics.activeByStatus).toEqual({ PICKING: 2 });
        expect(metrics.fleet.surgeMultiplier).toBe(1);
        expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/ops/metrics', expect.anything());
        const alerts = await client.getOpsAlerts();
        expect(alerts.slaBreaches[0].minutesStuck).toBe(51);
        expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/ops/alerts', expect.anything());
        const init = mockFetch.mock.calls[0][1];
        expect(init.headers.Authorization).toBe('Bearer tok');
    });
});
//# sourceMappingURL=api-client.test.js.map