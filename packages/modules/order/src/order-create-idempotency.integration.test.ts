/**
 * PostgreSQL verification of the atomic direct-order creation / idempotency
 * claim transaction. Run only with the root guarded integration suite and a
 * disposable TEST_DATABASE_URL. Unit mocks cannot establish DB rollback.
 */
import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { claimOrderCreationIdempotency, createOrder as insertOrder, findOrderCreationIdempotency, reclaimStaleOrderCreationIdempotency, releaseOrderCreationIdempotency } from './repository.js';

async function fixture() {
  const buyerId = randomUUID();
  const storeId = randomUUID();
  const productId = randomUUID();
  await prisma.user.create({ data: { id: buyerId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: 'atomic-idempotency-' + storeId } });
  await prisma.product.create({
    data: { id: productId, storeId, name: 'Test rice', pricePaisa: 1200, category: 'Grocery' },
  });
  return {
    buyerId, storeId, productId,
    async cleanup() {
      await prisma.stockOperation.deleteMany({ where: { storeId } });
      await prisma.orderCreationIdempotency.deleteMany({ where: { buyerId } });
      await prisma.orderEvent.deleteMany({ where: { order: { buyerId } } });
      await prisma.orderItem.deleteMany({ where: { order: { buyerId } } });
      await prisma.order.deleteMany({ where: { buyerId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
      await prisma.user.deleteMany({ where: { id: buyerId } });
    },
  };
}

describe('direct order creation claim (guarded real PostgreSQL)', () => {
  it('links an order to the claim atomically and cannot reclaim committed keys', async () => {
    const f = await fixture();
    const key = 'pg-create-intent-0001';
    const payloadHash = 'a'.repeat(64);
    const input = { buyerId: f.buyerId, storeId: f.storeId, items: [{ productId: f.productId, quantity: 1 }] };
    const priced = [{ productId: f.productId, quantity: 1, unitPricePaisa: 1200 }];
    try {
      const claim = await claimOrderCreationIdempotency(f.buyerId, key, payloadHash);
      expect(claim.claimed).toBe(true);
      const order = await insertOrder(input, priced, 1200, 0, { key, payloadHash, claimId: claim.record.id });
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.orderId).toBe(order.id);
      expect(await reclaimStaleOrderCreationIdempotency(f.buyerId, key, 0, payloadHash)).toBeNull();

      await expect(insertOrder(input, priced, 1200, 0, { key, payloadHash, claimId: claim.record.id }))
        .rejects.toMatchObject({ details: { code: 'ORDER_CREATION_CLAIM_LOST' } });
      expect(await prisma.order.count({ where: { buyerId: f.buyerId } })).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

  it('never reclaims a stale key for a different payload', async () => {
    const f = await fixture();
    const key = 'pg-create-intent-stale';
    const original = 'd'.repeat(64);
    try {
      await claimOrderCreationIdempotency(f.buyerId, key, original);
      await prisma.orderCreationIdempotency.update({
        where: { buyerId_key: { buyerId: f.buyerId, key } },
        data: { createdAt: new Date(Date.now() - 60_000) },
      });
      expect(await reclaimStaleOrderCreationIdempotency(f.buyerId, key, 30_000, 'e'.repeat(64))).toBeNull();
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.payloadHash).toBe(original);
      const generation = await reclaimStaleOrderCreationIdempotency(f.buyerId, key, 30_000, original);
      expect(generation).toBeTruthy();
      const competing = await claimOrderCreationIdempotency(f.buyerId, key, 'e'.repeat(64));
      expect(competing.claimed).toBe(false);
      expect(competing.record.payloadHash).toBe(original);
      expect(competing.record.id).toBe(generation);
    } finally {
      await f.cleanup();
    }
  });

  it('rejects stale same-payload commit and release after claim replacement', async () => {
    const f = await fixture();
    const key = 'pg-create-fenced';
    const payloadHash = 'f'.repeat(64);
    const input = { buyerId: f.buyerId, storeId: f.storeId, items: [{ productId: f.productId, quantity: 1 }] };
    const priced = [{ productId: f.productId, quantity: 1, unitPricePaisa: 1200 }];
    try {
      const old = await claimOrderCreationIdempotency(f.buyerId, key, payloadHash);
      await prisma.orderCreationIdempotency.update({
        where: { buyerId_key: { buyerId: f.buyerId, key } },
        data: { createdAt: new Date(Date.now() - 60_000) },
      });
      const generation = await reclaimStaleOrderCreationIdempotency(f.buyerId, key, 30_000, payloadHash);
      expect(generation).toBeTruthy();
      const fresh = await claimOrderCreationIdempotency(f.buyerId, key, payloadHash);
      expect(fresh.claimed).toBe(false);
      expect(fresh.record.id).toBe(generation);
      expect(fresh.record.id).not.toBe(old.record.id);
      await releaseOrderCreationIdempotency(f.buyerId, key, old.record.id);
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.id).toBe(fresh.record.id);
      await expect(insertOrder(input, priced, 1200, 0, { key, payloadHash, claimId: old.record.id }))
        .rejects.toMatchObject({ details: { code: 'ORDER_CREATION_CLAIM_LOST' } });
      expect(await prisma.order.count({ where: { buyerId: f.buyerId } })).toBe(0);
      const order = await insertOrder(input, priced, 1200, 0, { key, payloadHash, claimId: fresh.record.id });
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.orderId).toBe(order.id);
    } finally {
      await f.cleanup();
    }
  });

  it.each(['', ':promote', ':reserve'])('retains an interrupted claim with journal suffix %s even after takeover', async (suffix) => {
    const f = await fixture();
    const key = 'pg-create-stock-retain';
    const payloadHash = 'a'.repeat(64);
    const base = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: f.buyerId, key,
    })).digest('hex');
    try {
      await claimOrderCreationIdempotency(f.buyerId, key, payloadHash);
      await prisma.stockOperation.create({
        data: {
          operationKey: base + suffix,
          storeId: f.storeId,
          kind: suffix === ':promote' ? 'promote' : 'reserve',
          requestHash: 'journal-evidence',
          status: 'committed',
          response: { ok: true },
        },
      });
      await prisma.orderCreationIdempotency.update({
        where: { buyerId_key: { buyerId: f.buyerId, key } },
        data: { createdAt: new Date(Date.now() - 60_000) },
      });
      const generation = await reclaimStaleOrderCreationIdempotency(f.buyerId, key, 30_000, payloadHash);
      expect(generation).toBeTruthy();
      await releaseOrderCreationIdempotency(f.buyerId, key, generation!);
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.id).toBe(generation);
      expect((await claimOrderCreationIdempotency(f.buyerId, key, 'different')).claimed).toBe(false);
      expect(await prisma.stockOperation.count({ where: { operationKey: base + suffix } })).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

  it('releases a current claim when no stock journal exists', async () => {
    const f = await fixture();
    const key = 'pg-create-safe-release';
    try {
      const claim = await claimOrderCreationIdempotency(f.buyerId, key, 'payload');
      await releaseOrderCreationIdempotency(f.buyerId, key, claim.record.id);
      expect(await findOrderCreationIdempotency(f.buyerId, key)).toBeNull();
    } finally {
      await f.cleanup();
    }
  });

  it('rolls back an inserted order if the matching claim cannot be linked', async () => {
    const f = await fixture();
    const key = 'pg-create-intent-0002';
    const payloadHash = 'b'.repeat(64);
    const input = { buyerId: f.buyerId, storeId: f.storeId, items: [{ productId: f.productId, quantity: 1 }] };
    try {
      const claim = await claimOrderCreationIdempotency(f.buyerId, key, payloadHash);
      await prisma.orderCreationIdempotency.update({
        where: { buyerId_key: { buyerId: f.buyerId, key } },
        data: { payloadHash: 'c'.repeat(64) },
      });
      await expect(insertOrder(
        input,
        [{ productId: f.productId, quantity: 1, unitPricePaisa: 1200 }],
        1200,
        0,
        { key, payloadHash, claimId: claim.record.id },
      )).rejects.toMatchObject({ details: { code: 'ORDER_CREATION_CLAIM_LOST' } });
      expect(await prisma.order.count({ where: { buyerId: f.buyerId } })).toBe(0);
      expect((await findOrderCreationIdempotency(f.buyerId, key))?.orderId).toBeNull();
    } finally {
      await f.cleanup();
    }
  });
});
