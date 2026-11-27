/**
 * Regression for the real inventory primitives called by reserveWithFallback.
 * Deliberately RED on master; do not merge before fixing the mounted path.
 * Runs only under root vitest.integration.ts's guarded disposable DB.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { promoteLines, reserveLines, restock, softReserveLines } from '@faltu/modules/inventory';
import { reserveWithFallback } from './fulfilment.js';

describe('fulfilment reservation replay (real PostgreSQL)', () => {
  it.each(['ADD_ITEMS', 'SUBSTITUTE'])('does not duplicate a %s reservation after a new cart hold', async (kind) => {
    const storeId = randomUUID();
    const productId = randomUUID();
    const holder = randomUUID();
    const operationKey = randomUUID() + ':' + kind + ':' + randomUUID();
    const lines = [{ productId, quantity: 2 }];
    try {
      await prisma.store.create({ data: { id: storeId, name: 'fulfilment-replay-' + storeId } });
      await prisma.product.create({ data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' } });
      expect(await restock(productId, storeId, 10)).toBe(true);
      const run = () => reserveWithFallback(promoteLines, reserveLines, storeId, lines, holder, operationKey);
      expect(await run()).toBe(true);
      expect(await softReserveLines(storeId, lines, 60000, holder)).toBe(true);
      expect(await run()).toBe(true);
      const slots = await prisma.stockSlot.findMany({ where: { storeId, productId } });
      expect(slots.find(row => row.status === 'HARD')?.quantity).toBe(2);
      expect(slots.find(row => row.status === 'SOFT' && row.holderKey === holder)?.quantity).toBe(2);
      expect(slots.find(row => row.status === 'AVAILABLE')?.quantity).toBe(6);
      expect(await prisma.stockOperation.count({
        where: { operationKey: { in: [operationKey + ':reserve', operationKey + ':promote'] } },
      })).toBe(1);
    } finally {
      await prisma.stockOperation.deleteMany({ where: { storeId } });
      await prisma.stockSlot.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
  });
});
