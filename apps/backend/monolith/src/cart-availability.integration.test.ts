import { beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { prisma } from '@faltu/db';
import { stepperState } from '@faltu/buyer-app';
import { addItem, checkout, quoteCheckout, replaceCart, type CartServiceDeps } from '@faltu/modules/cart';
import { claimCheckoutOrder, createOrder, quoteOrderPricing, releaseCheckoutOrder } from '@faltu/modules/order';
import {
  ensureBuyerHold, hasCheckoutReservation, prepareBuyerHoldRelease, reserveCheckoutLines, restock,
} from '@faltu/modules/inventory';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import { getAvailableForCart, getCartLineStock } from './cart-stock.js';
import { resolveIntegrationRedis } from '../../../../scripts/test-redis-guard.js';

// Run through the real cart and order wiring in the guarded disposable suite.
const pin = { lat: 12.9716, lng: 77.5946 };
const options = { paymentMethod: 'COD', ...pin } as const;
const outlet = { citySlug: 'bangalore', ...pin, approvedAt: new Date() };
let restaurant: { id: string };
let grocery: { id: string };
const base = process.env['API_URL'];

beforeAll(async () => {
  const db = assertIsolatedTestDatabase({
    testUrl: process.env['TEST_DATABASE_URL'],
    devUrl: process.env['DEV_DATABASE_URL'],
    nodeEnv: process.env['NODE_ENV'],
  });
  if (db.url !== process.env['DATABASE_URL'] || !base?.match(/^http:\/\/localhost:\d+$/) ||
      base !== process.env['MONOLITH_BASE_URL'] || new URL(base).port === '3000') {
    throw new Error('Expected the integration database and local monolith');
  }
  // Use the second city so the seeded journeys retain their own hours. Only
  // install the 24-hour schedule in fresh test Redis, never overwrite a key.
  const url = resolveIntegrationRedis(process.env['TEST_REDIS_URL']);
  if (url !== process.env['REDIS_URL']) throw new Error('Expected the integration Redis');
  const redis = new Redis(url);
  try {
    const set = await redis.set('faltu:city:' + outlet.citySlug,
      JSON.stringify({ openLocal: '00:00', closeLocal: '00:00' }), 'EX', 600, 'NX');
    if (!set) throw new Error('Expected a fresh city fixture in disposable Redis');
  } finally {
    redis.disconnect();
  }
  restaurant = await prisma.store.create({ data: { ...outlet, name: 'Test kitchen', cuisine: 'Bihari' } });
  grocery = await prisma.store.create({ data: { ...outlet, name: 'Test grocery' } });
});

async function buyer() {
  const { id } = await prisma.user.create({ data: { role: 'buyer' } });
  const login = await fetch(base + '/auth/dev-login', {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: id }),
  });
  expect(login.status).toBe(200);
  const { token } = await login.json();
  async function request(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + path, {
      method, redirect: 'error', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  return { id, request };
}

async function product(storeId: string, units?: number) {
  const { id: productId } = await prisma.product.create({
    data: { storeId, name: 'Checkout fixture', pricePaisa: 4500 },
  });
  if (units !== undefined) {
    await prisma.stockSlot.create({ data: { storeId, productId, quantity: units } });
  }
  return { storeId, productId, quantity: 1 };
}

describe('buyer cart availability through the monolith', () => {
  it('refuses a cart addition for a closed outlet even when a dish is listed and city hours allow delivery', async () => {
    const { request } = await buyer();
    const closed = await prisma.store.create({
      data: { ...outlet, name: 'Closed kitchen', cuisine: 'Bihari', isOpen: false },
    });
    const line = await product(closed.id);
    expect(await request('/cart/items', line)).toMatchObject({
      status: 409, body: { error: { details: { code: 'STORE_NOT_ACCEPTING' } } },
    });
  });

  it('orders a listed restaurant dish without creating or requiring inventory', async () => {
    const { request } = await buyer();
    const line = await product(restaurant.id);
    expect((await request('/cart/items', line)).status).toBe(201);
    expect((await request('/cart/items/' + line.productId, { quantity: 2 }, 'PATCH')).status).toBe(200);
    const stock = (await request('/cart/stock-check')).body;
    expect(stock).toMatchObject({ ok: true, lines: [{ available: null, ok: true }] });
    expect(stepperState(stock.lines[0], 2).canInc).toBe(true);
    const quote = await request('/cart/quote', options);
    expect(quote.status).toBe(200);
    const placed = await request('/cart/checkout', { ...options, quoteId: quote.body.quoteId });
    expect(placed).toMatchObject({ status: 201, body: { order: { status: 'PAYMENT_CONFIRMED' } } });
    expect(await prisma.stockSlot.count({ where: { productId: line.productId } })).toBe(0);
  });

  it('rejects a withdrawn dish at add, quote and placement even with seeded stock', async () => {
    const { id, request } = await buyer();
    const line = await product(restaurant.id, 5);
    expect((await request('/cart/items', line)).status).toBe(201);
    const quote = await request('/cart/quote', options);
    expect(quote.status).toBe(200);
    await prisma.product.update({ where: { id: line.productId }, data: { listed: false } });
    const conflict = { status: 409, body: { error: { details: { code: 'PRODUCT_NOT_AVAILABLE' } } } };
    expect(await request('/cart/items', line)).toMatchObject(conflict);
    expect(await request('/cart/quote', options)).toMatchObject(conflict);
    expect(await request('/cart', { storeId: line.storeId, items: [{ productId: line.productId, quantity: 2 }] }, 'PUT'))
      .toMatchObject(conflict);
    expect(await request('/cart/checkout', { ...options, quoteId: quote.body.quoteId })).toMatchObject(conflict);
    expect((await request('/cart')).body.items).toMatchObject([{ productId: line.productId, quantity: 1 }]);
    expect(await prisma.order.count({ where: { buyerId: id } })).toBe(0);
    expect(await prisma.stockSlot.findMany({ where: { productId: line.productId } }))
      .toMatchObject([{ status: 'AVAILABLE', quantity: 5 }]);
  });

  it('rechecks a dish withdrawn between pricing and order insertion', async () => {
    const { id: buyerId } = await buyer();
    const { storeId, productId } = await product(restaurant.id);
    const items = [{ productId, quantity: 1 }];
    // Deterministic interleaving at the existing pre-insert stock hook.
    await expect(createOrder({ buyerId, storeId, items, paymentMethod: 'COD' }, {
      reserveLines: async () => {
        await prisma.product.update({ where: { id: productId }, data: { listed: false } });
        return true;
      },
    })).rejects.toMatchObject({ statusCode: 409, details: { code: 'PRODUCT_NOT_AVAILABLE', storeId, productId } });
    expect(await prisma.order.count({ where: { buyerId } })).toBe(0);
    await expect(createOrder({ buyerId, storeId, items })).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each(['line', 'basket'])('releases the last unit when the holder deletes the %s', async target => {
    const first = await buyer();
    const other = await buyer();
    const line = await product(grocery.id, 1);
    expect((await first.request('/cart/items', line)).status).toBe(201);
    expect((await other.request('/cart/items', line)).status).toBe(409);
    const path = target === 'line' ? '/cart/items/' + line.productId : '/cart';
    expect((await first.request(path, undefined, 'DELETE')).status).toBe(200);
    expect((await other.request('/cart/items', line)).status).toBe(201);
  });

  it('releases partial holds on clear and refuses a missing SKU before holding stock', async () => {
    const { request } = await buyer();
    const held = await product(grocery.id, 1);
    const other = await product(grocery.id, 1);
    expect((await request('/cart/items', held)).status).toBe(201);
    expect((await request('/cart/items/' + other.productId, { quantity: 1 }, 'PATCH')).status).toBe(404);
    expect(await prisma.stockSlot.count({ where: { productId: other.productId, status: 'SOFT' } })).toBe(0);
    expect((await request('/cart', { storeId: held.storeId, items: [
      { productId: held.productId, quantity: 2 }, { productId: other.productId, quantity: 1 },
    ] }, 'PUT')).status).toBe(200);
    expect((await request('/cart', undefined, 'DELETE')).status).toBe(200);
    expect(await prisma.stockSlot.count({ where: { productId: held.productId, status: 'AVAILABLE', quantity: 1 } })).toBe(1);
  });

  it('recovers after HARD but before insertion, preserving a newer cart and its holds', async () => {
    const { id: buyerId } = await buyer();
    const { storeId, productId } = await product(grocery.id, 1);
    const quotes = new Map<string, string>();
    let interrupt = true;
    const deps: CartServiceDeps = {
      claimCheckoutOrder, releaseCheckoutOrder, quoteOrderPricing, hasCheckoutReservation,
      getAvailableForCart, getCartLineStock, ensureBuyerHold, prepareBuyerHoldRelease,
      checkoutQuoteKv: {
        get: async key => quotes.get(key) ?? null,
        set: async (key, value) => { quotes.set(key, value); },
        del: async key => { quotes.delete(key); },
      },
      createOrder: async (input, fingerprint, claim) => {
        const order = await createOrder(input, {
          reserveCheckoutLines: async (...args) => {
            const ok = await reserveCheckoutLines(...args);
            if (interrupt) throw new Error('interrupted after HARD');
            return ok;
          },
        }, fingerprint, claim);
        // A second device starts a different basket before checkout returns.
        await restock(productId, storeId, 2);
        await replaceCart(buyerId, storeId, []);
        await addItem(buyerId, storeId, productId, 2, deps);
        return order;
      },
    };
    await addItem(buyerId, storeId, productId, 1, deps);
    const { quoteId } = await quoteCheckout(buyerId, deps, options);
    const intent = { ...options, quoteId };
    await expect(checkout(buyerId, deps, intent)).rejects.toThrow('interrupted after HARD');
    await expect(quoteCheckout(buyerId, deps, options)).rejects.toMatchObject({
      details: { code: 'CART_INSUFFICIENT_STOCK' },
    });
    await expect(checkout(buyerId, deps, intent)).rejects.toMatchObject({ details: { code: 'CHECKOUT_IN_FLIGHT' } });
    await prisma.orderCreationIdempotency.update({
      where: { buyerId_key: { buyerId, key: quoteId } }, data: { createdAt: new Date(Date.now() - 31_000) },
    });
    interrupt = false;
    const result = await checkout(buyerId, deps, intent);
    expect(result.cart.items).toMatchObject([{ productId, quantity: 2 }]);
    expect(await prisma.order.count({ where: { buyerId } })).toBe(1);
    expect(await prisma.stockSlot.findMany({ where: { productId, quantity: { gt: 0 } }, orderBy: { status: 'asc' } }))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ status: 'HARD', quantity: 1 }),
        expect.objectContaining({ status: 'SOFT', holderKey: buyerId, quantity: 2 }),
      ]));
    const effects = await prisma.stockOperation.findMany({ where: { storeId, kind: 'promote' } });
    expect(effects.filter(row => JSON.stringify(row.response).includes(productId))).toHaveLength(1);
  });

  it('quotes and places a replacement basket using both held and shared units', async () => {
    const { request } = await buyer();
    const first = await product(grocery.id, 2);
    const second = await product(grocery.id, 1);
    expect((await request('/cart/items', first)).status).toBe(201);
    const items = [{ productId: first.productId, quantity: 2 }, { productId: second.productId, quantity: 1 }];
    expect((await request('/cart', { storeId: grocery.id, items }, 'PUT')).status).toBe(200);
    const quote = await request('/cart/quote', options);
    expect(quote.status).toBe(200);
    const placed = await request('/cart/checkout', { ...options, quoteId: quote.body.quoteId });
    expect(placed.status).toBe(201);
    const slots = await prisma.stockSlot.findMany({
      where: { productId: { in: items.map(item => item.productId) }, quantity: { gt: 0 } },
      select: { productId: true, quantity: true, status: true },
    });
    expect(slots).toHaveLength(2);
    expect(slots).toEqual(expect.arrayContaining(items.map(item => ({ ...item, status: 'HARD' }))));
  });

  it('lets only the holder check out the last unit and replays without reserving twice', async () => {
    const [first, second] = await Promise.all([buyer(), buyer()]);
    const line = await product(grocery.id, 1);
    const attempts = await Promise.all([first.request('/cart/items', line), second.request('/cart/items', line)]);
    expect(attempts.map(r => r.status).sort()).toEqual([201, 409]);
    const { id, request } = attempts[0]!.status === 201 ? first : second;
    expect((await request('/cart/trim-stock', {})).body).toMatchObject({ trimmed: 0, stock: { ok: true } });
    const quote = await request('/cart/quote', options);
    expect(quote.status).toBe(200);
    const intent = { ...options, quoteId: quote.body.quoteId };
    const placed = await request('/cart/checkout', intent);
    expect(placed).toMatchObject({ status: 201, body: { order: { status: 'STORE_ACCEPTED' } } });
    const replay = await request('/cart/checkout', intent);
    expect(replay.body.order.id).toBe(placed.body.order.id);
    expect(await prisma.order.count({ where: { buyerId: id } })).toBe(1);
    const hard = await prisma.stockSlot.findMany({ where: { productId: line.productId, quantity: { gt: 0 } } });
    expect(hard).toMatchObject([{ status: 'HARD', quantity: 1 }]);
  });
});
