/**
 * StockOperation journal — REAL PostgreSQL proofs (disposable test DB).
 *
 * The unit suite mocks @faltu/db, so the durable-journal seams (replay,
 * requestHash guard, P2002 recovery) are skipped there. These tests run the
 * actual service against the isolated test database:
 *
 *   - two concurrent reserves competing for the final unit → exactly one wins
 *   - concurrent replay of the same operationKey → applies once
 *   - retry/restart after COMMIT replays without duplicate movement
 *   - same key + different body never inherits the recorded outcome
 *   - reconciliation surfaces a missing order-hook movement; never mutates
 *
 * Env: TEST_DATABASE_URL (see vitest.integration.ts / scripts/test-db-guard.ts).
 * Redis is NOT involved — the DB journal is authoritative by design.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

const testDbUrl = rootEnv('TEST_DATABASE_URL');

beforeAll(() => {
  if (!testDbUrl || !/test/.test(new URL(testDbUrl).pathname)) {
    throw new Error('inventory.integration requires an isolated TEST_DATABASE_URL whose name contains "test"');
  }
  // Dev URL straight from .env: the vitest config injects DATABASE_URL into the
  // worker as the test DB, so process.env cannot distinguish dev from test.
  // vitest.integration.ts preserves the original working DB URL before it
  // overrides DATABASE_URL with TEST_DATABASE_URL for this worker. When these
  // files are run standalone, use the local .env if present.
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; the top-level test-db guard validated the two URLs.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('inventory.integration refuses to run against the dev database');
  }
  // The @faltu/db pool reads DATABASE_URL at import time; env first, then import.
  process.env.DATABASE_URL = testDbUrl;
});

afterAll(async () => {
  const { prisma } = await import('@faltu/db');
  await prisma.$disconnect();
});

// Lazy dynamic imports AFTER beforeAll has set DATABASE_URL.
const load = async () => {
  const [db, svc] = await Promise.all([import('@faltu/db'), import('./service.js')]);
  return { prisma: db.prisma, svc };
};

async function seedStoreProduct(): Promise<{ storeId: string; productId: string }> {
  const { prisma } = await load();
  const storeId = randomUUID();
  const productId = randomUUID();
  await prisma.store.create({ data: { id: storeId, name: `audit-int-${storeId}` } });
  await prisma.product.create({ data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' } });
  return { storeId, productId };
}

describe('StockOperation journal (real PG)', () => {
  it('two concurrent reserve transactions compete for the final available unit — exactly one wins', async () => {
    const { prisma } = await load();
    const { svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    expect(await svc.restock(productId, storeId, 1)).toBe(true);

    const results = await Promise.all([
      svc.reserveLines(storeId, [{ productId, quantity: 1 }]),
      svc.reserveLines(storeId, [{ productId, quantity: 1 }]),
    ]);
    expect(results.filter(Boolean).length).toBe(1);

    const level = await svc.getLevel(storeId, productId);
    expect(level).toEqual({ storeId, productId, available: 0, reserved: 1, consumed: 0 });
    expect(await prisma.stockSlot.findMany({ where: { storeId } })).toHaveLength(2); // AVAILABLE(0) + HARD(1)
  });

  it('concurrent replay of the same operationKey applies the movement once', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);

    const key = `journal:concurrent:${randomUUID()}`;
    const results = await Promise.all([
      svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key),
      svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key),
    ]);
    expect(results).toEqual([true, true]);
    expect(await svc.getLevel(storeId, productId).then((l) => l.available)).toBe(3);
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('retry/restart after commit converges without duplicate movement; Redis not involved', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);

    const key = `journal:restart:${randomUUID()}`;
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key)).toBe(true);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key)).toBe(true); // replay path

    const level = await svc.getLevel(storeId, productId);
    expect(level.available).toBe(3);
    expect(level.reserved).toBe(2);
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('same key with a different body never inherits the recorded outcome', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);

    const key = `journal:hash:${randomUUID()}`;
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key)).toBe(true);
    // Different body under the same key: must not replay ok, must not apply.
    await expect(
      svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key),
    ).rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });
    const level = await svc.getLevel(storeId, productId);
    expect(level.available).toBe(3);
    expect(level.reserved).toBe(2);
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('reconcile surfaces a missing cancelled-order movement; recorded release clears it; nothing mutated', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 2);

    // Order whose release hook ran and journaled. Stock reaches HARD via the
    // real reserve→promote path first; the cancel hook then releases it.
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const goodOrder = randomUUID();
    await prisma.order.create({
      data: {
        id: goodOrder, buyerId: buyer.id, storeId, status: 'CANCELLED',
        items: { create: [{ productId, quantity: 2, unitPricePaisa: 10000 }] },
      },
    });
    expect(await svc.softReserveLines(storeId, [{ productId, quantity: 2 }], undefined, buyer.id, `${goodOrder}:PROMOTE`)).toBe(true);
    expect(await svc.promoteLines(storeId, [{ productId, quantity: 2 }], buyer.id, `${goodOrder}:PROMOTE2`)).toBe(true);
    expect(await svc.releaseLines(storeId, [{ productId, quantity: 2 }], undefined, `${goodOrder}:CANCELLED`)).toBe(true);
    expect(await prisma.stockOperation.count({ where: { operationKey: `${goodOrder}:CANCELLED` } })).toBe(1);

    // Order whose release hook never ran (simulated crash-before-journal).
    const stuckOrder = randomUUID();
    const sourceEventAt = new Date('2026-11-09T08:15:30.000Z');
    await prisma.order.create({ data: { id: stuckOrder, buyerId: buyer.id, storeId, status: 'CANCELLED' } });
    await prisma.orderEvent.create({
      data: {
        orderId: stuckOrder,
        fromStatus: 'PACKED',
        toStatus: 'CANCELLED',
        actorId: buyer.id,
        createdAt: sourceEventAt,
      },
    });

    // Legacy row without an OrderEvent must not receive a fabricated report time.
    const legacyStuckOrder = randomUUID();
    await prisma.order.create({ data: { id: legacyStuckOrder, buyerId: buyer.id, storeId, status: 'CANCELLED' } });

    const report = await svc.reconcileStore(storeId);
    const stuckByKey = new Map(report.stuckOperations.map((operation) => [operation.operationKey, operation.createdAt]));
    expect([...stuckByKey.keys()].sort()).toEqual([
      `${legacyStuckOrder}:CANCELLED`,
      `${stuckOrder}:CANCELLED`,
    ].sort());
    expect(stuckByKey.get(`${stuckOrder}:CANCELLED`)).toBe(sourceEventAt.toISOString());
    expect(stuckByKey.get(`${legacyStuckOrder}:CANCELLED`)).toBeNull();
    expect(report.discrepancies).toEqual([]);
    // Read-only: the stuck order is still there and stock untouched.
    expect((await prisma.order.findUnique({ where: { id: stuckOrder }, select: { status: true } }))?.status).toBe('CANCELLED');
    expect(await svc.getLevel(storeId, productId)).toMatchObject({ available: 2, reserved: 0 });
  });

  it('reports open-order HARD reservation shortfalls and expired SOFT holds without mutation', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();

    await svc.restock(productId, storeId, 10);
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'PACKED',
        items: { create: [{ productId, quantity: 4, unitPricePaisa: 10000 }] },
      },
    });
    await prisma.picklist.create({
      data: {
        orderId,
        storeId,
        items: {
          create: [{
            productId,
            quantity: 4,
            pickedQty: 2,
            picked: false,
            reason: 'NOT_STOCKED',
          }],
        },
      },
    });
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }])).toBe(true);
    await prisma.stockSlot.create({
      data: {
        storeId,
        productId,
        quantity: 1,
        status: 'SOFT',
        holderKey: buyer.id,
        reservedUntil: new Date(Date.now() - 60_000),
      },
    });

    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'hard_reservation_aggregate_shortfall',
        detail: expect.stringContaining('openOrderDemand=4, aggregateHardReserved=2'),
      }),
      expect.objectContaining({
        kind: 'soft_reservation_expired',
        detail: expect.stringContaining('quantity=1'),
      }),
      expect.objectContaining({
        kind: 'picklist_short_pick_unresolved',
        detail: expect.stringContaining('unpicked=2'),
      }),
    ]));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
    expect((await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } }))?.status).toBe('PACKED');
  });

  it('detects an incomplete substitution release and clears it after the original journalled effect', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId: originalProductId } = await seedStoreProduct();
    const replacementProductId = randomUUID();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();
    const reserveKey = `${orderId}:SUBSTITUTE:${originalProductId}:reserve`;
    const releaseKey = `${orderId}:SUBSTITUTE:${originalProductId}:release`;

    await prisma.product.create({
      data: {
        id: replacementProductId,
        storeId,
        name: 'Replacement Milk',
        pricePaisa: 11000,
        category: 'Dairy',
      },
    });
    await svc.restock(originalProductId, storeId, 5);
    await svc.restock(replacementProductId, storeId, 5);
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'PICKING',
        items: {
          create: [
            {
              productId: replacementProductId,
              substituteOfProductId: originalProductId,
              quantity: 2,
              unitPricePaisa: 11000,
            },
            {
              productId: replacementProductId,
              substituteOfProductId: originalProductId,
              quantity: 3,
              unitPricePaisa: 11000,
            },
          ],
        },
      },
    });
    expect(await svc.reserveLines(storeId, [{ productId: originalProductId, quantity: 5 }])).toBe(true);
    expect(await svc.reserveLines(storeId, [{ productId: replacementProductId, quantity: 5 }], buyer.id, reserveKey)).toBe(true);

    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const incomplete = await svc.reconcileStore(storeId);
    expect(incomplete.stuckOperations).toContainEqual({
      operationKey: releaseKey,
      kind: 'release',
      createdAt: null,
    });
    expect(incomplete.discrepancies).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'substitution_reserve_operation_missing' }),
      expect.objectContaining({ kind: 'hard_reservation_aggregate_shortfall' }),
    ]));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);

    expect(await svc.releaseLines(storeId, [{ productId: originalProductId, quantity: 5 }], undefined, releaseKey)).toBe(true);
    const recovered = await svc.reconcileStore(storeId);
    expect(recovered.stuckOperations).toEqual([]);
    expect(recovered.discrepancies).toEqual([]);

    // An unrelated HARD reservation can mask a compensated substitution in
    // the aggregate stock buckets. Journal evidence must still flag it.
    const rollbackKey = `${orderId}:SUBSTITUTE:${originalProductId}:rollback`;
    expect(await svc.releaseLines(storeId, [{ productId: replacementProductId, quantity: 5 }], undefined, rollbackKey)).toBe(true);
    expect(await svc.reserveLines(storeId, [{ productId: replacementProductId, quantity: 5 }])).toBe(true);
    const compensatedBefore = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const compensated = await svc.reconcileStore(storeId);
    expect(compensated.discrepancies).toContainEqual(expect.objectContaining({
      kind: 'unexpected_substitution_compensation_operation',
      detail: expect.stringContaining(rollbackKey),
    }));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(compensatedBefore);
  });

  it('validates SOFT-to-HARD promotion identity for a substituted replacement', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId: originalProductId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const replacementProductId = randomUUID();
    const secondOriginalProductId = randomUUID();
    const secondReplacementProductId = randomUUID();
    const orderId = randomUUID();
    const base = `${orderId}:SUBSTITUTE:${originalProductId}`;
    const secondBase = `${orderId}:SUBSTITUTE:${secondOriginalProductId}`;

    await prisma.product.createMany({
      data: [
        {
          id: replacementProductId,
          storeId,
          name: 'Replacement Curd',
          pricePaisa: 9000,
          category: 'Dairy',
        },
        {
          id: secondOriginalProductId,
          storeId,
          name: 'Original Paneer',
          pricePaisa: 12000,
          category: 'Dairy',
        },
        {
          id: secondReplacementProductId,
          storeId,
          name: 'Replacement Paneer',
          pricePaisa: 12500,
          category: 'Dairy',
        },
      ],
    });
    await svc.restock(originalProductId, storeId, 3);
    await svc.restock(replacementProductId, storeId, 3);
    await svc.restock(secondOriginalProductId, storeId, 3);
    await svc.restock(secondReplacementProductId, storeId, 3);
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'PICKING',
        items: {
          create: [
            {
              productId: replacementProductId,
              substituteOfProductId: originalProductId,
              quantity: 1,
              unitPricePaisa: 9000,
            },
            {
              productId: secondReplacementProductId,
              substituteOfProductId: secondOriginalProductId,
              quantity: 2,
              unitPricePaisa: 12500,
            },
          ],
        },
      },
    });
    expect(await svc.reserveLines(storeId, [{ productId: originalProductId, quantity: 1 }])).toBe(true);
    expect(await svc.reserveLines(storeId, [{ productId: secondOriginalProductId, quantity: 2 }])).toBe(true);
    expect(await svc.softReserveLines(
      storeId,
      [{ productId: replacementProductId, quantity: 1 }],
      undefined,
      buyer.id,
      `cart-hold:${orderId}:one`,
    )).toBe(true);
    expect(await svc.softReserveLines(
      storeId,
      [{ productId: secondReplacementProductId, quantity: 2 }],
      undefined,
      buyer.id,
      `cart-hold:${orderId}:two`,
    )).toBe(true);
    expect(await svc.promoteLines(
      storeId,
      [{ productId: replacementProductId, quantity: 1 }],
      buyer.id,
      `${base}:promote`,
    )).toBe(true);
    expect(await svc.promoteLines(
      storeId,
      [{ productId: secondReplacementProductId, quantity: 2 }],
      buyer.id,
      `${secondBase}:promote`,
    )).toBe(true);
    expect(await svc.releaseLines(
      storeId,
      [{ productId: originalProductId, quantity: 1 }],
      undefined,
      `${base}:release`,
    )).toBe(true);
    expect(await svc.releaseLines(
      storeId,
      [{ productId: secondOriginalProductId, quantity: 2 }],
      undefined,
      `${secondBase}:release`,
    )).toBe(true);
    expect(await svc.consumeLines(
      storeId,
      [
        { productId: replacementProductId, quantity: 1 },
        { productId: secondReplacementProductId, quantity: 2 },
      ],
      undefined,
      `${orderId}:DELIVERED`,
    )).toBe(true);
    await prisma.order.update({ where: { id: orderId }, data: { status: 'SETTLED' } });

    const report = await svc.reconcileStore(storeId);
    expect(report.stuckOperations).toEqual([]);
    expect(report.discrepancies).toEqual([]);
  });

  it('reports corrupt substitution reserve journal kind, state and hash without mutating stock', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId: originalProductId } = await seedStoreProduct();
    const replacementProductId = randomUUID();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();
    const base = `${orderId}:SUBSTITUTE:${originalProductId}`;
    const reserveKey = `${base}:reserve`;
    const releaseKey = `${base}:release`;

    await prisma.product.create({
      data: {
        id: replacementProductId,
        storeId,
        name: 'Replacement Yogurt',
        pricePaisa: 8000,
        category: 'Dairy',
      },
    });
    await svc.restock(originalProductId, storeId, 2);
    await svc.restock(replacementProductId, storeId, 2);
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'PICKING',
        items: {
          create: [{
            productId: replacementProductId,
            substituteOfProductId: originalProductId,
            quantity: 1,
            unitPricePaisa: 8000,
          }],
        },
      },
    });
    expect(await svc.reserveLines(storeId, [{ productId: originalProductId, quantity: 1 }])).toBe(true);
    expect(await svc.reserveLines(
      storeId,
      [{ productId: replacementProductId, quantity: 1 }],
      buyer.id,
      reserveKey,
    )).toBe(true);
    expect(await svc.releaseLines(
      storeId,
      [{ productId: originalProductId, quantity: 1 }],
      undefined,
      releaseKey,
    )).toBe(true);

    await prisma.stockOperation.update({
      where: { operationKey: reserveKey },
      data: { kind: 'soft-reserve', status: 'pending', requestHash: 'corrupt-hash' },
    });
    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'stock_operation_kind_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_status_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_hash_mismatch' }),
    ]));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
  });

  it('validates terminal stock journal kind, state, hash and effect quantities without mutation', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const expectedLines = [{ productId, quantity: 2 }];
    const expectedHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');

    for (const orderId of orderIds) {
      await prisma.order.create({
        data: {
          id: orderId,
          buyerId: buyer.id,
          storeId,
          status: 'CANCELLED',
          items: { create: [{ productId, quantity: 2, unitPricePaisa: 10000 }] },
        },
      });
      await prisma.orderEvent.create({
        data: {
          orderId,
          fromStatus: 'PACKED',
          toStatus: 'CANCELLED',
          actorId: buyer.id,
        },
      });
    }

    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderIds[0]}:CANCELLED`,
        storeId,
        kind: 'consume',
        status: 'pending',
        requestHash: expectedHash,
        response: { ok: true, lines: expectedLines },
      },
    });
    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderIds[1]}:CANCELLED`,
        storeId,
        kind: 'release',
        status: 'committed',
        requestHash: 'f'.repeat(64),
        response: { ok: true, lines: [{ productId, quantity: 3 }] },
      },
    });
    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderIds[2]}:CANCELLED`,
        storeId,
        kind: 'release',
        status: 'committed',
        requestHash: expectedHash,
        response: { ok: true },
      },
    });
    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderIds[3]}:CANCELLED`,
        storeId: randomUUID(),
        kind: 'release',
        status: 'committed',
        requestHash: expectedHash,
        response: { ok: true, lines: expectedLines },
      },
    });

    const stockBefore = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);

    expect(report.stuckOperations).toEqual([]);
    expect(report.discrepancies).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'stock_operation_kind_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_status_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_hash_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_quantity_mismatch' }),
      expect.objectContaining({ kind: 'stock_operation_effect_snapshot_missing' }),
      expect.objectContaining({ kind: 'stock_operation_store_mismatch' }),
    ]));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(stockBefore);
    expect(await prisma.order.findMany({
      where: { id: { in: orderIds }, storeId, status: 'CANCELLED' },
      select: { id: true, status: true },
    })).toHaveLength(4);
  });

  it('count writes an auditable adjustment; healthy store has no discrepancies', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);
    const actor = { actorId: randomUUID(), actorRole: 'manager', reason: 'opening cycle count' };
    expect(await svc.countLines(storeId, [{ productId, countedQty: 2 }], actor)).toBe(true);

    const adjustments = await prisma.inventoryAdjustment.findMany({ where: { storeId, productId } });
    expect(adjustments).toHaveLength(1);
    expect(adjustments[0]).toMatchObject({
      storeId,
      productId,
      fromQty: 5,
      toQty: 2,
      delta: -3,
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      reason: actor.reason,
    });

    const report = await svc.reconcileStore(storeId);
    expect(report.discrepancies).toEqual([]);
    expect(report.stuckOperations).toEqual([]);
  });

  it('reconciles only persisted selected lines for a partial customer return', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const secondProductId = randomUUID();
    await prisma.product.create({
      data: {
        id: secondProductId,
        storeId,
        name: 'Curd',
        pricePaisa: 9000,
        category: 'Dairy',
      },
    });
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();
    const returnedItemId = randomUUID();
    const retainedItemId = randomUUID();
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'RETURNED',
        items: {
          create: [
            { id: returnedItemId, productId, quantity: 2, unitPricePaisa: 10000 },
            { id: retainedItemId, productId: secondProductId, quantity: 3, unitPricePaisa: 9000 },
          ],
        },
      },
    });
    await prisma.orderEvent.create({
      data: {
        orderId,
        fromStatus: 'RETURN_REQUESTED',
        toStatus: 'RETURNED',
        actorId: buyer.id,
      },
    });
    await prisma.returnRequest.create({
      data: {
        orderId,
        buyerId: buyer.id,
        reasonCode: 'OTHER',
        orderItemIds: [returnedItemId],
      },
    });

    const expectedHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderId}:RETURNED:restock`,
        storeId,
        kind: 'restock',
        status: 'committed',
        requestHash: expectedHash,
        response: { ok: true, lines: [{ productId, quantity: 2 }] },
      },
    });

    const stockBefore = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toEqual([]);
    expect(report.stuckOperations).toEqual([]);
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(stockBefore);
  });

  it('a failed operation can be retried safely without hiding a committed mutation', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 1);

    const key = `journal:failed:${randomUUID()}`;
    // First attempt fails (insufficient stock) — no journal written, no movement.
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key)).toBe(false);
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(0);
    expect(await svc.getLevel(storeId, productId).then((l) => l.available)).toBe(1);

    // Replenish and retry with the SAME key — applies exactly once.
    await svc.restock(productId, storeId, 3);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key)).toBe(true);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key)).toBe(true); // replay
    expect(await svc.getLevel(storeId, productId).then((l) => l.available)).toBe(1); // 4 total - 3
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('reconciliation does not false-flag a RETURNED order that released (failed-delivery path)', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 1);
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const returnedOrder = randomUUID();
    await prisma.order.create({
      data: {
        id: returnedOrder, buyerId: buyer.id, storeId, status: 'RETURNED',
        items: { create: [{ productId, quantity: 1, unitPricePaisa: 10000 }] },
      },
    });
    await prisma.orderEvent.create({
      data: {
        orderId: returnedOrder,
        fromStatus: 'FAILED_DELIVERY',
        toStatus: 'RETURNED',
        actorId: buyer.id,
      },
    });
    // Failed-delivery reverse path: stock was HARD, then released on RETURNED.
    expect(await svc.softReserveLines(storeId, [{ productId, quantity: 1 }], undefined, buyer.id, `${returnedOrder}:SR`)).toBe(true);
    expect(await svc.promoteLines(storeId, [{ productId, quantity: 1 }], buyer.id, `${returnedOrder}:PR`)).toBe(true);
    expect(await svc.releaseLines(storeId, [{ productId, quantity: 1 }], undefined, `${returnedOrder}:RETURNED`)).toBe(true);

    const report = await svc.reconcileStore(storeId);
    expect(report.stuckOperations).toEqual([]);
    expect(report.discrepancies).toEqual([]);
  });

  it('reports an eventless legacy RETURNED journal as ambiguous even when a candidate key exists', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();
    await prisma.order.create({
      data: {
        id: orderId,
        buyerId: buyer.id,
        storeId,
        status: 'RETURNED',
        items: { create: [{ productId, quantity: 1, unitPricePaisa: 10000 }] },
      },
    });
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 1]] }))
      .digest('hex');
    await prisma.stockOperation.create({
      data: {
        operationKey: `${orderId}:RETURNED`,
        storeId,
        kind: 'release',
        status: 'committed',
        requestHash,
        response: { ok: true, lines: [{ productId, quantity: 1 }] },
      },
    });

    const report = await svc.reconcileStore(storeId);
    expect(report.stuckOperations).toEqual([]);
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'return_stock_effect_ambiguous' }),
    ]);
  });

  it('never accepts a reserve journal as proof of a release for identical stock lines', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);
    const key = `journal:cross-kind:${randomUUID()}`;
    const lines = [{ productId, quantity: 2 }];

    expect(await svc.reserveLines(storeId, lines, undefined, key)).toBe(true);
    await expect(svc.releaseLines(storeId, lines, undefined, key))
      .rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });

    // Reject before writing any slot: reserve remains applied exactly once.
    expect(await svc.getLevel(storeId, productId))
      .toEqual({ storeId, productId, available: 3, reserved: 2, consumed: 0 });
    const journal = await prisma.stockOperation.findUnique({ where: { operationKey: key } });
    expect(journal).toMatchObject({ kind: 'reserve', status: 'committed' });
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
    expect(await svc.reserveLines(storeId, lines, undefined, key)).toBe(true);
    expect((await svc.getLevel(storeId, productId)).available).toBe(3);
  });

  it('refuses a committed stock journal without a verifiable outcome', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);
    const key = `journal:corrupt:${randomUUID()}`;
    await prisma.stockOperation.create({
      data: {
        operationKey: key,
        storeId,
        kind: 'reserve',
        status: 'committed',
        requestHash: createHash('sha256')
          .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
          .digest('hex'),
        response: { lines: [{ productId, quantity: 2 }] },
      },
    });

    await expect(svc.reserveLines(
      storeId, [{ productId, quantity: 2 }], undefined, key,
    )).rejects.toMatchObject({ details: { code: 'STOCK_OPERATION_JOURNAL_INVALID' } });
    expect(await svc.getLevel(storeId, productId)).toEqual({
      storeId, productId, available: 5, reserved: 0, consumed: 0,
    });
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('a committed key reused with a different body throws an explicit conflict', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 5);
    const key = `journal:conflict:${randomUUID()}`;
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key)).toBe(true);
    await expect(
      svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key),
    ).rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });
    expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
  });

  it('a hand-injected negative balance is surfaced as a discrepancy, never corrected', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await prisma.stockSlot.create({
      data: { storeId, productId, quantity: -1, status: 'AVAILABLE' },
    });

    const before = await prisma.stockSlot.findMany({ where: { storeId, productId } });
    const report = await svc.reconcileStore(storeId);
    expect(report.discrepancies).toEqual([{ kind: 'negative_available', detail: `product ${productId}: available=-1` }]);
    // Slot untouched by reconciliation.
    expect(await prisma.stockSlot.findMany({ where: { storeId, productId } })).toEqual(before);
  });
  it('reconciles request-scoped add-items reserve and compensation journals without mutation', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    await svc.restock(productId, storeId, 5);

    const completedOrderId = randomUUID();
    const completedBaseKey = `${completedOrderId}:ADD_ITEMS:add-items-completed-0001`;
    await prisma.order.create({
      data: { id: completedOrderId, buyerId: buyer.id, storeId, status: 'SETTLED', totalPaisa: 12000 },
    });
    await prisma.orderMutationIdempotency.create({
      data: {
        orderId: completedOrderId,
        buyerId: buyer.id,
        key: 'add-items-completed-0001',
        payloadHash: 'completed-payload-hash',
        state: 'COMPLETED',
        stockOperationKey: completedBaseKey,
        pricedLines: [{ productId, quantity: 2, unitPricePaisa: 6000 }],
        baseTotalPaisa: 6000,
        addTotalPaisa: 12000,
        windowMsRemaining: 0,
        expiresAt: new Date(),
      },
    });
    expect(await svc.reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      `${completedBaseKey}:reserve`,
    )).toBe(true);

    const compensatingOrderId = randomUUID();
    const compensatingBaseKey = `${compensatingOrderId}:ADD_ITEMS:add-items-compensating-0001`;
    await prisma.order.create({
      data: { id: compensatingOrderId, buyerId: buyer.id, storeId, status: 'SETTLED', totalPaisa: 6000 },
    });
    await prisma.orderMutationIdempotency.create({
      data: {
        orderId: compensatingOrderId,
        buyerId: buyer.id,
        key: 'add-items-compensating-0001',
        payloadHash: 'compensating-payload-hash',
        state: 'COMPENSATING',
        stockOperationKey: compensatingBaseKey,
        pricedLines: [{ productId, quantity: 1, unitPricePaisa: 6000 }],
        baseTotalPaisa: 0,
        addTotalPaisa: 6000,
        windowMsRemaining: 0,
        expiresAt: new Date(),
      },
    });
    expect(await svc.reserveLines(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${compensatingBaseKey}:reserve`,
    )).toBe(true);

    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);
    expect(report.discrepancies.filter((d) => d.kind.startsWith('add_items_'))).toEqual([]);
    expect(report.stuckOperations).toEqual([
      expect.objectContaining({
        operationKey: `${compensatingBaseKey}:rollback`,
        kind: 'release',
      }),
    ]);
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);

    // Once the deterministic compensation is journalled, the read-only report
    // should no longer report an incomplete add-items effect.
    expect(await svc.releaseLines(
      storeId,
      [{ productId, quantity: 1 }],
      undefined,
      `${compensatingBaseKey}:rollback`,
    )).toBe(true);
    const recovered = await svc.reconcileStore(storeId);
    expect(recovered.discrepancies.filter((d) => d.kind.startsWith('add_items_'))).toEqual([]);
    expect(recovered.stuckOperations).toEqual([]);

    // COMPLETED mutations must not silently carry compensation journals.
    const completedRollbackKey = `${completedBaseKey}:rollback`;
    expect(await svc.releaseLines(
      storeId, [{ productId, quantity: 2 }], undefined, completedRollbackKey,
    )).toBe(true);
    const unexpectedBefore = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const unexpected = await svc.reconcileStore(storeId);
    expect(unexpected.discrepancies).toContainEqual(expect.objectContaining({
      kind: 'unexpected_add_items_compensation_operation',
      detail: expect.stringContaining('COMPLETED'),
    }));
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(unexpectedBefore);
  });

  it('reports a missing add-items reservation after PREPARED without changing stock', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const orderId = randomUUID();
    const baseKey = `${orderId}:ADD_ITEMS:add-items-missing-reserve-0001`;
    await prisma.order.create({
      data: { id: orderId, buyerId: buyer.id, storeId, status: 'SETTLED', totalPaisa: 6000 },
    });
    await prisma.orderMutationIdempotency.create({
      data: {
        orderId,
        buyerId: buyer.id,
        key: 'add-items-missing-reserve-0001',
        payloadHash: 'missing-reserve-payload-hash',
        state: 'STOCK_RESERVED',
        stockOperationKey: baseKey,
        pricedLines: [{ productId, quantity: 1, unitPricePaisa: 6000 }],
        baseTotalPaisa: 0,
        addTotalPaisa: 6000,
        windowMsRemaining: 0,
        expiresAt: new Date(),
      },
    });
    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toEqual([
      expect.objectContaining({ kind: 'add_items_stock_operation_missing' }),
    ]);
    expect(report.stuckOperations).toEqual([
      expect.objectContaining({
        operationKey: baseKey,
        kind: 'add_items_reserve_or_promote',
      }),
    ]);
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
  });

  it('detects a mature keyed reserve with no committed order and never releases HARD stock', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'created-order-lost-after-stock-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    const claimCreatedAt = new Date(Date.now() - 25 * 60_000);
    await prisma.orderCreationIdempotency.create({
      data: { buyerId: buyer.id, key, payloadHash: 'reservation-payload', createdAt: claimCreatedAt },
    });
    await svc.restock(productId, storeId, 3);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }], buyer.id, operationKey)).toBe(true);
    // Both durable records must be mature: an old claim with a new stock
    // effect is an active retry, not a safe orphan classification.
    await prisma.stockOperation.update({
      where: { operationKey },
      data: { createdAt: new Date(Date.now() - 20 * 60_000) },
    });
    const before = await svc.getLevel(storeId, productId);

    const report = await svc.reconcileStore(storeId);

    expect(report.stuckOperations).toEqual([
      expect.objectContaining({
        operationKey,
        kind: 'potential_unlinked_create_reservation',
        createdAt: claimCreatedAt.toISOString(),
      }),
    ]);
    expect(report.discrepancies).toEqual([
      expect.objectContaining({
        kind: 'potential_unlinked_create_reservation',
        detail: expect.stringContaining(operationKey),
      }),
    ]);
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
    expect(await prisma.orderCreationIdempotency.findUnique({
      where: { buyerId_key: { buyerId: buyer.id, key } },
    })).toMatchObject({ orderId: null });
  });

  it('counts only live buyer holds and atomically reserves a mixed basket once', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const { id: buyerId } = await prisma.user.create({ data: { role: 'buyer' } });
    const { id: claimId, key, payloadHash } = await prisma.orderCreationIdempotency.create({
      data: { buyerId, key: randomUUID(), payloadHash: 'mixed-cart' },
    });
    const claim = { buyerId, key, payloadHash, claimId };
    // The later SKU is deliberately short on the first attempt.
    const second = 'z-' + randomUUID();
    const lines = [{ productId, quantity: 2 }, { productId: second, quantity: 1 }];
    await svc.restock(productId, storeId, 3);
    const unit = [{ productId, quantity: 1 }];
    const other = randomUUID();
    expect(await svc.softReserveLines(storeId, unit, 60_000, buyerId)).toBe(true);
    expect(await svc.softReserveLines(storeId, unit, 60_000, other)).toBe(true);
    await prisma.stockSlot.create({
      data: { storeId, productId: second, quantity: 1, status: 'SOFT', holderKey: buyerId, reservedUntil: new Date(0) },
    });
    const available = (id: string) => svc.getBuyerStock(storeId, [productId, second], id);
    expect(await available(buyerId)).toEqual({ [productId]: { available: 1, held: 1 }, [second]: { available: 0, held: 0 } });
    expect(await available(randomUUID())).toEqual({ [productId]: { available: 1, held: 0 }, [second]: { available: 0, held: 0 } });
    expect(await svc.reserveCheckoutLines(storeId, lines, claim)).toBe(false);
    expect(await available(buyerId)).toEqual({ [productId]: { available: 1, held: 1 }, [second]: { available: 0, held: 0 } });
    expect(await prisma.stockOperation.count({ where: { storeId } })).toBe(0);

    await svc.restock(second, storeId, 1);
    const reserve = () => svc.reserveCheckoutLines(storeId, lines, claim);
    expect(await Promise.all([reserve(), reserve()])).toEqual([true, true]);
    expect(await prisma.stockOperation.findMany({ where: { storeId } })).toMatchObject([{ kind: 'reserve' }]);
    expect(await prisma.stockSlot.findMany({ where: { storeId, status: 'HARD' }, orderBy: { productId: 'asc' } }))
      .toMatchObject(lines);
    expect((await available(other))[productId]).toEqual({ held: 1, available: 0 });
  });

  it('serializes keyed checkout reservations and rejects an invalidated owner', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'fenced-reserve-' + randomUUID();
    const payloadHash = 'fenced-payload';
    const row = await prisma.orderCreationIdempotency.create({
      data: { buyerId: buyer.id, key, payloadHash },
    });
    const claim = { buyerId: buyer.id, key, payloadHash, claimId: row.id };
    const base = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    const lines = [{ productId, quantity: 1 }];
    await svc.restock(productId, storeId, 4);
    expect(await Promise.all([
      svc.reserveCheckoutLines(storeId, lines, claim),
      svc.reserveCheckoutLines(storeId, lines, claim),
    ])).toEqual([true, true]);
    expect(await svc.getLevel(storeId, productId)).toMatchObject({ available: 3, reserved: 1 });
    // A new SOFT hold must not cause a retry to switch reservation paths.
    expect(await svc.softReserveLines(storeId, lines, 60_000, buyer.id)).toBe(true);
    expect(await svc.reserveCheckoutLines(storeId, lines, claim)).toBe(true);
    expect(await prisma.stockOperation.count({ where: { operationKey: { startsWith: base } } })).toBe(1);
    const replacementId = randomUUID();
    await prisma.orderCreationIdempotency.update({ where: { id: row.id }, data: { id: replacementId } });
    const before = await svc.getLevel(storeId, productId);
    await expect(svc.reserveCheckoutLines(storeId, lines, claim))
      .rejects.toMatchObject({ details: { code: 'ORDER_CREATION_CLAIM_LOST' } });
    expect(await svc.reserveCheckoutLines(storeId, lines, { ...claim, claimId: replacementId })).toBe(true);
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
  });

  it('correlates production promote and reserve journal keys without mutating stock', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'production-create-' + randomUUID();
    const base = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    const old = new Date(Date.now() - 25 * 60_000);
    await prisma.orderCreationIdempotency.create({
      data: { buyerId: buyer.id, key, payloadHash: 'production-payload', createdAt: old },
    });
    await svc.restock(productId, storeId, 4);
    const lines = [{ productId, quantity: 1 }];
    // Seed the historical promotion effect and its exact persisted hash.
    // Reserve a unit first so the journal corresponds to real HARD stock.
    expect(await svc.reserveLines(storeId, lines, buyer.id, base + ':promote')).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey: base + ':promote' },
      data: {
        kind: 'promote',
        requestHash: createHash('sha256').update(JSON.stringify({
          storeId, lines: [[productId, 1]], holderKey: buyer.id,
        })).digest('hex'),
        createdAt: old,
      },
    });
    expect(await svc.reserveLines(storeId, lines, buyer.id, base + ':reserve')).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey: base + ':reserve' },
      data: { createdAt: old },
    });
    const before = await svc.getLevel(storeId, productId);
    const report = await svc.reconcileStore(storeId);
    expect(report.stuckOperations.map((row) => row.operationKey)).toEqual(
      expect.arrayContaining([base + ':promote', base + ':reserve']),
    );
    expect(report.discrepancies).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'multiple_unlinked_create_reservation_effects' }),
    ]));
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
    expect(await prisma.orderCreationIdempotency.findUnique({
      where: { buyerId_key: { buyerId: buyer.id, key } },
    })).toMatchObject({ orderId: null });
  });

  it('does not classify a recent in-flight claim as an orphan reservation', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'recent-create-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    await prisma.orderCreationIdempotency.create({
      data: { buyerId: buyer.id, key, payloadHash: 'recent-payload' },
    });
    await svc.restock(productId, storeId, 1);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies.filter((row) => row.kind.includes('unlinked_create'))).toEqual([]);
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
  });


  it('does not flag an old claim when its matching reserve just committed', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'old-claim-new-effect-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    await prisma.orderCreationIdempotency.create({
      data: {
        buyerId: buyer.id, key, payloadHash: 'retried-intent',
        createdAt: new Date(Date.now() - 40 * 60_000),
      },
    });
    await svc.restock(productId, storeId, 2);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);
    const before = await svc.getLevel(storeId, productId);

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies.filter((row) => row.kind.includes('unlinked_create'))).toEqual([]);
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
  });

  it('does not flag a committed order with its linked claim and mature stock journal', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'linked-order-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    const order = await prisma.order.create({
      data: {
        buyerId: buyer.id, storeId, status: 'CREATED',
        items: { create: [{ productId, quantity: 1, unitPricePaisa: 10_000 }] },
      },
    });
    await prisma.orderCreationIdempotency.create({
      data: {
        buyerId: buyer.id, key, payloadHash: 'confirmed-order',
        orderId: order.id, createdAt: new Date(Date.now() - 35 * 60_000),
      },
    });
    await svc.restock(productId, storeId, 2);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey },
      data: { createdAt: new Date(Date.now() - 30 * 60_000) },
    });

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies.filter((row) => row.kind.includes('unlinked_create'))).toEqual([]);
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
  });

  it('flags a corrupted mature stock journal as unverifiable, not an authorized release', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'corrupted-journal-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    await prisma.orderCreationIdempotency.create({
      data: {
        buyerId: buyer.id, key, payloadHash: 'corrupted-journal-intent',
        createdAt: new Date(Date.now() - 40 * 60_000),
      },
    });
    await svc.restock(productId, storeId, 2);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey },
      data: {
        createdAt: new Date(Date.now() - 30 * 60_000),
        requestHash: 'incorrect-journal-request-hash',
      },
    });
    const before = await svc.getLevel(storeId, productId);

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toContainEqual(expect.objectContaining({
      kind: 'unlinked_create_reservation_effect_unverifiable',
      detail: expect.stringContaining(operationKey),
    }));
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
  });

  it('rejects an invalid journal kind/status rather than treating it as reserved stock proof', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'invalid-reservation-journal-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    await prisma.orderCreationIdempotency.create({
      data: {
        buyerId: buyer.id, key, payloadHash: 'invalid-operation-kind',
        createdAt: new Date(Date.now() - 40 * 60_000),
      },
    });
    await svc.restock(productId, storeId, 2);
    expect(await svc.reserveLines(storeId, [{ productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey },
      data: { kind: 'release', status: 'pending', createdAt: new Date(Date.now() - 30 * 60_000) },
    });
    const before = await svc.getLevel(storeId, productId);

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toContainEqual(expect.objectContaining({
      kind: 'unlinked_create_reservation_journal_invalid',
      detail: expect.stringContaining(operationKey),
    }));
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
    expect(await svc.getLevel(storeId, productId)).toEqual(before);
  });

  it('does not correlate another store\'s reservation with this store\'s report', async () => {
    const { prisma, svc } = await load();
    const original = await seedStoreProduct();
    const different = await seedStoreProduct();
    const buyer = await prisma.user.create({ data: { id: randomUUID() } });
    const key = 'other-store-' + randomUUID();
    const operationKey = 'order:create:reserve:' + createHash('sha256').update(JSON.stringify({
      buyerId: buyer.id, key,
    })).digest('hex');
    await prisma.orderCreationIdempotency.create({
      data: {
        buyerId: buyer.id, key, payloadHash: 'other-store-intent',
        createdAt: new Date(Date.now() - 40 * 60_000),
      },
    });
    await svc.restock(original.productId, original.storeId, 1);
    expect(await svc.reserveLines(original.storeId, [{ productId: original.productId, quantity: 1 }], buyer.id, operationKey)).toBe(true);
    await prisma.stockOperation.update({
      where: { operationKey },
      data: { createdAt: new Date(Date.now() - 30 * 60_000) },
    });

    const report = await svc.reconcileStore(different.storeId);

    expect(report.discrepancies.filter((row) => row.kind.includes('unlinked_create'))).toEqual([]);
    expect(report.stuckOperations.filter((row) => row.operationKey === operationKey)).toEqual([]);
  });


  it('marks a store journal scan incomplete at the 500-row cap without changing stock', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    await svc.restock(productId, storeId, 2);
    const snapshot = await svc.getLevel(storeId, productId);
    const matureAt = new Date(Date.now() - 30 * 60_000);
    const salt = randomUUID();

    // Bulk fixture rather than 501 stock movements. It verifies the bounded
    // audit contract, not the physical reserve workflow.
    await prisma.stockOperation.createMany({
      data: Array.from({ length: 501 }, (_, index) => ({
        operationKey: 'order:create:reserve:' +
          createHash('sha256').update(salt + ':' + index).digest('hex'),
        storeId,
        kind: 'reserve',
        status: 'committed',
        requestHash: 'fixture-no-claim',
        createdAt: matureAt,
      })),
    });

    const report = await svc.reconcileStore(storeId);

    expect(report.discrepancies).toContainEqual(expect.objectContaining({
      kind: 'unlinked_create_reservation_scan_capped',
      detail: expect.stringContaining('newest 500'),
    }));
    expect(report.stuckOperations.filter((row) => row.kind === 'potential_unlinked_create_reservation')).toEqual([]);
    expect(await svc.getLevel(storeId, productId)).toEqual(snapshot);
  });


  it.each(['reserve', 'promote', 'recent', 'rollback', 'linked', 'bad-hash', 'other-store'] as const)(
    'audits substitution reservation %s without changing stock or journals',
    async (mode) => {
      const { prisma, svc } = await load();
      const { storeId, productId: sourceId } = await seedStoreProduct();
      const targetId = randomUUID();
      const buyerId = randomUUID();
      const orderId = randomUUID();
      const base = orderId + ':SUBSTITUTE:' + sourceId;
      const operationKey = base + (mode === 'promote' ? ':promote' : ':reserve');
      const matureAt = new Date(Date.now() - 20 * 60_000);
      const lines = [{ productId: targetId, quantity: 2 }];
      await prisma.product.create({ data: { id: targetId, storeId, name: 'Yogurt', pricePaisa: 10000, category: 'Dairy' } });
      await prisma.user.create({ data: { id: buyerId } });
      await prisma.order.create({
        data: { id: orderId, buyerId, storeId, status: 'PICKING', totalPaisa: 20000,
          items: { create: [{ productId: sourceId, quantity: 2, unitPricePaisa: 10000 }] } },
      });
      await svc.restock(sourceId, storeId, 2);
      expect(await svc.reserveLines(storeId, [{ productId: sourceId, quantity: 2 }])).toBe(true);
      await svc.restock(targetId, storeId, 3);
      if (mode === 'promote') {
        expect(await svc.softReserveLines(storeId, lines, 60_000, buyerId)).toBe(true);
        expect(await svc.promoteLines(storeId, lines, buyerId, operationKey)).toBe(true);
      } else {
        expect(await svc.reserveLines(storeId, lines, buyerId, operationKey)).toBe(true);
      }
      if (mode !== 'recent') {
        await prisma.stockOperation.update({ where: { operationKey }, data: { createdAt: matureAt } });
      }
      if (mode === 'bad-hash') {
        await prisma.stockOperation.update({ where: { operationKey }, data: { requestHash: 'invalid' } });
      }
      if (mode === 'rollback') {
        expect(await svc.releaseLines(storeId, lines, undefined, base + ':rollback')).toBe(true);
      }
      if (mode === 'linked') {
        await prisma.orderItem.updateMany({
          where: { orderId, productId: sourceId },
          data: { productId: targetId, substituteOfProductId: sourceId },
        });
        expect(await svc.releaseLines(storeId, [{ productId: sourceId, quantity: 2 }], undefined, base + ':release')).toBe(true);
      }
      const reportStore = mode === 'other-store' ? (await seedStoreProduct()).storeId : storeId;
      const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
      const journals = await prisma.stockOperation.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
      const items = await prisma.orderItem.findMany({ where: { orderId }, orderBy: { id: 'asc' } });

      const report = await svc.reconcileStore(reportStore);
      const findings = report.discrepancies.filter((row) => row.kind.includes('unlinked_substitution'));
      const stuck = report.stuckOperations.filter((row) => row.kind === 'potential_unlinked_substitution_reservation');
      if (mode === 'reserve' || mode === 'promote') {
        expect(findings).toEqual([expect.objectContaining({ kind: 'potential_unlinked_substitution_reservation', detail: expect.stringContaining(operationKey) })]);
        expect(stuck).toEqual([{ operationKey, kind: 'potential_unlinked_substitution_reservation', createdAt: matureAt.toISOString() }]);
      } else {
        expect(stuck).toEqual([]);
        if (mode === 'rollback') {
          expect(findings).toEqual([expect.objectContaining({ kind: 'unlinked_substitution_conflicting_journals' })]);
        } else if (mode === 'bad-hash') {
          expect(findings).toEqual([expect.objectContaining({ kind: 'unlinked_substitution_journal_invalid' })]);
        } else {
          expect(findings).toEqual([]);
        }
      }
      expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
      expect(await prisma.stockOperation.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(journals);
      expect(await prisma.orderItem.findMany({ where: { orderId }, orderBy: { id: 'asc' } })).toEqual(items);
    },
  );

  it('discloses the bounded substitution journal scan instead of declaring older effects clean', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const matureAt = new Date(Date.now() - 30 * 60_000);
    await prisma.stockOperation.createMany({
      data: Array.from({ length: 501 }, () => ({
        operationKey: randomUUID() + ':SUBSTITUTE:' + productId + ':reserve',
        storeId, kind: 'reserve', status: 'committed', requestHash: 'fixture-missing-order',
        createdAt: matureAt,
      })),
    });
    const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
    const report = await svc.reconcileStore(storeId);
    expect(report.discrepancies).toContainEqual(expect.objectContaining({ kind: 'unlinked_substitution_reservation_scan_capped' }));
    expect(report.discrepancies.filter((row) => row.kind === 'unlinked_substitution_order_unverifiable')).toHaveLength(500);
    expect(report.stuckOperations.filter((row) => row.kind === 'potential_unlinked_substitution_reservation')).toEqual([]);
    expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
  });

});

describe('transaction-scoped substitution stock effects (real PG)', () => {
  it.each(['available', 'soft', 'caller-abort', 'replacement-shortage', 'original-shortage'] as const)(
    'commits both journals or neither: %s', async (mode) => {
      const { prisma, svc } = await load();
      const storeId = randomUUID();
      const ids = [randomUUID(), randomUUID()].sort();
      // Force the first stock effect to succeed before the second shortage.
      const productId = ids[mode === 'original-shortage' ? 1 : 0]!;
      const replacement = ids[mode === 'original-shortage' ? 0 : 1]!;
      const holder = randomUUID();
      const key = randomUUID() + ':SUBSTITUTE:' + productId;
      try {
        await prisma.store.create({ data: { id: storeId, name: 'atomic-swap-' + storeId } });
        await prisma.product.createMany({ data: [productId, replacement].map(id =>
          ({ id, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' })) });
        expect(await svc.restock(productId, storeId, 10)).toBe(true);
        expect(await svc.restock(replacement, storeId, mode === 'replacement-shortage' ? 1 : 10)).toBe(true);
        if (mode !== 'original-shortage') expect(await svc.reserveLines(storeId, [{ productId, quantity: 2 }])).toBe(true);
        if (mode === 'soft') expect(await svc.softReserveLines(storeId, [{ productId: replacement, quantity: 2 }], 60_000, holder)).toBe(true);
        const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
        const run = () => prisma.$transaction(async tx => {
          await svc.swapOrderStockInTransaction(tx, storeId, productId, replacement, 2, holder, key);
          if (mode === 'caller-abort') throw new Error('simulated order write failure');
        });
        const journals = () => prisma.stockOperation.findMany({
          where: { operationKey: { in: [key + ':reserve', key + ':promote', key + ':release'] } },
          select: { operationKey: true, kind: true, status: true },
          orderBy: { operationKey: 'asc' },
        });
        if (mode === 'caller-abort' || mode === 'replacement-shortage' || mode === 'original-shortage') {
          await expect(run()).rejects.toThrow();
          expect(await journals()).toEqual([]);
          expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
        } else {
          await run();
          const reserveKind = mode === 'soft' ? 'promote' : 'reserve';
          expect(await journals()).toEqual([
            { operationKey: key + ':' + reserveKind, kind: reserveKind, status: 'committed' },
            { operationKey: key + ':release', kind: 'release', status: 'committed' },
          ].sort((a, b) => a.operationKey < b.operationKey ? -1 : 1));
          expect(await svc.getLevel(storeId, productId)).toMatchObject({ available: 10, reserved: 0 });
          expect(await svc.getLevel(storeId, replacement)).toMatchObject({ available: 8, reserved: 2 });
          await expect(run()).rejects.toMatchObject({ details: { code: 'STOCK_OPERATION_JOURNAL_INVALID' } });
          // Committed Order recovery uses the existing effect keys, not a new swap.
          expect(await svc.reserveOrderLines(storeId, [{ productId: replacement, quantity: 2 }], holder, key)).toBe(true);
          expect(await svc.releaseLines(storeId, [{ productId, quantity: 2 }], undefined, key + ':release')).toBe(true);
          expect(await journals()).toHaveLength(2);
          expect(await svc.getLevel(storeId, productId)).toMatchObject({ available: 10, reserved: 0 });
          expect(await svc.getLevel(storeId, replacement)).toMatchObject({ available: 8, reserved: 2 });
        }
      } finally {
        await prisma.stockOperation.deleteMany({ where: { storeId } });
        await prisma.stockSlot.deleteMany({ where: { storeId } });
        await prisma.product.deleteMany({ where: { storeId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
      }
    },
  );
});

describe('atomic substitution expired replacement holds (real PG)', () => {
  it.each(['expired-reclaim', 'live-shortage', 'abort-after-reclaim'] as const)(
    'scopes expiry recovery to replacement and rolls back on failure: %s', async (mode) => {
      const { prisma, svc } = await load();
      const storeId = randomUUID();
      const [original, replacement, unrelated] = [randomUUID(), randomUUID(), randomUUID()] as const;
      const holder = randomUUID();
      const liveHolder = randomUUID();
      const key = randomUUID() + ':SUBSTITUTE:' + original;
      try {
        await prisma.store.create({ data: { id: storeId, name: 'expiry-swap-' + storeId } });
        await prisma.product.createMany({ data: [original, replacement, unrelated].map(id =>
          ({ id, storeId, name: 'Milk', pricePaisa: 5_000, category: 'Dairy' })) });
        for (const productId of [original, replacement, unrelated]) {
          expect(await svc.restock(productId, storeId, 4)).toBe(true);
        }
        expect(await svc.reserveLines(storeId, [{ productId: original, quantity: 2 }])).toBe(true);
        // Set up holds while all are live, then backdate inside the swap
        // transaction below so no external sweep can reclaim the fixture.
        expect(await svc.softReserveLines(storeId, [{ productId: replacement, quantity: 2 }], 60_000, holder)).toBe(true);
        expect(await svc.softReserveLines(storeId, [{ productId: replacement, quantity: 2 }], 60_000, liveHolder)).toBe(true);
        expect(await svc.softReserveLines(storeId, [{ productId: unrelated, quantity: 2 }], 60_000, holder)).toBe(true);
        const past = new Date(Date.now() - 60_000);
        const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
        // Request under a different holder: neither live cart hold belongs
        // to the substitution and must not be promoted.
        const buyer = randomUUID();
        // Backdate inside the swap transaction: the monolith's 15s soft-hold
        // sweep runs in its own transaction and would otherwise reclaim the
        // fixture before this transaction aborts.
        const run = () => prisma.$transaction(async tx => {
          await tx.stockSlot.updateMany({
            where: { storeId, productId: { in: mode === 'live-shortage' ? [unrelated] : [replacement, unrelated] },
              status: 'SOFT', holderKey: holder },
            data: { reservedUntil: past },
          });
          await svc.swapOrderStockInTransaction(tx, storeId, original, replacement, 2, buyer, key);
          if (mode === 'abort-after-reclaim') throw new Error('abort after expiry reclaim');
        });
        if (mode === 'expired-reclaim') {
          await run();
          const after = await prisma.stockSlot.findMany({ where: { storeId } });
          expect(after.find(row => row.productId === replacement && row.status === 'HARD')?.quantity).toBe(2);
          expect(after.find(row => row.productId === replacement && row.status === 'AVAILABLE')?.quantity).toBe(0);
          expect(after.find(row => row.productId === replacement && row.status === 'SOFT' && row.holderKey === liveHolder))
            .toEqual(before.find(row => row.productId === replacement && row.status === 'SOFT' && row.holderKey === liveHolder));
          expect(after.find(row => row.productId === replacement && row.status === 'SOFT' && row.holderKey === holder)).toBeUndefined();
          const unrelatedAfter = after.filter(row => row.productId === unrelated)
            .sort((a,b) => a.id.localeCompare(b.id));
          const unrelatedBefore = before.filter(row => row.productId === unrelated)
            .sort((a,b) => a.id.localeCompare(b.id));
          expect(unrelatedAfter).toMatchObject(unrelatedBefore.map(row => ({
            id: row.id, storeId: row.storeId, productId: row.productId,
            status: row.status, quantity: row.quantity, holderKey: row.holderKey,
            createdAt: row.createdAt,
            // Only the holder's SOFT hold is backdated; updatedAt is excluded
            // because that deliberate update legitimately refreshes it.
            reservedUntil: row.status === 'SOFT' ? past : row.reservedUntil,
          })));
          expect(await svc.getLevel(storeId, original)).toMatchObject({ available: 4, reserved: 0 });
          expect(await prisma.stockOperation.count({ where: { storeId, operationKey: { in: [key + ':reserve', key + ':release'] } } })).toBe(2);
          expect(await svc.reserveOrderLines(storeId, [{ productId: replacement, quantity: 2 }], buyer, key)).toBe(true);
          expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } }))
            .toEqual([...after].sort((a,b) => a.id < b.id ? -1 : 1));
        } else {
          if (mode === 'live-shortage') await expect(run()).rejects.toMatchObject({ details: { code: 'SUBSTITUTE_OUT_OF_STOCK' } });
          else await expect(run()).rejects.toThrow('abort after expiry reclaim');
          expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
          expect(await prisma.stockOperation.count({ where: { storeId } })).toBe(0);
        }
      } finally {
        await prisma.stockOperation.deleteMany({ where: { storeId } });
        await prisma.stockSlot.deleteMany({ where: { storeId } });
        await prisma.product.deleteMany({ where: { storeId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
      }
    },
  );
});

describe('SOFT hold expiry and keyed partial movements (real PG)', () => {
  it.each(['release', 'promote'] as const)(
    'preserves the remaining holder expiry after a keyed partial %s and replay', async (mode) => {
      const { prisma, svc } = await load();
      const { storeId, productId } = await seedStoreProduct();
      const holder = randomUUID();
      const other = randomUUID();
      const key = randomUUID();
      const lines = [{ productId, quantity: 1 }];
      try {
        expect(await svc.restock(productId, storeId, 5)).toBe(true);
        expect(await svc.softReserveLines(storeId, [{ productId, quantity: 3 }], 600_000, holder)).toBe(true);
        expect(await svc.softReserveLines(storeId, lines, 600_000, other)).toBe(true);
        const readHold = (holderKey: string) => prisma.stockSlot.findFirstOrThrow({
          where: { storeId, productId, status: 'SOFT', holderKey },
        });
        const before = await readHold(holder);
        const otherBefore = await readHold(other);
        expect(before.reservedUntil).not.toBeNull();
        const move = () => mode === 'release'
          ? svc.releaseSoftLines(storeId, lines, holder, key)
          : svc.promoteLines(storeId, lines, holder, key);
        expect(await move()).toBe(true);
        expect(await move()).toBe(true);
        const after = await readHold(holder);
        expect(after.quantity).toBe(2);
        expect(after.reservedUntil).toEqual(before.reservedUntil);
        expect(await readHold(other)).toEqual(otherBefore);
        expect(await prisma.stockOperation.count({ where: { storeId, operationKey: key } })).toBe(1);
        // Advance only this holder's persisted expiry; keep the other cart live.
        const now = new Date();
        await prisma.stockSlot.update({
          where: { id: after.id },
          data: { reservedUntil: new Date(now.getTime() - 1000) },
        });
        // The background sweeper may also reclaim this row. Assert the durable
        // scoped result, not the number of rows handled by this invocation.
        await svc.expireSoftReservations(now, { storeId, productIds: [productId] });
        expect(await prisma.stockSlot.findFirst({
          where: { storeId, productId, status: 'SOFT', holderKey: holder },
        })).toBeNull();
        expect(await readHold(other)).toEqual(otherBefore);
        const level = await svc.getLevel(storeId, productId);
        expect(level).toMatchObject(mode === 'release'
          ? { available: 4, reserved: 1, consumed: 0 }
          : { available: 3, reserved: 2, consumed: 0 });
      } finally {
        await prisma.stockOperation.deleteMany({ where: { storeId } });
        await prisma.stockSlot.deleteMany({ where: { storeId } });
        await prisma.product.deleteMany({ where: { storeId } });
        await prisma.store.deleteMany({ where: { id: storeId } });
      }
    },
  );

  it('refuses promotion of a legacy positive SOFT row with no expiry', async () => {
    const { prisma, svc } = await load();
    const { storeId, productId } = await seedStoreProduct();
    const holder = randomUUID();
    const key = randomUUID();
    try {
      expect(await svc.restock(productId, storeId, 3)).toBe(true);
      expect(await svc.softReserveLines(storeId, [{ productId, quantity: 2 }], 600_000, holder)).toBe(true);
      await prisma.stockSlot.updateMany({
        where: { storeId, productId, status: 'SOFT', holderKey: holder },
        data: { reservedUntil: null },
      });
      const before = await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } });
      expect(await svc.promoteLines(storeId, [{ productId, quantity: 1 }], holder, key)).toBe(false);
      expect(await prisma.stockSlot.findMany({ where: { storeId }, orderBy: { id: 'asc' } })).toEqual(before);
      expect(await prisma.stockOperation.count({ where: { storeId, operationKey: key } })).toBe(0);
    } finally {
      await prisma.stockOperation.deleteMany({ where: { storeId } });
      await prisma.stockSlot.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
  });
});
