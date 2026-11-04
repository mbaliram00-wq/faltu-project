/**
 * Supplier receiving integrity — real PostgreSQL proof against a disposable DB.
 *
 * Covers cumulative partial receipts, over-receipt, concurrent claims,
 * same-receipt replay, and crash/retry after the stock journal commits.
 * Never run this suite against a developer database.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
    throw new Error('supplier.receipts.integration requires an isolated TEST_DATABASE_URL whose name contains "test"');
  }
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; the integration setup already validated both URLs.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('supplier.receipts.integration refuses to run against the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

const load = async () => {
  const [db, supplier, inventory] = await Promise.all([
    import('@faltu/db'),
    import('./service.js'),
    import('../../inventory/src/service.js'),
  ]);
  return { prisma: db.prisma, supplier, inventory };
};

afterAll(async () => {
  const { prisma } = await load();
  await prisma.$disconnect();
});

type Fixture = { storeId: string; productId: string; requestId: string };

async function seedRequest(quantity: number): Promise<Fixture> {
  const { prisma } = await load();
  const storeId = randomUUID();
  const productId = randomUUID();
  const requestId = randomUUID();
  await prisma.store.create({
    data: { id: storeId, name: `supplier-integration-${storeId}` },
  });
  await prisma.product.create({
    data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000, category: 'Dairy' },
  });
  await prisma.replenishmentRequest.create({
    data: { id: requestId, storeId, productId, quantity },
  });
  return { storeId, productId, requestId };
}

async function receive(
  fixture: Fixture,
  quantity: number,
  receiptId = randomUUID(),
): Promise<Awaited<ReturnType<(typeof import('./service.js'))['receiveReplenishment']>>> {
  const { supplier, inventory } = await load();
  return supplier.receiveReplenishment(
    { requestId: fixture.requestId, quantity, receiptId },
    {
      isMenuStore: async () => false,
      applyReceipt: (storeId, lines, operationKey) =>
        inventory.restockLines(storeId, lines, undefined, operationKey),
    },
  );
}

describe('supplier receipt accounting (real PostgreSQL)', () => {
  it('accumulates partial receipts and closes only at the exact requested quantity', async () => {
    const { prisma, inventory } = await load();
    const fixture = await seedRequest(10);
    await receive(fixture, 6, randomUUID());
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: fixture.requestId } }))?.status).toBe('OPEN');

    await receive(fixture, 4, randomUUID());
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: fixture.requestId } }))?.status).toBe('RECEIVED');
    expect(await prisma.inboundReceipt.aggregate({
      where: { requestId: fixture.requestId, status: 'COMMITTED' },
      _sum: { quantity: true },
    })).toMatchObject({ _sum: { quantity: 10 } });
    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(10);
  });

  it('rejects cumulative over-receipt without changing inventory', async () => {
    const { prisma, inventory } = await load();
    const fixture = await seedRequest(10);
    await receive(fixture, 6, randomUUID());
    await expect(receive(fixture, 5, randomUUID())).rejects.toMatchObject({
      details: { code: 'RECEIPT_OVER_QUANTITY', remaining: 4 },
    });
    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(6);
    expect(await prisma.inboundReceipt.count({ where: { requestId: fixture.requestId } })).toBe(1);
  });

  it('serializes concurrent receipt claims so only one 6-unit claim can win against a 10-unit request', async () => {
    const { prisma, inventory } = await load();
    const fixture = await seedRequest(10);
    const results = await Promise.allSettled([
      receive(fixture, 6, randomUUID()),
      receive(fixture, 6, randomUUID()),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(6);
    expect(await prisma.inboundReceipt.aggregate({
      where: { requestId: fixture.requestId, status: { in: ['PENDING', 'COMMITTED'] } },
      _sum: { quantity: true },
    })).toMatchObject({ _sum: { quantity: 6 } });
  });

  it('replays the same receipt id without restocking twice', async () => {
    const { prisma, inventory } = await load();
    const fixture = await seedRequest(10);
    const receiptId = randomUUID();
    await receive(fixture, 3, receiptId);
    await receive(fixture, 3, receiptId);

    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(3);
    expect(await prisma.stockOperation.count({
      where: { operationKey: `supplier-receipt:${receiptId}` },
    })).toBe(1);
    expect(await prisma.inboundReceipt.count({ where: { id: receiptId } })).toBe(1);
  });

  it('recovers after stock commits but the receipt finalization crashes', async () => {
    const { prisma, inventory, supplier } = await load();
    const fixture = await seedRequest(8);
    const receiptId = randomUUID();
    let firstAttempt = true;

    await expect(supplier.receiveReplenishment(
      { requestId: fixture.requestId, quantity: 4, receiptId },
      {
        isMenuStore: async () => false,
        applyReceipt: async (storeId, lines, operationKey) => {
          const ok = await inventory.restockLines(storeId, lines, undefined, operationKey);
          if (firstAttempt) {
            firstAttempt = false;
            throw new Error('simulated process crash after durable stock commit');
          }
          return ok;
        },
      },
    )).rejects.toThrow('simulated process crash');

    expect((await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))?.status).toBe('PENDING');
    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(4);

    await receive(fixture, 4, receiptId);
    expect((await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))?.status).toBe('COMMITTED');
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: fixture.requestId } }))?.status).toBe('OPEN');
    expect((await inventory.getLevel(fixture.storeId, fixture.productId)).available).toBe(4);
    expect(await prisma.stockOperation.count({
      where: { operationKey: `supplier-receipt:${receiptId}` },
    })).toBe(1);
  });

  it('rejects reusing a receipt id with a different payload', async () => {
    const fixture = await seedRequest(10);
    const receiptId = randomUUID();
    await receive(fixture, 3, receiptId);
    await expect(receive(fixture, 4, receiptId)).rejects.toMatchObject({
      details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' },
    });
  });
});
