/**
 * Route-level proof: quote-use replay markers on POST /cart/checkout.
 *
 * A reply-loss retry (client got no body but the order was created) must
 * replay the stored checkout result; a different checkout intent reusing the
 * same quoteId must be rejected. The durable claim layer in service.checkout
 * remains authoritative for post-commit crash recovery — these markers cover
 * the in-TTL windows on top of it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express, { type Express } from 'express';
import type { Server } from 'node:http';

vi.mock('@faltu/db', () => ({ prisma: {} }));

vi.mock('./service.js', () => ({
  checkout: vi.fn(),
}));

import { createCartRoutes } from './routes.js';
import * as service from './service.js';

const RUNNING_SUBS = { sub: 'u1' };
let committedOrderId: string | null = null;
let server: Server | undefined;
let base = '';
const kv: {
  data: Map<string, string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec?: number): Promise<void>;
  del(key: string): Promise<void>;
  setNx(key: string, value: string, ttlSec?: number): Promise<boolean>;
  compareAndDelete(key: string, expected: string): Promise<boolean>;
} = {
  data: new Map(),
  // Atomic claim: false when the key already exists (Redis-style setNx).
  async setNx(key, value) {
    if (this.data.has(key)) return false;
    this.data.set(key, value);
    return true;
  },
  async get(key) { return this.data.get(key) ?? null; },
  async set(key, value) { this.data.set(key, value); },
  async del(key) { this.data.delete(key); },
  async compareAndDelete(key, expected) {
    if (this.data.get(key) !== expected) return false;
    this.data.delete(key);
    return true;
  },
};

function mountApp() {
  const app: Express = express();
  app.use(express.json());
  // Stand-in for requireAuth: resolve the authed user from the module state.
  app.use((req, _res, next) => {
    (req as unknown as Record<string, unknown>).user = { sub: RUNNING_SUBS.sub, role: 'buyer' };
    next();
  });
  app.use('/cart', createCartRoutes({
    idempotencyKv: kv,
    lookupCommittedCheckoutOrder: async () => committedOrderId,
  } as never) as never);
  // Mirror the monolith AppError contract (error.ts has no shared middleware).
  const appError = (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction): void => {
    const e = err as { statusCode?: number; toJson?: () => unknown; message?: string };
    const status = typeof e.statusCode === 'number' ? e.statusCode : 500;
    res.status(status).json(typeof e.toJson === 'function'
      ? e.toJson()
      : { error: { code: 'INTERNAL_ERROR', message: e.message ?? 'unexpected' } });
  };
  app.use(appError);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  RUNNING_SUBS.sub = 'u1';
  committedOrderId = null;
  kv.data.clear();
  mountApp();
});

afterEach(() => server?.close() && undefined);

const QUOTE = 'f1111111-1111-4111-8111-111111111111';
const quoteBody = () => ({ citySlug: 'patna', quoteId: QUOTE });
const checkoutResult = () => ({
  order: { id: 'o-1', status: 'CREATED', totalPaisa: 4500 },
  cart: { items: [] },
  pricing: {},
});
const postCheckout = (body: unknown, sub = RUNNING_SUBS.sub) =>
  fetch(`${base}/cart/checkout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('checkout quote-use replay markers', () => {
  it('400 without a quoteId (quote-first checkout contract)', async () => {
    const res = await fetch(`${base}/cart/checkout`,
      { method: 'POST', body: '{"citySlug":"patna"}', headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(400);
    expect(service.checkout).not.toHaveBeenCalled();
  });

  it('201 on first use; marker becomes completed with the result; idem key freed', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    const res = await postCheckout(quoteBody());
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ order: { id: 'o-1' } });
    const raw = kv.data.get(`faltu:checkout-quote-use:${QUOTE}`);
    expect(raw).toContain('completed:');
    expect(raw).toContain('"userId":"u1"');
    expect(kv.data.has('faltu:idem:cart-checkout:u1')).toBe(false);
  });

  it('replay with the same intent returns the same result without calling checkout again', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    await postCheckout(quoteBody());
    expect(service.checkout).toHaveBeenCalledTimes(1);

    vi.mocked(service.checkout).mockClear();
    const res = await postCheckout(quoteBody());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ order: { id: 'o-1' } });
    expect(service.checkout).not.toHaveBeenCalled();
  });

  it('same quote with a different checkout intent is rejected (CHECKOUT_QUOTE_USED)', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    await postCheckout({ ...quoteBody(), noCutlery: true });

    const res = await postCheckout(quoteBody());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: 'CONFLICT', details: { code: 'CHECKOUT_QUOTE_USED' } },
    });
    expect(service.checkout).toHaveBeenCalledTimes(1);
  });

  it('cannot replay a completed quote with changed pin, city, fee, tip or promo intent', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    const first = {
      ...quoteBody(), citySlug: 'patna', lat: 25.6, lng: 85.1,
      tipPaisa: 200, promoCode: 'Bihar10',
    };
    expect((await postCheckout(first)).status).toBe(201);
    for (const changed of [
      { ...first, lng: 85.2 },
      { ...first, citySlug: 'motihari' },
      { ...first, tipPaisa: 100 },
      { ...first, promoCode: 'OTHER' },
    ]) {
      const res = await postCheckout(changed);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: 'CONFLICT', details: { code: 'CHECKOUT_QUOTE_USED' } },
      });
    }
    expect(service.checkout).toHaveBeenCalledTimes(1);
  });

  it('does not let a failed or unauthorized replay delete a completed quote cache', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    expect((await postCheckout(quoteBody())).status).toBe(201);
    const marker = kv.data.get(`faltu:checkout-quote-use:${QUOTE}`);
    RUNNING_SUBS.sub = 'other-buyer';
    const attack = await postCheckout(quoteBody());
    expect(attack.status).toBe(403);
    expect(kv.data.get(`faltu:checkout-quote-use:${QUOTE}`)).toBe(marker);
    RUNNING_SUBS.sub = 'u1';
    const replay = await postCheckout(quoteBody());
    expect(replay.status).toBe(200);
    expect(service.checkout).toHaveBeenCalledTimes(1);
  });

  it('another buyer cannot replay the quote (forbidden, result never leaks)', async () => {
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    await postCheckout(quoteBody());

    const res = postCheckout(quoteBody(), 'u2');
    RUNNING_SUBS.sub = 'u2';
    const reply = await res;
    expect(reply.status).toBe(403);
    expect(await reply.json()).toMatchObject({
      error: { code: 'FORBIDDEN', message: 'Checkout quote does not belong to this buyer' },
    });
  });

  it('reports the existing order from a durable claim even when a stale Redis quote-use marker is pending', async () => {
    const key = `faltu:checkout-quote-use:${QUOTE}`;
    kv.data.set(key, 'pending:u1:old-worker');
    committedOrderId = 'o-committed';
    const res = await postCheckout(quoteBody());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: 'CONFLICT', details: {
        code: 'CHECKOUT_ALREADY_PLACED', orderId: 'o-committed',
      } },
    });
    expect(service.checkout).not.toHaveBeenCalled();
    expect(kv.data.get(key)).toBe('pending:u1:old-worker');
    expect(kv.data.has('faltu:idem:cart-checkout:u1')).toBe(false);
  });

  it('reports the existing order when a stale per-buyer double-tap lock blocks a retry', async () => {
    kv.data.set('faltu:idem:cart-checkout:u1', 'pending:old-worker');
    committedOrderId = 'o-committed';
    const res = await postCheckout(quoteBody());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: 'CONFLICT', details: {
        code: 'CHECKOUT_ALREADY_PLACED', orderId: 'o-committed',
      } },
    });
    expect(service.checkout).not.toHaveBeenCalled();
    // A losing request must never clear a live (or stale) lock it did not own.
    expect(kv.data.get('faltu:idem:cart-checkout:u1')).toBe('pending:old-worker');
  });

  it('failed checkout frees the pending quote-use marker so the buyer can retry', async () => {
    vi.mocked(service.checkout).mockRejectedValueOnce(
      Object.assign(new Error('Prices changed'), { statusCode: 409 }),
    );
    await postCheckout(quoteBody());
    // Without a mounted error middleware the router rethrows; the contract is
    // that the marker was released.
    expect(kv.data.has(`faltu:checkout-quote-use:${QUOTE}`)).toBe(false);
    expect(kv.data.has('faltu:idem:cart-checkout:u1')).toBe(false);

    // A retry with the same quote is no longer blocked by a stale marker.
    vi.mocked(service.checkout).mockResolvedValueOnce(checkoutResult() as never);
    const retry = await postCheckout(quoteBody());
    expect(retry.status).toBe(201);
  });
});
