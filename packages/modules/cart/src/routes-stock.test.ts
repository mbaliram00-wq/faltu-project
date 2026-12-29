import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { createCartRoutes, type CartRouteDeps } from './routes.js';
import { configureCartKv, _resetCartsForTests } from './store.js';

const storeId = '22222222-2222-4222-8222-222222222222';
const productId = '33333333-3333-4333-8333-333333333333';
const line = { storeId, productId, quantity: 1 };
const options = { citySlug: 'patna', lat: 25.6, lng: 85.1, paymentMethod: 'COD' };

function memory() {
  const data = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => { data.set(key, value); }),
    del: async (key: string) => { data.delete(key); },
    async setNx(key: string, value: string) {
      if (data.has(key)) return false;
      data.set(key, value);
      return true;
    },
    async compareAndDelete(key: string, expected: string) {
      return data.get(key) === expected && data.delete(key);
    },
  };
}

// Exercise the actual router, validators, cart service and quote lifecycle.
// Supply a synthetic authenticated request without binding an HTTP port.
function mounted(deps: CartRouteDeps) {
  const router = createCartRoutes(deps);
  return (method: string, url: string, body: object = {}, buyer = 'alice', query: object = {}) =>
    new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      let status = 200;
      const req = { method, url, body, headers: {}, query, user: { sub: buyer, role: 'buyer' } };
      const res = {
        status(code: number) { status = code; return this; },
        setHeader: vi.fn(),
        json(value: unknown) { resolve({ status, body: value }); },
      };
      router(req as unknown as Request, res as unknown as Response,
        (err) => reject(err ?? new Error('No matching route')));
    });
}

function fixtures() {
  const idempotencyKv = memory();
  const checkoutQuoteKv = memory();
  return {
    idempotencyKv, checkoutQuoteKv,
    createOrder: vi.fn(async () => ({ id: 'order-1', status: 'CREATED', totalPaisa: 4_500 })),
    claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim' })),
    releaseCheckoutOrder: vi.fn(async () => undefined),
    quoteOrderPricing: vi.fn(async () => ({
      items: [{ productId, quantity: 1, customizations: [], unitPricePaisa: 4_500 }],
      subtotalPaisa: 4_500, appliedDeliveryFeePaisa: 0, tipPaisa: 0,
      discountPaisa: 0, totalPaisa: 4_500, pricingFingerprint: 'v1', resumeScheduledStore: false,
    })),
    assertRestaurantSellable: vi.fn(async () => undefined),
    ensureBuyerHold: vi.fn(async () => true),
    releaseSoftStock: vi.fn(async () => true),
  };
}

describe('cart routes with the real service', () => {
  beforeEach(() => {
    _resetCartsForTests();
    configureCartKv(memory());
  });

  it('builds includeStock from the same snapshot if another device switches stores', async () => {
    const kv = memory();
    configureCartKv(kv);
    const snapshot = { userId: 'alice', storeId, items: [{ productId, quantity: 1 }], updatedAt: 'now' };
    kv.get.mockResolvedValueOnce(JSON.stringify(snapshot))
      .mockResolvedValueOnce(JSON.stringify({ ...snapshot, storeId: 'different' }));
    const request = mounted({ getAvailableForCart: async () => ({ [productId]: 1 }) });
    const response = await request('GET', '/', {}, 'alice', { includeStock: 'true' });
    expect(response.body).toMatchObject({ storeId, stock: { storeId, ok: true } });
    expect(kv.get).toHaveBeenCalledTimes(1);
  });

  it.each(['/items/' + productId, '/'])('DELETE %s releases the original buyer’s grocery hold', async path => {
    const deps = fixtures();
    const release = vi.fn(async () => true);
    const prepareBuyerHoldRelease = vi.fn(async () => release);
    const request = mounted({ ...deps, prepareBuyerHoldRelease });
    await request('POST', '/items', line);
    expect(deps.ensureBuyerHold).toHaveBeenCalledWith(storeId, productId, 'alice', 1);
    await request('DELETE', path);
    expect(prepareBuyerHoldRelease).toHaveBeenCalledWith(storeId, [{ productId, quantity: 1 }], 'alice');
    expect(release).toHaveBeenCalledOnce();
    expect(deps.releaseSoftStock).not.toHaveBeenCalled();
  });

  it.each([true, false])('returns the committed order after the final cache read fails, menu=%s', async menu => {
    const deps = fixtures();
    let holder: string | undefined;
    const request = mounted({
      ...deps, isMenuStore: async () => menu,
      getAvailableForCart: async (_store, _ids, buyer) => {
        if (menu) throw new Error('unexpected grocery read');
        return { [productId]: !holder || holder === buyer ? 1 : 0 };
      },
      ensureBuyerHold: async (outlet, sku, buyer, target) => {
        if (menu || holder) throw new Error('unexpected grocery hold');
        expect([outlet, sku, buyer, target]).toEqual([storeId, productId, 'alice', 1]);
        holder = buyer;
        return true;
      },
    });
    expect((await request('POST', '/items', line)).status).toBe(201);
    if (!menu) {
      await expect(request('POST', '/items', line, 'bob')).rejects.toMatchObject({
        details: { code: 'CART_INSUFFICIENT_STOCK' },
      });
    }
    const quote = await request('POST', '/quote', options);
    expect(quote.body).toMatchObject({ pricing: { totalPaisa: 4_500 } });
    const { quoteId } = quote.body as { quoteId: string };
    deps.idempotencyKv.get.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'));
    const result = await request('POST', '/checkout', { ...options, quoteId });
    expect(result).toMatchObject({ status: 201, body: { order: { id: 'order-1' } } });
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
    expect(deps.idempotencyKv.set).not.toHaveBeenCalled();
    if (menu) expect(deps.releaseSoftStock).not.toHaveBeenCalled();
  });

  it('never proceeds if the initial marker read fails', async () => {
    const deps = fixtures();
    const request = mounted(deps);
    deps.idempotencyKv.get.mockRejectedValueOnce(new Error('offline'));
    await expect(request('POST', '/checkout', { ...options, quoteId: crypto.randomUUID() })).rejects.toThrow('offline');
    expect(deps.claimCheckoutOrder).not.toHaveBeenCalled();
    expect(deps.createOrder).not.toHaveBeenCalled();
  });

  it('releases an uncommitted quote claim on a failed final cart read', async () => {
    const deps = fixtures();
    const request = mounted(deps);
    const cartKv = memory();
    configureCartKv(cartKv);
    await request('POST', '/items', line);
    const quote = await request('POST', '/quote', options);
    const { quoteId } = quote.body as { quoteId: string };
    deps.claimCheckoutOrder.mockImplementationOnce(async () => {
      cartKv.get.mockRejectedValueOnce(new Error('offline'));
      return { claimed: true, claimId: 'claim' };
    });
    await expect(request('POST', '/checkout', { ...options, quoteId })).rejects.toMatchObject({ statusCode: 503 });
    expect(deps.releaseCheckoutOrder).toHaveBeenCalledWith('alice', quoteId, 'claim');
    expect(deps.createOrder).not.toHaveBeenCalled();
  });
});
