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
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const health = await client.health();
    expect(health.status).toBe('ok');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/health',
      expect.objectContaining({ method: 'GET' }),
    );
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers.Authorization).toBeUndefined();
  });

  it('attaches Bearer token and maps errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000/',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.listOrders()).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(fetchImpl.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok' }),
      }),
    );
    await expect(client.listOrders()).rejects.toBeInstanceOf(ApiError);
  });

  it('createPaymentCheckout sends orderId only by default', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () =>
        JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.createPaymentCheckout('o1');
    const init = fetchImpl.mock.calls[0]?.[1] as { body: string };
    expect(JSON.parse(init.body)).toEqual({ orderId: 'o1' });
  });

  it('createPaymentCheckout sends Idempotency-Key header when key given', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () =>
        JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.createPaymentCheckout('o1', { idempotencyKey: 'checkout_o1' });
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string>; body?: string };
    expect(init.headers['Idempotency-Key']).toBe('checkout_o1');
    expect(JSON.parse(init.body ?? '')).toEqual({ orderId: 'o1' });
  });

  it('createPaymentCheckout omits Idempotency-Key header when key not given', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () =>
        JSON.stringify({ id: 'p1', orderId: 'o1', amountPaisa: 100, status: 'PENDING' }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.createPaymentCheckout('o1', { amountPaisa: 100 });
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers['Idempotency-Key']).toBeUndefined();
  });

  it('createOrder sends Idempotency-Key header when key given', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () =>
        JSON.stringify({ id: 'o1', userId: 'u1', storeId: 's1', status: 'CREATED', totalPaisa: 100 }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.createOrder(
      { storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] },
      { idempotencyKey: 'order_s1_p1:1' },
    );
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string>; body?: string };
    expect(init.headers['Idempotency-Key']).toBe('order_s1_p1:1');
    expect(JSON.parse(init.body ?? '')).toEqual({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] });
  });

  it('createOrder omits Idempotency-Key header when key not given', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () =>
        JSON.stringify({ id: 'o1', userId: 'u1', storeId: 's1', status: 'CREATED', totalPaisa: 100 }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.createOrder({ storeId: 's1', items: [{ productId: 'p1', quantity: 1 }] });
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers['Idempotency-Key']).toBeUndefined();
  });
});
