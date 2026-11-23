/**
 * End-to-end service-composition proof against a disposable PostgreSQL database.
 * The root vitest.integration.ts guard selects TEST_DATABASE_URL and refuses
 * production / working developer databases. Do not run as a plain unit test.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import {
  addItem, checkout, quoteCheckout, configureCartKv, type CartServiceDeps,
} from '@faltu/modules/cart';
import {
  createOrder, quoteOrderPricing, claimCheckoutOrder, recoverCheckoutOrder,
  releaseCheckoutOrder, lookupCommittedCheckoutOrder,
} from '@faltu/modules/order';

describe('quoted checkout atomic order claim (guarded real PostgreSQL)', () => {
  it('recovers a lost response after committed insertion without a second order', async () => {
    const buyerId = randomUUID();
    const storeId = randomUUID();
    const productId = randomUUID();
    const cartStorage = new Map<string, string>();
    const quoteStorage = new Map<string, string>();
    configureCartKv({
      get: async (key) => cartStorage.get(key) ?? null,
      set: async (key, value) => { cartStorage.set(key, value); },
      del: async (key) => { cartStorage.delete(key); },
      compareAndDelete: async (key, expected) => {
        if (cartStorage.get(key) !== expected) return false;
        cartStorage.delete(key);
        return true;
      },
    });
    let loseFirstResponse = true;
    const deps: CartServiceDeps = {
      createOrder: async (input, expectedFingerprint, idempotency) => {
        const inserted = await createOrder(input, {}, expectedFingerprint, idempotency);
        if (loseFirstResponse) throw new Error('simulated lost HTTP response after COMMIT');
        return inserted;
      },
      quoteOrderPricing,
      checkoutQuoteKv: {
        get: async (key) => quoteStorage.get(key) ?? null,
        set: async (key, value) => { quoteStorage.set(key, value); },
        del: async (key) => { quoteStorage.delete(key); },
      },
      getCityDeliveryFees: async () => ({ deliveryFeePaisa: 200, freeDeliveryAbovePaisa: 0 }),
      assertCheckoutAllowed: async () => undefined,
      claimCheckoutOrder,
      recoverCheckoutOrder,
      releaseCheckoutOrder,
      lookupCommittedCheckoutOrder,
    };
    const opts = { citySlug: 'patna', lat: 25.6, lng: 85.1, paymentMethod: 'PREPAID' as const };
    let seeded = false;
    try {
      await prisma.user.create({ data: { id: buyerId, role: 'buyer' } });
      await prisma.store.create({ data: { id: storeId, name: 'quoted-atomic-' + storeId } });
      await prisma.product.create({
        data: { id: productId, storeId, name: 'Test rice', pricePaisa: 1200, category: 'Grocery' },
      });
      seeded = true;
      await addItem(buyerId, storeId, productId, 1);
      const quote = await quoteCheckout(buyerId, deps, opts);
      await expect(checkout(buyerId, deps, { ...opts, quoteId: quote.quoteId }))
        .rejects.toThrow('simulated lost HTTP response after COMMIT');

      const claim = await prisma.orderCreationIdempotency.findUnique({
        where: { buyerId_key: { buyerId, key: quote.quoteId } },
      });
      expect(claim?.orderId).toBeTruthy();
      expect(await prisma.order.count({ where: { buyerId } })).toBe(1);

      loseFirstResponse = false;
      const replay = await checkout(buyerId, deps, { ...opts, quoteId: quote.quoteId });
      expect(replay.order.id).toBe(claim?.orderId);
      expect(await prisma.order.count({ where: { buyerId } })).toBe(1);
    } finally {
      configureCartKv(null);
      if (seeded) {
        await prisma.orderCreationIdempotency.deleteMany({ where: { buyerId } });
        await prisma.orderEvent.deleteMany({ where: { order: { buyerId } } });
        await prisma.orderItem.deleteMany({ where: { order: { buyerId } } });
        await prisma.order.deleteMany({ where: { buyerId } });
        await prisma.product.deleteMany({ where: { storeId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
        await prisma.user.deleteMany({ where: { id: buyerId } });
      }
    }
  });
});
