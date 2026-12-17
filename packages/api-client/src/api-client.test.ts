import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './index.js';

describe('createApiClient', () => {
  it('uses assigned-order masked-contact routes and never accepts phone numbers from the client', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ enabled: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({
          maskedNumber: '+914048212136',
          expiresAt: '2026-11-19T12:10:00.000Z',
        }),
      });
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      getToken: () => 'rider-token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.getRiderContactCapability()).resolves.toEqual({ enabled: true });
    await expect(client.createRiderContactSession('order/one')).resolves.toEqual({
      maskedNumber: '+914048212136',
      expiresAt: '2026-11-19T12:10:00.000Z',
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe('https://api.example.test/dispatch/contact-capability');
    expect(fetchImpl.mock.calls[1]?.[0]).toBe('https://api.example.test/dispatch/orders/order%2Fone/contact-session');
    const request = fetchImpl.mock.calls[1]?.[1] as RequestInit;
    expect(request.method).toBe('POST');
    expect(request.body).toBeUndefined();
    expect((request.headers as Record<string, string>).Authorization).toBe('Bearer rider-token');
  });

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

  it('sends the required request-scoped key for post-checkout add-items', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id: 'order-1', totalPaisa: 9000, addedPaisa: 4500 }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.addOrderItems(
      'order-1',
      [{ productId: 'product-1', quantity: 1 }],
      { idempotencyKey: 'add-items-test-0001' },
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/orders/order-1/items',
      expect.objectContaining({ method: 'POST' }),
    );
    const init = fetchImpl.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers['Idempotency-Key']).toBe('add-items-test-0001');
  });

  it('serves the cached body on a 304 (revalidation) instead of failing', async () => {
    const body = JSON.stringify([{ orderId: 'o1', status: 'OFFERED' }]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK', text: async () => body })
      .mockResolvedValueOnce({ ok: false, status: 304, statusText: 'Not Modified', text: async () => '' });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const first = await client.listMyDispatchOffers();
    const second = await client.listMyDispatchOffers();
    expect(first).toEqual([{ orderId: 'o1', status: 'OFFERED' }]);
    expect(second).toEqual(first);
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

  it('anonymous 401 does not signal session death (onUnauthorized skipped)', async () => {
    // Regression: pre-boot requests carry no Authorization header; their 401
    // lands after the stored token loads and must not wipe the live session.
    // The retry still runs so a mid-flight token load heals the request.
    const onUnauthorized = vi.fn();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => null,
      onUnauthorized,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.listOrders()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(2); // original + healing retry
  });

  it('anonymous 401 heals when the token loaded mid-flight', async () => {
    const onUnauthorized = vi.fn();
    let current: string | null = null;
    const fetchImpl = vi.fn().mockImplementation(async (_url: string, init?: { headers: Record<string, string> }) => {
      const authed = Boolean(init?.headers?.Authorization);
      if (!authed) {
        current = 'tok'; // token becomes available after the first attempt
        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          text: async () =>
            JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
        };
      }
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify([{ id: 'o1' }]) };
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => current,
      onUnauthorized,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const orders = await client.listOrders();
    expect(orders).toEqual([{ id: 'o1' }]);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not replay the retired bearer when the session ends during refresh', async () => {
    let current: string | null = 'tok';
    const seen: (string | undefined)[] = [];
    const onUnauthorized = vi.fn(async () => { current = null; });
    const fetchImpl = vi.fn().mockImplementation(async (_url: string, init?: { headers: Record<string, string> }) => {
      seen.push(init?.headers?.Authorization);
      return {
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () =>
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
      };
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => current,
      onUnauthorized,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.listOrders()).rejects.toMatchObject({ status: 401 });
    // The first attempt carried the session bearer; the retry must not replay it.
    expect(seen[0]).toBe('Bearer tok');
    expect(seen[1]).toBeUndefined();
  });

  it('401 with a bearer token signals session death and retries once', async () => {
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      onUnauthorized,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.listOrders()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // original + one retry
  });

  it('loads PSP reconciliation mismatches through the admin finance endpoint', async () => {
    const mismatches = [{ id: 'batch-1', reportDate: '2026-11-01', provider: 'razorpay',
      pspBatchId: 'psp-1', variancePaisa: 2500, status: 'MISMATCH_OVER' }];
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(mismatches),
    });
    const client = createApiClient({ baseUrl: 'http://localhost:3000', getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(client.listFinancialMismatches(50)).resolves.toEqual(mismatches);
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/payouts/mismatches?limit=50',
      expect.objectContaining({ method: 'GET' }));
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

  it('getOpsMetrics + getOpsAlerts hit the admin ops routes with auth', async () => {
    const mockFetch = vi.fn(async (_url: string, init?: { headers: Record<string, string> }) => {
      const url = String(_url);
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify(
            url.endsWith('/ops/metrics')
              ? {
                  activeByStatus: { PICKING: 2 },
                  velocity: { perMinute: 1.4, windowMinutes: 5, sampledAt: '2026-08-22T12:00:00.000Z' },
                  fleet: { availableRiders: 1, poolSize: 2, surgeMultiplier: 1 },
                  topSurgeZones: [{ cell: 'abc', demand: 3, supply: 1, multiplier: 1.5 }],
                }
              : { slaBreaches: [{ orderId: 'o1', status: 'PICKING', storeId: 's1', minutesStuck: 51 }] },
          ),
      };
    });
    const fetchImpl = mockFetch as unknown as typeof fetch;
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl,
    });
    const metrics = await client.getOpsMetrics();
    expect(metrics.activeByStatus).toEqual({ PICKING: 2 });
    expect(metrics.fleet!.surgeMultiplier).toBe(1);
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/ops/metrics', expect.anything());
    const alerts = await client.getOpsAlerts();
    expect(alerts.slaBreaches[0]!.minutesStuck).toBe(51);
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/ops/alerts', expect.anything());
    const init = mockFetch.mock.calls[0]![1] as { headers: Record<string, string> };
    expect(init.headers.Authorization).toBe('Bearer tok');
  });

  it('listMySettlements + listStoreRatings hit the self/partner routes', async () => {
    const mockFetch = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify(
          String(_url).includes('/payouts/settlements')
            ? [
                {
                  id: 's1',
                  payeeId: 'p1',
                  payeeType: 'partner',
                  week: '2026-W41',
                  grossPaisa: 100000,
                  deductionsPaisa: 15000,
                  netPaisa: 85000,
                  status: 'READY',
                  orderCount: 2,
                  orderIds: null,
                  payout: {
                    id: 'pay1',
                    amountPaisa: 85000,
                    method: 'bank',
                    status: 'PROCESSING',
                    gatewayPayoutId: 'provider-ref-1',
                    createdAt: '2026-10-12T01:00:00.000Z',
                    processedAt: null,
                  },
                  createdAt: '2026-10-12T00:00:00.000Z',
                  updatedAt: '2026-10-12T00:00:00.000Z',
                },
              ]
            : {
                storeId: '11111111-1111-4111-8111-111111111111',
                rating: { average: 4.5, count: 2 },
                items: [
                  { orderId: 'o1', stars: 5, comment: 'Great', createdAt: '2026-10-11T00:00:00.000Z' },
                ],
              },
        ),
    }));
    const fetchImpl = mockFetch as unknown as typeof fetch;
    const client = createApiClient({ baseUrl: 'http://localhost:3000', getToken: () => 'tok', fetchImpl });
    const settlements = await client.listMySettlements(5);
    expect(settlements[0]!.netPaisa).toBe(85000);
    expect(settlements[0]!.orderCount).toBe(2);
    expect(settlements[0]!.orderIds).toBeNull();
    expect(settlements[0]!.payout).toMatchObject({ status: 'PROCESSING', gatewayPayoutId: 'provider-ref-1' });
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/payouts/settlements?limit=5',
      expect.anything(),
    );
    const ratings = await client.listStoreRatings('11111111-1111-4111-8111-111111111111', 10);
    expect(ratings.rating?.average).toBe(4.5);
    expect(ratings.items[0]!.stars).toBe(5);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/stores/11111111-1111-4111-8111-111111111111/ratings?limit=10',
      expect.anything(),
    );
  });

  it('getStoreReport hits the Owner\'s Hub route with the day window', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          storeId: 's1',
          windowDays: 7,
          today: { salesPaisa: 1000, orders: 1, cancelled: 0 },
          window: { salesPaisa: 9000, orders: 3, cancelled: 1 },
          prevWindow: { salesPaisa: 8000, orders: 2 },
          byHour: Array.from({ length: 24 }, (_, i) => (i === 12 ? 1000 : 0)),
        }),
    }));
    const fetchImpl = mockFetch as unknown as typeof fetch;
    const client = createApiClient({ baseUrl: 'http://localhost:3000', getToken: () => 'tok', fetchImpl });
    const report = await client.getStoreReport('s1', 7);
    expect(report.window.orders).toBe(3);
    expect(report.byHour[12]).toBe(1000);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/stores/s1/report?days=7',
      expect.anything(),
    );
    await client.getStoreReport('s1');
    expect(fetchImpl).toHaveBeenLastCalledWith(
      'http://localhost:3000/stores/s1/report?days=7',
      expect.anything(),
    );
  });

  it('patchProduct passes listed; listStoreProducts passes includeUnlisted', async () => {
    const mockFetch = vi.fn(async (_url: string, init?: { method?: string }) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify(
          init?.method === 'PATCH'
            ? { id: 'p1', storeId: 's1', name: 'Dosa', pricePaisa: 9900, listed: false }
            : [],
        ),
    }));
    const fetchImpl = mockFetch as unknown as typeof fetch;
    const client = createApiClient({ baseUrl: 'http://localhost:3000', getToken: () => 'tok', fetchImpl });
    const product = await client.patchProduct('p1', { listed: false });
    expect(product.listed).toBe(false);
    expect(mockFetch.mock.calls[0]![1]).toEqual(
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ listed: false }) }),
    );
    await client.listStoreProducts('s1', { includeUnlisted: true });
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/stores/s1/products?includeUnlisted=true',
      expect.anything(),
    );
  });
  it('records the selected COD tender and supports exact receipt lookup', async () => {
    const orderId = '11111111-1111-4111-8111-111111111111';
    const key = 'cod:attempt_0001';
    const createdAt = '2026-11-01T10:00:00.000Z';
    const mockFetch = vi.fn(async (url: string, _init?: { method?: string; headers?: Record<string, string>; body?: string }) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify(
        url.includes('/collections/')
          ? { amountPaisa: 400, method: 'UPI', createdAt }
          : { orderId, paymentMethod: 'COD', duePaisa: 1000, collectedPaisa: 400, outstandingPaisa: 600, status: 'PARTIAL' },
      ),
    }));
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const receipt = await client.getOrderCodCollectionAttempt(orderId, key);
    expect(receipt).toEqual({ amountPaisa: 400, method: 'UPI', createdAt });
    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/orders/${orderId}/cod/collections/cod%3Aattempt_0001`,
      expect.objectContaining({ method: 'GET' }),
    );

    await client.collectOrderCod(orderId, 400, { idempotencyKey: key, method: 'UPI' });
    const init = mockFetch.mock.calls[1]?.[1] as unknown as { headers: Record<string, string>; body: string };
    expect(init.headers['Idempotency-Key']).toBe(key);
    expect(JSON.parse(init.body)).toEqual({ amountPaisa: 400, method: 'UPI' });
  });


  it('unwraps the supplier replenishment envelope and preserves receipt balances', async () => {
    const item = {
      id: 'request-1',
      storeId: 'store-1',
      productId: 'product-1',
      quantity: 10,
      receivedQuantity: 3,
      pendingQuantity: 2,
      remainingQuantity: 5,
      pendingReceipts: [{ id: 'receipt-pending-1', quantity: 2, coldChain: false }],
      status: 'OPEN',
      createdAt: '2026-11-04T00:00:00.000Z',
    };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ replenishments: [item] }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const requests = await client.listReplenishments({ storeId: 'store-1', status: 'OPEN' });
    expect(requests).toEqual([item]);
    expect(requests[0]?.remainingQuantity).toBe(5);
    expect(requests[0]?.pendingReceipts[0]?.id).toBe('receipt-pending-1');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/supplier/replenishments?storeId=store-1&status=OPEN',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('posts the stable supplier receiptId in the receipt body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      statusText: 'Created',
      text: async () => JSON.stringify({
        receipt: {
          id: 'receipt-1',
          requestId: 'request-1',
          storeId: 'store-1',
          productId: 'product-1',
          quantity: 2,
          coldChain: false,
          receivedAt: '2026-11-04T00:00:00.000Z',
        },
      }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.receiveReplenishment({
      requestId: 'request-1',
      quantity: 2,
      receiptId: 'receipt-stable-0001',
    });
    const init = fetchImpl.mock.calls[0]?.[1] as { method: string; body: string };
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      requestId: 'request-1',
      quantity: 2,
      receiptId: 'receipt-stable-0001',
    });
  });

});


describe('payment refund request contract', () => {
  const makeClient = () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id: 'payment-1', status: 'REFUNDED' }),
    });
    return {
      fetchImpl,
      client: createApiClient({
        baseUrl: 'http://localhost:3000',
        getToken: () => 'tok',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    };
  };

  it('sends the linked support case id when provided', async () => {
    const { client, fetchImpl } = makeClient();
    await client.refundPayment('payment-1', { caseId: '00000000-0000-4000-8000-000000000123' });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/payments/payment-1/refund');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ caseId: '00000000-0000-4000-8000-000000000123' });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('keeps existing admin refund calls body-less when no case is supplied', async () => {
    const { client, fetchImpl } = makeClient();
    await client.refundPayment('payment-1');

    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
  });
});

describe('support case order filter contract', () => {
  it('requests support cases for the selected order', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify([]),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.listSupportCases({ orderId: 'order-1', limit: 200 });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/support?limit=200&orderId=order-1',
    );
  });
});

describe('support cancellation refund case contract', () => {
  it('includes the linked case id in POST /orders/:id/cancel', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id: 'order-1', status: 'REFUNDED' }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.cancelOrder('order-1', {
      reason: 'Support requested cancellation',
      caseId: '00000000-0000-4000-8000-000000000123',
    });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/orders/order-1/cancel');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      reason: 'Support requested cancellation',
      caseId: '00000000-0000-4000-8000-000000000123',
    });
  });

});

describe('rider location telemetry contract', () => {
  it('sends capture time and accuracy while preserving the optional vehicle type', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          riderId: 'r1',
          lat: 26.7,
          lng: 85.1,
          accuracy: 18.5,
          updatedAt: '2026-10-31T03:00:01.000Z',
        }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.updateDispatchLocation(26.7, 85.1, 'scooter', {
      at: '2026-10-31T03:00:00.000Z',
      accuracy: 18.5,
    });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/dispatch/location');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      lat: 26.7,
      lng: 85.1,
      vehicleType: 'scooter',
      at: '2026-10-31T03:00:00.000Z',
      accuracy: 18.5,
    });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('keeps legacy coordinate-only callers backward compatible', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ riderId: 'r1', lat: 26.7, lng: 85.1, updatedAt: '2026-10-31T03:00:01.000Z' }),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.updateDispatchLocation(26.7, 85.1);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({ lat: 26.7, lng: 85.1 });
  });
});


describe('admin moderation queue API contract', () => {
  it('requests the selected moderation status and parses the metadata rows', async () => {
    const rows = [{
      id: 'review-1',
      contentId: 'content-1',
      contentType: 'REVIEW',
      priority: 'P2',
      status: 'ESCALATED',
      rule: 'spam_pattern',
      reasons: ['Repeated promotional text'],
      reviewedBy: null,
      escalatedAt: '2026-11-13T09:00:00.000Z',
      createdAt: '2026-11-12T09:00:00.000Z',
    }];
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify(rows),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'admin-token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.listModerationQueue('ESCALATED')).resolves.toEqual(rows);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/moderation/queue?status=ESCALATED');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer admin-token');
  });

  it('omits the filter when requesting the default queue', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify([]),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.listModerationQueue();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('http://localhost:3000/moderation/queue');
  });

  it('requests an authenticated store order keyset page with an opaque cursor', async () => {
    const page = {
      items: [{ id: 'order-1', status: 'PICKING' }],
      nextCursor: 'order-1',
      hasMore: true,
    };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify(page),
    });
    const client = createApiClient({
      baseUrl: 'http://localhost:3000',
      getToken: () => 'partner-token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.listStoreOrderPage({ limit: 200, cursor: 'order-1' })).resolves.toEqual(page);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/orders?pagination=cursor&limit=200&cursor=order-1');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer partner-token');
  });
});
