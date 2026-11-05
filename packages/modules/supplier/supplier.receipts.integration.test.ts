/**
 * Supplier receipt lifecycle — REAL PostgreSQL proofs (disposable test DB).
 * Exercises row-lock serialization, cumulative reservations, and recovery
 * through the actual inventory StockOperation journal.
 *
 * Env: TEST_DATABASE_URL; never runs against the developer database.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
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
    throw new Error('supplier.receipts.integration requires isolated TEST_DATABASE_URL');
  }
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI validates isolation before starting the integration suite.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('supplier.receipts.integration refuses the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

const load = async () => {
  const [db, supplier, inventory] = await Promise.all([
    import('@faltu/db'),
    import('./src/service.js'),
    import('../inventory/src/service.js'),
  ]);
  return { prisma: db.prisma, supplier, inventory };
};

afterAll(async () => {
  const { prisma } = await load();
  await prisma.$disconnect();
});

const cleanupTasks: Array<() => Promise<void>> = [];
afterEach(async () => {
  const tasks = cleanupTasks.splice(0);
  for (const cleanup of tasks) await cleanup();
});

type ReceiptApplier = (
  storeId: string,
  lines: { productId: string; quantity: number }[],
  operationKey: string,
) => Promise<boolean>;

async function seedRequest(quantity: number) {
  const { prisma, supplier, inventory } = await load();
  const storeId = randomUUID();
  const productId = randomUUID();
  await prisma.store.create({ data: { id: storeId, name: `supplier-int-${storeId}` } });
  await prisma.product.create({
    data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' },
  });
  const request = await supplier.createReplenishment({ storeId, productId, quantity });
  const applyReceipt = (id: string) => async (
    targetStoreId: string,
    lines: { productId: string; quantity: number }[],
    operationKey: string,
  ) => {
    const ok = await inventory.restockLines(targetStoreId, lines, undefined, operationKey);
    if (!ok) throw new Error(`restock failed for ${id}`);
    return true;
  };
  const cleanup = async () => {
    await prisma.stockOperation.deleteMany({ where: { storeId } });
    await prisma.inventoryAdjustment.deleteMany({ where: { storeId } });
    await prisma.stockSlot.deleteMany({ where: { storeId } });
    await prisma.inboundReceipt.deleteMany({ where: { requestId: request.id } });
    await prisma.replenishmentRequest.deleteMany({ where: { id: request.id } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.store.deleteMany({ where: { id: storeId } });
  };
  cleanupTasks.push(cleanup);
  return {
    storeId,
    productId,
    request,
    receive: (receiptId: string, qty: number, override?: ReceiptApplier) =>
      supplier.receiveReplenishment(
        { requestId: request.id, receiptId, quantity: qty },
        { applyReceipt: override ?? applyReceipt(receiptId) },
      ),
    getLevel: () => inventory.getLevel(storeId, productId),
    prisma,
    supplier,
    inventory,
  };
}

describe('supplier receipts (real PostgreSQL)', () => {
  it('accumulates multiple partial receipts and closes only at exact completion', async () => {
    const ctx = await seedRequest(10);
    await ctx.receive(randomUUID(), 4);
    const afterPartial = await ctx.prisma.replenishmentRequest.findUnique({ where: { id: ctx.request.id } });
    expect(afterPartial?.status).toBe('OPEN');
    const partialView = (await ctx.supplier.listReplenishments({ storeId: ctx.storeId }))[0];
    expect(partialView).toMatchObject({
      receivedQuantity: 4,
      pendingQuantity: 0,
      remainingQuantity: 6,
      pendingReceipts: [],
    });
    await ctx.receive(randomUUID(), 6);
    const completed = await ctx.prisma.replenishmentRequest.findUnique({ where: { id: ctx.request.id } });
    expect(completed?.status).toBe('RECEIVED');
    const completedView = (await ctx.supplier.listReplenishments({ storeId: ctx.storeId }))[0];
    expect(completedView).toMatchObject({
      receivedQuantity: 10,
      pendingQuantity: 0,
      remainingQuantity: 0,
      pendingReceipts: [],
    });
    expect((await ctx.getLevel()).available).toBe(10);
    expect(await ctx.prisma.inboundReceipt.aggregate({
      where: { requestId: ctx.request.id, status: 'COMMITTED' },
      _sum: { quantity: true },
    })).toMatchObject({ _sum: { quantity: 10 } });
  });

  it('rejects cumulative over-receipt even when each individual receipt is below requested quantity', async () => {
    const ctx = await seedRequest(10);
    await ctx.receive(randomUUID(), 6);
    await expect(ctx.receive(randomUUID(), 5)).rejects.toMatchObject({
      details: { code: 'RECEIPT_OVER_QUANTITY', remaining: 4 },
    });
    expect((await ctx.getLevel()).available).toBe(6);
    expect(await ctx.prisma.inboundReceipt.count({ where: { requestId: ctx.request.id } })).toBe(1);
  });

  it('serializes concurrent receipts so only the remaining quantity can be claimed', async () => {
    const ctx = await seedRequest(10);
    const results = await Promise.allSettled([
      ctx.receive(randomUUID(), 6),
      ctx.receive(randomUUID(), 6),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await ctx.getLevel()).available).toBe(6);
    const total = await ctx.prisma.inboundReceipt.aggregate({
      where: { requestId: ctx.request.id, status: { in: ['PENDING', 'COMMITTED'] } },
      _sum: { quantity: true },
    });
    expect(total._sum.quantity).toBe(6);
  });

  it('same receipt id replays without applying stock twice and rejects a changed payload', async () => {
    const ctx = await seedRequest(10);
    const receiptId = randomUUID();
    const first = await ctx.receive(receiptId, 5);
    const replay = await ctx.receive(receiptId, 5);
    expect(replay).toEqual(first);
    await expect(ctx.receive(receiptId, 4)).rejects.toMatchObject({
      details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' },
    });
    expect((await ctx.getLevel()).available).toBe(5);
    expect(await ctx.prisma.inboundReceipt.count({ where: { id: receiptId } })).toBe(1);
  });

  it('recovers after stock committed but process failed before receipt finalization', async () => {
    const ctx = await seedRequest(10);
    const receiptId = randomUUID();
    let failAfterStockCommit = true;
    const crashOnce = async (
      storeId: string,
      lines: { productId: string; quantity: number }[],
      operationKey: string,
    ) => {
      const ok = await ctx.inventory.restockLines(storeId, lines, undefined, operationKey);
      if (!ok) return false;
      if (failAfterStockCommit) {
        failAfterStockCommit = false;
        throw new Error('simulated process crash after inventory commit');
      }
      return true;
    };
    await expect(ctx.receive(receiptId, 5, crashOnce)).rejects.toThrow('simulated process crash');
    const pending = await ctx.prisma.inboundReceipt.findUnique({ where: { id: receiptId } });
    expect(pending?.status).toBe('PENDING');
    const pendingView = (await ctx.supplier.listReplenishments({ storeId: ctx.storeId }))[0];
    expect(pendingView).toMatchObject({
      receivedQuantity: 0,
      pendingQuantity: 5,
      remainingQuantity: 5,
      pendingReceipts: [{ id: receiptId, quantity: 5 }],
    });
    expect((await ctx.getLevel()).available).toBe(5);

    await ctx.receive(receiptId, 5, crashOnce);
    const committed = await ctx.prisma.inboundReceipt.findUnique({ where: { id: receiptId } });
    expect(committed?.status).toBe('COMMITTED');
    expect((await ctx.getLevel()).available).toBe(5);
    expect(await ctx.prisma.stockOperation.count({
      where: { operationKey: `supplier-receipt:${receiptId}` },
    })).toBe(1);
  });
});
