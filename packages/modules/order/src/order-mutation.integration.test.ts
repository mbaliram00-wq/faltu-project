/**
 * Order mutation / lifecycle serialization — real PostgreSQL proofs.
 *
 * The test database must be disposable and isolated; see vitest.integration.ts
 * and scripts/test-db-guard.ts. These cases exercise the Order-row lock shared
 * by add-items intent creation and canonical order transitions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

const testDbUrl = rootEnv('TEST_DATABASE_URL');

type PrismaClient = (typeof import('@faltu/db'))['prisma'];
let prisma: PrismaClient;

async function load() {
  const [db, repository, service] = await Promise.all([
    import('@faltu/db'),
    import('./repository.js'),
    import('./service.js'),
  ]);
  prisma = db.prisma;
  return { repository, service };
}

async function seedPaidOrder() {
  const buyerId = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();
  await prisma.user.create({ data: { id: buyerId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: `order-mutation-test-${storeId}` } });
  await prisma.order.create({
    data: {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 10_000,
    },
  });
  return { buyerId, storeId, orderId };
}

async function seedCodOrder() {
  const buyerId = randomUUID();
  const storeId = randomUUID();
  const productId = randomUUID();
  const orderId = randomUUID();
  await prisma.user.create({ data: { id: buyerId, role: 'buyer' } });
  await prisma.store.create({ data: { id: storeId, name: `order-mutation-cod-test-${storeId}` } });
  await prisma.product.create({
    data: { id: productId, storeId, name: 'Milk', pricePaisa: 5_000, category: 'Dairy' },
  });
  await prisma.order.create({
    data: {
      id: orderId,
      buyerId,
      storeId,
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 10_000,
      paymentMethod: 'COD',
      codDuePaisa: 10_000,
      codCollectedPaisa: 4_000,
      codStatus: 'PARTIAL',
      version: 7,
      items: {
        create: [{ productId, quantity: 2, unitPricePaisa: 5_000 }],
      },
    },
  });
  return { buyerId, storeId, productId, orderId };
}

function mutationInput(input: { buyerId: string; orderId: string; baseTotalPaisa?: number }) {
  return {
    buyerId: input.buyerId,
    orderId: input.orderId,
    key: 'race-test-key-0001',
    payloadHash: 'f'.repeat(64),
    stockOperationKey: `${input.orderId}:ADD_ITEMS:race-test-key-0001`,
    pricedLines: [{ productId: 'fixture-product', quantity: 1, unitPricePaisa: 100 }],
    baseTotalPaisa: input.baseTotalPaisa ?? 10_000,
    addTotalPaisa: 100,
    windowMsRemaining: 60_000,
    expiresAt: new Date(Date.now() + 60_000),
  };
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: string; details?: { code?: string } };
  return value.details?.code ?? value.code;
}

async function cleanupFixture(ids: { buyerId: string; storeId: string; orderId: string }) {
  await prisma.orderMutationIdempotency.deleteMany({ where: { orderId: ids.orderId } });
  await prisma.orderMutationLease.deleteMany({ where: { orderId: ids.orderId } });
  await prisma.orderEvent.deleteMany({ where: { orderId: ids.orderId } });
  await prisma.orderItem.deleteMany({ where: { orderId: ids.orderId } });
  await prisma.order.deleteMany({ where: { id: ids.orderId } });
  await prisma.product.deleteMany({ where: { storeId: ids.storeId } });
  await prisma.store.deleteMany({ where: { id: ids.storeId } });
  await prisma.user.deleteMany({ where: { id: ids.buyerId } });
}

beforeAll(async () => {
  if (!testDbUrl || !/test/.test(new URL(testDbUrl).pathname)) {
    throw new Error('order-mutation.integration requires an isolated TEST_DATABASE_URL whose name contains "test"');
  }
  const devUrl = process.env['DEV_DATABASE_URL'] ?? rootEnv('DATABASE_URL');
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('order-mutation.integration refuses to run against the dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
  await load();
});

afterAll(async () => {
  await prisma?.$disconnect();
});

describe('order mutation / lifecycle row-lock contract (real PG)', () => {
  it('raises COD due with the order total and preserves previously collected cash', async () => {
    const { repository } = await load();
    const fixture = await seedCodOrder();

    try {
      const mutation = await repository.createAddItemsMutation({
        orderId: fixture.orderId,
        buyerId: fixture.buyerId,
        key: 'cod-add-items-pg-0001',
        payloadHash: 'a'.repeat(64),
        stockOperationKey: `${fixture.orderId}:ADD_ITEMS:cod-add-items-pg-0001`,
        pricedLines: [{ productId: fixture.productId, quantity: 1, unitPricePaisa: 5_000 }],
        baseTotalPaisa: 10_000,
        addTotalPaisa: 5_000,
        windowMsRemaining: 60_000,
        expiresAt: new Date(Date.now() + 60_000),
      });
      await repository.updateAddItemsMutationState(mutation.id, 'PAYMENT_UPDATED');

      const updated = await repository.appendOrderItemsForMutation(fixture.orderId, mutation.id);
      const persisted = await prisma.order.findUnique({
        where: { id: fixture.orderId },
        include: { items: true },
      });
      const completedMutation = await prisma.orderMutationIdempotency.findUnique({
        where: { id: mutation.id },
      });

      expect(updated).toMatchObject({
        totalPaisa: 15_000,
        codDuePaisa: 15_000,
        codCollectedPaisa: 4_000,
        codStatus: 'PARTIAL',
      });
      expect(persisted).toMatchObject({
        totalPaisa: 15_000,
        codDuePaisa: 15_000,
        codCollectedPaisa: 4_000,
        codStatus: 'PARTIAL',
        version: 8,
        items: [{ productId: fixture.productId, quantity: 3, unitPricePaisa: 5_000 }],
      });
      expect(completedMutation?.state).toBe('COMPLETED');
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it('serializes add-items intent creation against cancellation', async () => {
    const { repository, service } = await load();
    const fixture = await seedPaidOrder();

    try {
      const outcomes = await Promise.allSettled([
        repository.createAddItemsMutation(mutationInput(fixture)),
        service.transitionOrder(fixture.orderId, 'CANCELLED', fixture.buyerId, {
          releaseLines: async () => true,
        }),
      ]);

      const mutation = await prisma.orderMutationIdempotency.findFirst({
        where: { orderId: fixture.orderId },
      });
      const order = await prisma.order.findUnique({ where: { id: fixture.orderId } });
      expect(order).not.toBeNull();

      // Exactly one outcome is safe: either the add-items intent commits first
      // and blocks cancellation, or cancellation commits first and the locked
      // add-items re-read rejects the now-terminal order.
      if (mutation) {
        expect(outcomes[0]?.status).toBe('fulfilled');
        expect(outcomes[1]?.status).toBe('rejected');
        expect(errorCode((outcomes[1] as PromiseRejectedResult).reason)).toBe('ADD_ITEMS_RECOVERY_REQUIRED');
        expect(order?.status).toBe('PAYMENT_CONFIRMED');
        expect(mutation.state).toBe('PREPARED');
      } else {
        expect(outcomes[0]?.status).toBe('rejected');
        expect(errorCode((outcomes[0] as PromiseRejectedResult).reason)).toBe('ADD_ITEMS_INVALID_STATUS');
        expect(outcomes[1]?.status).toBe('fulfilled');
        expect(order?.status).toBe('CANCELLED');
      }
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it('rejects a priced intent when the order total changed before the intent lock', async () => {
    const { repository } = await load();
    const fixture = await seedPaidOrder();

    try {
      await prisma.order.update({
        where: { id: fixture.orderId },
        data: { totalPaisa: 12_000 },
      });

      await expect(
        repository.createAddItemsMutation(mutationInput(fixture)),
      ).rejects.toMatchObject({
        details: { code: 'ADD_ITEMS_BASE_TOTAL_CHANGED' },
      });

      expect(
        await prisma.orderMutationIdempotency.count({ where: { orderId: fixture.orderId } }),
      ).toBe(0);
    } finally {
      await cleanupFixture(fixture);
    }
  });
});
