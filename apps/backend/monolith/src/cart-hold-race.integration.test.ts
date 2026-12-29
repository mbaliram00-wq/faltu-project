/** Real inventory contention plus the mounted cart's Redis and menu adapters. */
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { ensureBuyerHold, prepareBuyerHoldRelease } from '@faltu/modules/inventory';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import { resolveIntegrationRedis } from '../../../../scripts/test-redis-guard.js';
import { getCartLineStock } from './cart-stock.js';

const base = process.env.API_URL ?? '';
beforeAll(() => {
  assertIsolatedTestDatabase({
    testUrl: process.env.TEST_DATABASE_URL, devUrl: process.env.DEV_DATABASE_URL, nodeEnv: process.env.NODE_ENV,
  });
  const port = Number(base.split(':').at(-1));
  if (port === 3000 || port > 65535 || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL ||
      process.env.REDIS_URL !== resolveIntegrationRedis(process.env.TEST_REDIS_URL) ||
      !/^http:\/\/localhost:[1-9][0-9]{0,4}$/.test(base) || base !== process.env.MONOLITH_BASE_URL) {
    throw new Error('Cart integration requires isolated test workers and the suite monolith');
  }
});

async function fixture(stock: number | 'menu') {
  const storeId = randomUUID();
  const productId = randomUUID();
  const buyer = randomUUID();
  const other = randomUUID();
  const line = { storeId, productId };
  await prisma.$transaction(async tx => {
    await tx.user.createMany({ data: [buyer, other].map(id => ({ id, role: 'buyer' })) });
    await tx.store.create({ data: {
      id: storeId, name: 'cart race', approvedAt: new Date(), isOpen: true,
      cuisine: stock === 'menu' ? 'Bihari' : null,
    } });
    await tx.product.create({ data: { id: productId, storeId, name: 'Test line', pricePaisa: 5000, listed: true } });
    if (stock !== 'menu') await tx.stockSlot.create({ data: { ...line, quantity: stock } });
  });
  return {
    buyer, other, line,
    hold: (id: string, target: number) => ensureBuyerHold(storeId, productId, id, target),
    level: (id: string) => getCartLineStock(storeId, productId, id),
    slots: () => prisma.stockSlot.findMany({ where: line, select: { status: true, holderKey: true, quantity: true } }),
    async dispose() {
      await prisma.stockSlot.deleteMany({ where: line });
      await prisma.product.delete({ where: { id: productId } });
      await prisma.store.delete({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: { in: [buyer, other] } } });
    },
  };
}

async function buyerCart(userId: string) {
  const res = await fetch(base + '/auth/dev-login', {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId, role: 'buyer' }),
  });
  expect(res.status).toBe(200);
  const { token } = await res.json() as { token: string };
  return (method: string, path: string, body?: object) => fetch(base + '/cart' + path, {
    method, redirect: 'error', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: body && JSON.stringify(body),
  });
}

async function expectConflict(response: Response, code: string) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { details: { code } } });
}

describe('cart stock across PostgreSQL and Redis', () => {
  it('grants the final unit to one buyer only and rolls back the losing slot', async () => {
    const f = await fixture(1);
    try {
      const results = await Promise.all([f.hold(f.buyer, 1), f.hold(f.other, 1)]);
      expect(results.filter(Boolean)).toHaveLength(1);
      const [winner, loser] = results[0] ? [f.buyer, f.other] as const : [f.other, f.buyer] as const;
      expect(await f.level(winner)).toEqual({ available: 0, held: 1 });
      expect(await f.level(loser)).toEqual({ available: 0, held: 0 });
      expect(await f.slots()).toHaveLength(2);
    } finally {
      await f.dispose();
    }
  });

  it('serializes simultaneous first writes and debits only the missing units on a retry', async () => {
    const f = await fixture(3);
    try {
      expect(await Promise.all([f.hold(f.buyer, 1), f.hold(f.buyer, 1)])).toEqual([true, true]);
      expect(await f.level(f.buyer)).toEqual({ available: 2, held: 1 });
      expect(await Promise.all([f.hold(f.buyer, 2), f.hold(f.buyer, 3)])).toEqual([true, true]);
      expect(await f.level(f.buyer)).toEqual({ available: 0, held: 3 });
      expect(await f.hold(f.buyer, 4)).toBe(false);
      expect(await f.level(f.buyer)).toEqual({ available: 0, held: 3 });
    } finally {
      await f.dispose();
    }
  });

  it('protects reused units against a delayed decrease, then releases a fresh decrease', async () => {
    const f = await fixture(2);
    const { storeId, productId } = f.line;
    try {
      const cart = await buyerCart(f.buyer);
      expect((await cart('POST', '/items', { ...f.line, quantity: 2 })).status).toBe(201);
      const pending = await prepareBuyerHoldRelease(storeId, [{ productId, quantity: 1 }], f.buyer);
      // Reproduce the pause between publishing quantity 1 and releasing the old unit.
      // Full replacement writes the Redis snapshot without running release itself.
      expect((await cart('PUT', '', { storeId, items: [{ productId, quantity: 1 }] })).status).toBe(200);
      expect((await cart('PATCH', '/items/' + productId, { quantity: 2 })).status).toBe(200);
      await pending();
      expect(await f.level(f.buyer)).toEqual({ available: 0, held: 2 });
      expect(await f.hold(f.other, 1)).toBe(false);

      expect((await cart('PATCH', '/items/' + productId, { quantity: 1 })).status).toBe(200);
      expect(await f.level(f.buyer)).toEqual({ available: 1, held: 1 });
      expect(await f.hold(f.other, 1)).toBe(true);
      expect(await f.level(f.buyer)).toEqual({ available: 0, held: 1 });
      expect((await cart('DELETE', '')).status).toBe(200);
    } finally {
      await f.dispose();
    }
  });

  it('recovers a lost cart, preserves buyer isolation and releases only its own hold', async () => {
    const f = await fixture(2);
    const redis = new Redis(process.env.TEST_REDIS_URL!, { maxRetriesPerRequest: 1 });
    const key = 'faltu:cart:' + f.buyer;
    try {
      const cart = await buyerCart(f.buyer);
      const other = await buyerCart(f.other);
      expect(await f.hold(f.other, 1)).toBe(true);
      expect((await cart('POST', '/items', f.line)).status).toBe(201);
      expect(await f.level(f.buyer)).toEqual({ available: 0, held: 1 });
      // Lose just this synthetic buyer's key after PostgreSQL has committed.
      expect(await redis.del(key)).toBe(1);
      expect(await (await cart('GET', '')).json()).toMatchObject({ items: [] });
      expect((await cart('POST', '/items', f.line)).status).toBe(201);
      await expectConflict(await other('POST', '/items', { ...f.line, quantity: 2 }), 'CART_INSUFFICIENT_STOCK');
      expect(await (await other('GET', '')).json()).toMatchObject({ items: [] });
      expect(await (await cart('GET', '?includeStock=true')).json()).toMatchObject({
        items: [{ productId: f.line.productId, quantity: 1 }], stock: { ok: true, lines: [{ available: 1 }] },
      });
      expect((await cart('DELETE', '')).status).toBe(200);
      expect(await f.level(f.buyer)).toEqual({ available: 1, held: 0 });
      expect(await f.level(f.other)).toEqual({ available: 1, held: 1 });
    } finally {
      redis.disconnect();
      await f.dispose();
    }
  });

  it('accepts a listed dish without any stock slot and rechecks it after a menu edit', async () => {
    const f = await fixture('menu');
    try {
      const cart = await buyerCart(f.buyer);
      expect((await cart('POST', '/items', f.line)).status).toBe(201);
      expect(await (await cart('GET', '?includeStock=true')).json()).toMatchObject({ stock: { ok: true } });
      await prisma.product.update({ where: { id: f.line.productId }, data: { listed: false } });
      await expectConflict(await cart('GET', '?includeStock=true'), 'PRODUCT_NOT_AVAILABLE');
      await expectConflict(await cart('POST', '/items', f.line), 'PRODUCT_NOT_AVAILABLE');
      expect((await cart('DELETE', '')).status).toBe(200);
      expect(await f.slots()).toHaveLength(0);
    } finally {
      await f.dispose();
    }
  });
});
