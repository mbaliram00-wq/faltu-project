/**
 * Exercise the same keyed helper used by the server and the atomic primitive directly.
 * These cases validate reservation behavior, not mounted HTTP authorization.
 * Runs only under root vitest.integration.ts's guarded disposable DB.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { promoteLines, reserveLines, reserveOrderLines, releaseLines, restock, softReserveLines } from '@faltu/modules/inventory';
import { reserveWithFallback } from './fulfilment.js';

describe('fulfilment reservation replay (real PostgreSQL)', () => {
  it.each([
    { kind: 'ADD_ITEMS', direct: false, initialHold: false },
    { kind: 'SUBSTITUTE', direct: false, initialHold: false },
    { kind: 'ADD_ITEMS', direct: true, initialHold: false },
    { kind: 'SUBSTITUTE', direct: true, initialHold: false },
    { kind: 'ADD_ITEMS', direct: false, initialHold: true },
    { kind: 'SUBSTITUTE', direct: false, initialHold: true },
    { kind: 'ADD_ITEMS', direct: true, initialHold: true },
    { kind: 'SUBSTITUTE', direct: true, initialHold: true },
  ])('does not duplicate a $kind reservation after a new cart hold (direct=$direct, initialHold=$initialHold)', async ({ kind, direct, initialHold }) => {
    const storeId = randomUUID();
    const productId = randomUUID();
    const holder = randomUUID();
    const operationKey = randomUUID() + ':' + kind + ':' + randomUUID();
    const lines = [{ productId, quantity: 2 }];
    try {
      await prisma.store.create({ data: { id: storeId, name: 'fulfilment-replay-' + storeId } });
      await prisma.product.create({ data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' } });
      expect(await restock(productId, storeId, 10)).toBe(true);
      if (initialHold) expect(await softReserveLines(storeId, lines, 60000, holder)).toBe(true);
      const run = () => direct
        ? reserveOrderLines(storeId, lines, holder, operationKey)
        : reserveWithFallback(promoteLines, reserveLines, reserveOrderLines, storeId, lines, holder, operationKey);
      expect(await Promise.all([run(), run()])).toEqual([true, true]);
      const firstJournal = await prisma.stockOperation.findMany({
        where: { operationKey: { in: [operationKey + ':reserve', operationKey + ':promote'] } },
        select: { operationKey: true, kind: true, status: true },
      });
      expect(firstJournal).toEqual([{
        operationKey: operationKey + (initialHold ? ':promote' : ':reserve'),
        kind: initialHold ? 'promote' : 'reserve',
        status: 'committed',
      }]);
      expect(await softReserveLines(storeId, lines, 60000, holder)).toBe(true);
      expect(await run()).toBe(true);
      const slots = await prisma.stockSlot.findMany({ where: { storeId, productId } });
      expect(slots.find(row => row.status === 'HARD')?.quantity).toBe(2);
      expect(slots.find(row => row.status === 'SOFT' && row.holderKey === holder)?.quantity).toBe(2);
      expect(slots.find(row => row.status === 'AVAILABLE')?.quantity).toBe(6);
      expect(await prisma.stockOperation.count({
        where: { operationKey: { in: [operationKey + ':reserve', operationKey + ':promote'] } },
      })).toBe(1);
      {
        const journalError = { details: { code: 'STOCK_OPERATION_JOURNAL_INVALID' } };
        await expect(reserveOrderLines(storeId, [{ productId, quantity: 3 }], holder, operationKey))
          .rejects.toMatchObject(journalError);
        expect(await releaseLines(storeId, lines, undefined, operationKey + ':rollback')).toBe(true);
        await expect(run()).rejects.toMatchObject(journalError);
        const afterRollback = await prisma.stockSlot.findMany({ where: { storeId, productId } });
        expect(afterRollback.find(row => row.status === 'HARD')?.quantity).toBe(0);
        expect(afterRollback.find(row => row.status === 'SOFT' && row.holderKey === holder)?.quantity).toBe(2);
        expect(afterRollback.find(row => row.status === 'AVAILABLE')?.quantity).toBe(8);
        expect(await prisma.stockOperation.count({
          where: { operationKey: { in: [operationKey + ':reserve', operationKey + ':promote', operationKey + ':rollback'] } },
        })).toBe(2);
      }
    } finally {
      await prisma.stockOperation.deleteMany({ where: { storeId } });
      await prisma.stockSlot.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
  });
});
