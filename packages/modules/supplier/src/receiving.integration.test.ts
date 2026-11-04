/**
 * Replenishment receiving — PostgreSQL row-lock and inventory journal proofs.
 * Requires the isolated TEST_DATABASE_URL used by vitest.integration.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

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
    throw new Error('supplier.receiving.integration requires an isolated TEST_DATABASE_URL');
  }
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; the integration test guard validated the isolated URL.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('supplier.receiving.integration refuses to run against the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

let prisma: (typeof import('@faltu/db'))['prisma'];
let receive: typeof import('./service.js')['receiveReplenishment'];
let restockLines: typeof import('../../inventory/src/service.js')['restockLines'];
let getLevel: typeof import('../../inventory/src/service.js')['getLevel'];

beforeAll(async () => {
  const [db, supplier, inventory] = await Promise.all([
    import('@faltu/db'),
    import('./service.js'),
    import('../../inventory/src/service.js'),
  ]);
  prisma = db.prisma;
  receive = supplier.receiveReplenishment;
  restockLines = inventory.restockLines;
  getLevel = inventory.getLevel;
});

afterAll(async () => {
  await prisma?.$disconnect();
});

async function seedRequest(quantity: number): Promise<{
  storeId: string;
  productId: string;
  requestId: string;
}> {
  const storeId = randomUUID();
  const productId = randomUUID();
  const requestId = randomUUID();
  await prisma.store.create({ data: { id: storeId, name: `supplier-int-${storeId}` } });
  await prisma.product.create({
    data: { id: productId, storeId, name: 'Integration SKU', pricePaisa: 10000, category: 'Test' },
  });
  await prisma.replenishmentRequest.create({
    data: { id: requestId, storeId, productId, quantity, status: 'OPEN' },
  });
  return { storeId, productId, requestId };
}

const apply = (storeId: string, lines: { productId: string; quantity: number }[], key: string) =>
  restockLines(storeId, lines, undefined, key);

describe('supplier receipt transaction (real PostgreSQL)', () => {
  it('serializes concurrent claims and enforces the cumulative remaining quantity', async () => {
    const { storeId, productId, requestId } = await seedRequest(10);
    const outcomes = await Promise.allSettled([
      receive({ requestId, receiptId: randomUUID(), quantity: 6 }, { applyReceipt: apply }),
      receive({ requestId, receiptId: randomUUID(), quantity: 6 }, { applyReceipt: apply }),
    ]);
    expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((x) => x.status === 'rejected')).toHaveLength(1);

    const receipts = await prisma.inboundReceipt.findMany({ where: { requestId } });
    expect(receipts.reduce((sum, receipt) => sum + receipt.quantity, 0)).toBe(6);
    expect(await getLevel(storeId, productId)).toMatchObject({
      storeId, productId, available: 6, reserved: 0, consumed: 0,
    });
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: requestId } }))?.status).toBe('OPEN');

    const remainder = await receive({
      requestId, receiptId: randomUUID(), quantity: 4,
    }, { applyReceipt: apply });
    expect(remainder.status).toBe('APPLIED');
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: requestId } }))?.status).toBe('RECEIVED');
    expect((await getLevel(storeId, productId)).available).toBe(10);
    expect(await prisma.inboundReceipt.aggregate({
      where: { requestId }, _sum: { quantity: true },
    })).toMatchObject({ _sum: { quantity: 10 } });
  });

  it('replays the same receipt without restocking twice and closes after exact completion', async () => {
    const { storeId, productId, requestId } = await seedRequest(8);
    const receiptId = randomUUID();
    await receive({ requestId, receiptId, quantity: 5 }, { applyReceipt: apply });
    await receive({ requestId, receiptId, quantity: 5 }, { applyReceipt: apply });
    expect((await getLevel(storeId, productId)).available).toBe(5);
    expect(await prisma.inboundReceipt.count({ where: { requestId } })).toBe(1);

    await receive({ requestId, receiptId: randomUUID(), quantity: 3 }, { applyReceipt: apply });
    expect((await getLevel(storeId, productId)).available).toBe(8);
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: requestId } }))?.status).toBe('RECEIVED');
    expect(await prisma.inboundReceipt.count({ where: { requestId } })).toBe(2);
  });

  it('recovers a crash after stock commit using the durable inventory operation key', async () => {
    const { storeId, productId, requestId } = await seedRequest(7);
    const receiptId = randomUUID();
    let crashAfterCommit = true;
    const crashOnce = async (
      targetStoreId: string,
      lines: { productId: string; quantity: number }[],
      key: string,
    ) => {
      const result = await apply(targetStoreId, lines, key);
      if (crashAfterCommit) {
        crashAfterCommit = false;
        throw new Error('simulated process crash after inventory commit');
      }
      return result;
    };

    await expect(receive(
      { requestId, receiptId, quantity: 7 },
      { applyReceipt: crashOnce },
    )).rejects.toThrow('simulated process crash');

    expect((await getLevel(storeId, productId)).available).toBe(7);
    expect((await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))?.status).toBe('PENDING');

    const recovered = await receive(
      { requestId, receiptId, quantity: 7 },
      { applyReceipt: apply },
    );
    expect(recovered.status).toBe('APPLIED');
    expect((await getLevel(storeId, productId)).available).toBe(7);
    expect((await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))?.status).toBe('APPLIED');
    expect((await prisma.replenishmentRequest.findUnique({ where: { id: requestId } }))?.status).toBe('RECEIVED');
    expect(await prisma.stockOperation.count({ where: { operationKey: `supplier-receipt:${receiptId}` } })).toBe(1);
  });
});
