/**
 * Supplier receipt concurrency and recovery proofs against disposable PostgreSQL.
 * Run with the repository's isolated TEST_DATABASE_URL integration setup.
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
    throw new Error('supplier.integration requires isolated TEST_DATABASE_URL');
  }
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI validates both URLs before invoking the integration suite.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('supplier.integration refuses to run against the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

const load = async () => {
  const [db, service] = await Promise.all([import('@faltu/db'), import('./service.js')]);
  return { prisma: db.prisma, service };
};

async function seedRequest(quantity: number) {
  const { prisma } = await load();
  const storeId = randomUUID();
  await prisma.store.create({ data: { id: storeId, name: `supplier-int-${storeId}` } });
  const request = await prisma.replenishmentRequest.create({
    data: { storeId, productId: randomUUID(), quantity },
  });
  return {
    storeId,
    requestId: request.id,
    async cleanup() {
      await prisma.inboundReceipt.deleteMany({ where: { requestId: request.id } });
      await prisma.replenishmentRequest.deleteMany({ where: { id: request.id } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    },
  };
}

afterAll(async () => {
  const { prisma } = await load();
  await prisma.$disconnect();
});

describe('supplier inbound receipts (real PostgreSQL)', () => {
  it('accepts multiple partial receipts and closes only at cumulative exact quantity', async () => {
    const { service } = await load();
    const fixture = await seedRequest(10);
    try {
      const applyReceipt = async () => true;
      await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 4 },
        { applyReceipt },
      );
      const second = await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 6 },
        { applyReceipt },
      );
      expect(second.quantity).toBe(6);
      const { prisma } = await load();
      expect(await prisma.replenishmentRequest.findUnique({ where: { id: fixture.requestId } }))
        .toMatchObject({ status: 'RECEIVED' });
      expect(await prisma.inboundReceipt.aggregate({
        where: { requestId: fixture.requestId, status: 'COMMITTED' },
        _sum: { quantity: true },
      })).toMatchObject({ _sum: { quantity: 10 } });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects cumulative overage even when each individual receipt is below requested quantity', async () => {
    const { service } = await load();
    const fixture = await seedRequest(10);
    try {
      await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 6 },
        { applyReceipt: async () => true },
      );
      await expect(service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 5 },
        { applyReceipt: async () => true },
      )).rejects.toMatchObject({ details: { code: 'RECEIPT_OVER_QUANTITY' } });
      const { prisma } = await load();
      expect(await prisma.inboundReceipt.count({ where: { requestId: fixture.requestId } })).toBe(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('serializes concurrent receipts competing for the remaining quantity', async () => {
    const { service } = await load();
    const fixture = await seedRequest(10);
    try {
      const results = await Promise.allSettled([
        service.receiveReplenishment(
          { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 6 },
          { applyReceipt: async () => true },
        ),
        service.receiveReplenishment(
          { requestId: fixture.requestId, receiptId: randomUUID(), quantity: 6 },
          { applyReceipt: async () => true },
        ),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
      const { prisma } = await load();
      const aggregate = await prisma.inboundReceipt.aggregate({
        where: { requestId: fixture.requestId, status: { in: ['PENDING', 'COMMITTED'] } },
        _sum: { quantity: true },
      });
      expect(aggregate._sum.quantity).toBe(6);
    } finally {
      await fixture.cleanup();
    }
  });

  it('same receipt id and payload retry does not apply stock twice', async () => {
    const { service } = await load();
    const fixture = await seedRequest(10);
    const receiptId = randomUUID();
    let stockApplications = 0;
    const applied = new Set<string>();
    const applyReceipt = async (_storeId: string, _lines: { productId: string; quantity: number }[], key: string) => {
      if (!applied.has(key)) {
        applied.add(key);
        stockApplications++;
      }
      return true;
    };
    try {
      await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId, quantity: 5 },
        { applyReceipt },
      );
      await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId, quantity: 5 },
        { applyReceipt },
      );
      expect(stockApplications).toBe(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('recovers after stock was applied but the receipt commit response was lost', async () => {
    const { service } = await load();
    const fixture = await seedRequest(10);
    const receiptId = randomUUID();
    let stockApplications = 0;
    const applied = new Set<string>();
    let simulateLostResponse = true;
    const applyReceipt = async (_storeId: string, _lines: { productId: string; quantity: number }[], key: string) => {
      if (!applied.has(key)) {
        applied.add(key);
        stockApplications++;
      }
      if (simulateLostResponse) {
        simulateLostResponse = false;
        throw new Error('simulated process failure after durable stock commit');
      }
      return true;
    };
    try {
      await expect(service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId, quantity: 5 },
        { applyReceipt },
      )).rejects.toThrow('simulated process failure');
      const { prisma } = await load();
      expect(await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))
        .toMatchObject({ status: 'PENDING' });
      await service.receiveReplenishment(
        { requestId: fixture.requestId, receiptId, quantity: 5 },
        { applyReceipt },
      );
      expect(stockApplications).toBe(1);
      expect(await prisma.inboundReceipt.findUnique({ where: { id: receiptId } }))
        .toMatchObject({ status: 'COMMITTED' });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects reusing a receipt id with a different request or payload', async () => {
    const { service } = await load();
    const first = await seedRequest(10);
    const second = await seedRequest(10);
    const receiptId = randomUUID();
    try {
      await service.receiveReplenishment(
        { requestId: first.requestId, receiptId, quantity: 4 },
        { applyReceipt: async () => true },
      );
      await expect(service.receiveReplenishment(
        { requestId: second.requestId, receiptId, quantity: 4 },
        { applyReceipt: async () => true },
      )).rejects.toMatchObject({ details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' } });
      await expect(service.receiveReplenishment(
        { requestId: first.requestId, receiptId, quantity: 5 },
        { applyReceipt: async () => true },
      )).rejects.toMatchObject({ details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' } });
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
  });
});
