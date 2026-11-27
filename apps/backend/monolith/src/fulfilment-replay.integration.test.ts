/**
 * Exercise the same keyed helper used by the server and the atomic primitive directly.
 * These cases validate reservation behavior, not mounted HTTP authorization.
 * Runs only under root vitest.integration.ts's guarded disposable DB.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { promoteLines, reserveLines, reserveOrderLines, releaseLines, restock, softReserveLines, swapOrderStockInTransaction } from '@faltu/modules/inventory';
import { substituteOrderItem, transitionOrder, reconcileCommittedStockEffects, type OrderServiceDeps } from '@faltu/modules/order';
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

describe('composed atomic substitution lifecycle (real PostgreSQL)', () => {
  it.each(['concurrent', 'substitution-after-cancel-read', 'abort-after-stock'] as const)(
    'conserves stock across substitution and cancellation: %s', async (mode) => {
      const [storeId, original, replacement, buyerId, pickerId, orderId] = Array.from({ length: 6 }, () => randomUUID()) as [string,string,string,string,string,string];
      const key = orderId + ':SUBSTITUTE:' + original;
      const stock: OrderServiceDeps = {
        swapOrderStockInTransaction,
        reserveLines: (store, lines, holder, intent) =>
          reserveWithFallback(promoteLines, reserveLines, reserveOrderLines, store, lines, holder, intent),
        releaseLines,
      };
      const cancel = (deps = stock) => transitionOrder(orderId, 'CANCELLED', buyerId, deps);
      const swap = (deps = stock) => substituteOrderItem(orderId, original, replacement, { storeId, sub: pickerId }, deps);
      try {
        await prisma.store.create({ data: { id: storeId, name: 'atomic-order-' + storeId } });
        await prisma.user.createMany({ data: [{ id: buyerId, role: 'buyer' }, { id: pickerId, role: 'picker' }] });
        await prisma.product.createMany({ data: [original, replacement].map(id =>
          ({ id, storeId, name: 'Milk', pricePaisa: 5_000, category: 'Dairy' })) });
        await prisma.order.create({ data: { id: orderId, storeId, buyerId, pickerId, pickerLockedAt: new Date(),
          status: 'PICKING', totalPaisa: 10_000, paymentMethod: 'COD', codDuePaisa: 10_000,
          codCollectedPaisa: 4_000, codStatus: 'PARTIAL',
          items: { create: [{ productId: original, quantity: 2, unitPricePaisa: 5_000 }] },
        } });
        expect(await restock(original, storeId, 10)).toBe(true);
        expect(await restock(replacement, storeId, 10)).toBe(true);
        expect(await reserveLines(storeId, [{ productId: original, quantity: 2 }])).toBe(true);
        if (mode === 'concurrent') {
          const results = await Promise.allSettled([swap(), cancel()]);
          expect(results[1]?.status).toBe('fulfilled');
          if (results[0]?.status === 'rejected') expect(results[0].reason).toMatchObject({
            details: { code: expect.stringMatching(/^(NOT_PICKING|STALE_ORDER_VERSION)$/) },
          });
        } else if (mode === 'substitution-after-cancel-read') {
          let injected = false;
          await cancel({ ...stock, isMenuStore: async () => {
            if (!injected) {
              injected = true;
              await swap();
              // A duplicate after a successful commit returns refresh guidance
              // rather than fabricating the original commercial delta.
              await expect(swap()).rejects.toMatchObject({ statusCode: 409, details: {
                code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget: true,
              } });
              await expect(substituteOrderItem(orderId, original, randomUUID(), { storeId, sub: pickerId }, stock))
                .rejects.toMatchObject({ statusCode: 409, details: {
                  code: 'ALREADY_SUBSTITUTED', refreshRequired: true, sameTarget: false,
                } });
              expect(await prisma.stockOperation.count({ where: { storeId } })).toBe(2);
              expect(await prisma.orderEvent.count({ where: { orderId, fromStatus: 'PICKING', toStatus: 'PICKING' } })).toBe(1);
            }
            return false;
          } });
          expect(injected).toBe(true);
        } else {
          await expect(swap({ ...stock, swapOrderStockInTransaction: async (...args) => {
            await swapOrderStockInTransaction(...args);
            throw new Error('abort after staged stock');
          } })).rejects.toThrow('abort after staged stock');
          expect(await prisma.stockOperation.count({ where: { storeId } })).toBe(0);
          expect((await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } })).items[0]?.productId).toBe(original);
          await cancel();
        }
        await reconcileCommittedStockEffects(orderId, stock);
        await reconcileCommittedStockEffects(orderId, stock);
        const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
        expect(order).toMatchObject({ status: 'CANCELLED', totalPaisa: 10_000, codDuePaisa: 10_000, codCollectedPaisa: 4_000 });
        expect(await prisma.orderEvent.count({ where: { orderId, toStatus: 'CANCELLED' } })).toBe(1);
        const swapped = order.items[0]?.productId === replacement;
        if (mode === 'substitution-after-cancel-read') expect(swapped).toBe(true);
        if (mode === 'abort-after-stock') expect(swapped).toBe(false);
        const effects = await prisma.stockOperation.findMany({ where: { storeId }, select: { operationKey: true, kind: true, status: true } });
        expect(effects).toEqual(expect.arrayContaining([{ operationKey: orderId + ':CANCELLED', kind: 'release', status: 'committed' }]));
        expect(effects).toHaveLength(swapped ? 3 : 1);
        if (swapped) expect(effects).toEqual(expect.arrayContaining([
          { operationKey: key + ':reserve', kind: 'reserve', status: 'committed' },
          { operationKey: key + ':release', kind: 'release', status: 'committed' },
        ]));
        const slots = await prisma.stockSlot.findMany({ where: { storeId } });
        for (const productId of [original, replacement]) {
          expect(slots.find(row => row.productId === productId && row.status === 'AVAILABLE')?.quantity).toBe(10);
          expect(slots.filter(row => row.productId === productId && row.status === 'HARD').reduce((sum, row) => sum + row.quantity, 0)).toBe(0);
        }
      } finally {
        await prisma.stockOperation.deleteMany({ where: { storeId } });
        await prisma.stockSlot.deleteMany({ where: { storeId } });
        await prisma.orderEvent.deleteMany({ where: { orderId } });
        await prisma.orderItem.deleteMany({ where: { orderId } });
        await prisma.order.deleteMany({ where: { id: orderId } });
        await prisma.product.deleteMany({ where: { storeId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
        await prisma.user.deleteMany({ where: { id: { in: [buyerId, pickerId] } } });
      }
    },
  );
});
