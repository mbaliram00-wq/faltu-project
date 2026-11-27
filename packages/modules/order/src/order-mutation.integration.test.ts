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

function mutationInput(input: { buyerId: string; orderId: string; leaseToken: string; baseTotalPaisa?: number }) {
  return {
    buyerId: input.buyerId,
    leaseToken: input.leaseToken,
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
      const leaseToken = randomUUID();
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        leaseToken,
        new Date(),
        60_000,
      )).toBe(true);
      const mutation = await repository.createAddItemsMutation({
        orderId: fixture.orderId,
        leaseToken,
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
      await repository.updateAddItemsMutationState(
        mutation.id,
        'STOCK_RESERVED',
        {},
        { orderId: fixture.orderId, leaseToken, expectedState: 'PREPARED' },
      );
      await repository.updateAddItemsMutationState(
        mutation.id,
        'PAYMENT_UPDATED',
        {},
        { orderId: fixture.orderId, leaseToken, expectedState: 'STOCK_RESERVED' },
      );

      const updated = await repository.appendOrderItemsForMutation(fixture.orderId, mutation.id, leaseToken);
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

  it('refuses an unrepresentable order total before creating an add-items intent', async () => {
    const { repository } = await load();
    const fixture = await seedPaidOrder();
    const leaseToken = randomUUID();
    try {
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId, leaseToken, new Date(), 60_000,
      )).toBe(true);
      await expect(repository.createAddItemsMutation({
        ...mutationInput({ ...fixture, leaseToken }),
        addTotalPaisa: 2_147_483_647,
      })).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_TOTAL_OUT_OF_RANGE' } });
      expect(await prisma.orderMutationIdempotency.count({
        where: { orderId: fixture.orderId },
      })).toBe(0);
      expect((await prisma.order.findUnique({ where: { id: fixture.orderId } }))?.totalPaisa)
        .toBe(10_000);
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it('rejects unrepresentable COD due at final append without changing order lines', async () => {
    const { repository } = await load();
    const fixture = await seedCodOrder();
    const leaseToken = randomUUID();
    try {
      // Simulate legacy inconsistent COD state. The last write must fail
      // closed rather than overflowing the integer column after stock work.
      await prisma.order.update({
        where: { id: fixture.orderId },
        data: { codDuePaisa: 2_147_483_600 },
      });
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId, leaseToken, new Date(), 60_000,
      )).toBe(true);
      const mutation = await repository.createAddItemsMutation({
        ...mutationInput({ ...fixture, leaseToken }),
        pricedLines: [{ productId: fixture.productId, quantity: 1, unitPricePaisa: 100 }],
      });
      await repository.updateAddItemsMutationState(
        mutation.id, 'STOCK_RESERVED', {},
        { orderId: fixture.orderId, leaseToken, expectedState: 'PREPARED' },
      );
      await repository.updateAddItemsMutationState(
        mutation.id, 'PAYMENT_UPDATED', {},
        { orderId: fixture.orderId, leaseToken, expectedState: 'STOCK_RESERVED' },
      );
      await expect(
        repository.appendOrderItemsForMutation(fixture.orderId, mutation.id, leaseToken),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_TOTAL_OUT_OF_RANGE' } });
      const order = await prisma.order.findUnique({
        where: { id: fixture.orderId }, include: { items: true },
      });
      expect(order?.totalPaisa).toBe(10_000);
      expect(order?.codDuePaisa).toBe(2_147_483_600);
      expect(order?.items).toHaveLength(1);
      expect((await prisma.orderMutationIdempotency.findUnique({
        where: { id: mutation.id },
      }))?.state).toBe('PAYMENT_UPDATED');
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it('serializes add-items intent creation against cancellation', async () => {
    const { repository, service } = await load();
    const fixture = await seedPaidOrder();

    try {
      const leaseToken = randomUUID();
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        leaseToken,
        new Date(),
        60_000,
      )).toBe(true);
      const outcomes = await Promise.allSettled([
        repository.createAddItemsMutation(mutationInput({ ...fixture, leaseToken })),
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
      const leaseToken = randomUUID();
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        leaseToken,
        new Date(),
        60_000,
      )).toBe(true);
      await prisma.order.update({
        where: { id: fixture.orderId },
        data: { totalPaisa: 12_000 },
      });

      await expect(
        repository.createAddItemsMutation(mutationInput({ ...fixture, leaseToken })),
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
  it('replays concurrent same-key intent creation and rejects key conflicts under PostgreSQL', async () => {
    const { repository } = await load();
    const fixture = await seedPaidOrder();
    const leaseToken = randomUUID();

    try {
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        leaseToken,
        new Date(),
        60_000,
      )).toBe(true);

      const input = mutationInput({ ...fixture, leaseToken });
      const [first, replay] = await Promise.all([
        repository.createAddItemsMutation(input),
        repository.createAddItemsMutation(input),
      ]);
      expect(replay.id).toBe(first.id);

      await expect(
        repository.createAddItemsMutation({ ...input, payloadHash: 'a'.repeat(64) }),
      ).rejects.toMatchObject({ details: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });

      await expect(
        repository.createAddItemsMutation({
          ...input,
          key: 'different-add-items-key-0001',
          stockOperationKey: `${fixture.orderId}:ADD_ITEMS:different-add-items-key-0001`,
        }),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_RECOVERY_REQUIRED' } });

      expect(await prisma.orderMutationIdempotency.count({
        where: { orderId: fixture.orderId },
      })).toBe(1);
    } finally {
      await cleanupFixture(fixture);
    }
  });

  it('fences an expired worker after lease reclamation and rejects stale state writes', async () => {
    const { repository } = await load();
    const fixture = await seedPaidOrder();
    const staleToken = randomUUID();
    const currentToken = randomUUID();

    try {
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        staleToken,
        new Date(),
        60_000,
      )).toBe(true);

      const mutation = await repository.createAddItemsMutation(
        mutationInput({ ...fixture, leaseToken: staleToken }),
      );

      // Simulate process death without waiting for a wall-clock timeout.
      await prisma.orderMutationLease.update({
        where: { orderId: fixture.orderId },
        data: { leaseUntil: new Date(Date.now() - 1_000) },
      });
      const reclaimedAt = new Date();
      expect(await repository.acquireOrderMutationLease(
        fixture.orderId,
        currentToken,
        reclaimedAt,
        60_000,
      )).toBe(true);

      expect(await repository.renewOrderMutationLease(
        fixture.orderId,
        staleToken,
        reclaimedAt,
        60_000,
      )).toBe(false);

      await expect(
        repository.createAddItemsMutation(
          mutationInput({ ...fixture, leaseToken: staleToken }),
        ),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_LEASE_LOST' } });

      await expect(
        repository.appendOrderItemsForMutation(fixture.orderId, mutation.id, staleToken),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_LEASE_LOST' } });

      await expect(
        repository.updateAddItemsMutationState(
          mutation.id,
          'STOCK_RESERVED',
          {},
          { orderId: fixture.orderId, leaseToken: staleToken, expectedState: 'PREPARED' },
        ),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_LEASE_LOST' } });

      await expect(
        repository.failPreparedAddItemsMutation(
          mutation.id,
          'STALE_WORKER_FAILURE',
          { orderId: fixture.orderId, leaseToken: staleToken },
        ),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_LEASE_LOST' } });

      await repository.releaseOrderMutationLease(fixture.orderId, staleToken);
      expect(await prisma.orderMutationLease.findUnique({
        where: { orderId: fixture.orderId },
      })).toMatchObject({ leaseToken: currentToken });

      const advanced = await repository.updateAddItemsMutationState(
        mutation.id,
        'STOCK_RESERVED',
        {},
        { orderId: fixture.orderId, leaseToken: currentToken, expectedState: 'PREPARED' },
      );
      expect(advanced.state).toBe('STOCK_RESERVED');

      await expect(
        repository.updateAddItemsMutationState(
          mutation.id,
          'STOCK_RESERVED',
          {},
          { orderId: fixture.orderId, leaseToken: currentToken, expectedState: 'PREPARED' },
        ),
      ).rejects.toMatchObject({ details: { code: 'ADD_ITEMS_RECOVERY_REQUIRED' } });

      expect(await prisma.orderMutationIdempotency.findUnique({
        where: { id: mutation.id },
      })).toMatchObject({ state: 'STOCK_RESERVED' });
    } finally {
      await cleanupFixture(fixture);
    }
  });
});

/**
 * Actual order persistence and row locking. Inventory hooks in the lifecycle
 * cases are deterministic fault-injection adapters, not actual stock writes.
 */
describe('substitution order-write fence (real PG)', () => {
  async function seedPickingOrder() {
    const fixture = await seedCodOrder();
    const pickerId = randomUUID();
    const targets = [randomUUID(), randomUUID()];
    await prisma.user.create({ data: { id: pickerId, role: 'picker' } });
    await prisma.product.createMany({
      data: targets.map((id) => ({ id, storeId: fixture.storeId, name: 'Replacement', pricePaisa: 5_000, category: 'Dairy' })),
    });
    const order = await prisma.order.update({
      where: { id: fixture.orderId },
      data: { status: 'PICKING', pickerId, pickerLockedAt: new Date() },
      include: { items: true },
    });
    return { ...fixture, pickerId, targets, items: order.items };
  }

  it('allows only one competing replacement of the same source lines', async () => {
    const { repository } = await load();
    const fixture = await seedPickingOrder();
    try {
      const expected = { storeId: fixture.storeId, buyerId: fixture.buyerId,
        pickerId: fixture.pickerId, items: fixture.items };
      const results = await Promise.allSettled(fixture.targets.map((target) =>
        repository.applySubstitution(fixture.orderId, fixture.productId, target, 5_000, expected),
      ));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const loser = results.find((result) => result.status === 'rejected');
      expect(loser?.status === 'rejected' ? errorCode(loser.reason) : undefined).toBe('STALE_ORDER_VERSION');
      const winner = fixture.targets[results.findIndex((result) => result.status === 'fulfilled')];
      const persisted = await prisma.order.findUniqueOrThrow({
        where: { id: fixture.orderId }, include: { items: true },
      });
      expect(persisted).toMatchObject({
        status: 'PICKING', totalPaisa: 10_000, codDuePaisa: 10_000, codCollectedPaisa: 4_000,
        items: [{ id: fixture.items[0]!.id, productId: winner, substituteOfProductId: fixture.productId,
          quantity: 2, unitPricePaisa: 5_000 }],
      });
    } finally {
      await cleanupFixture(fixture);
      await prisma.user.deleteMany({ where: { id: fixture.pickerId } });
    }
  });

  it.each(['PACKED', 'CANCELLED'] as const)(
    'rejects a substitution after the order advances to %s during reservation',
    async (nextStatus) => {
      const { repository, service } = await load();
      const fixture = await seedPickingOrder();
      const effects: string[] = [];
      try {
        await expect(service.substituteOrderItem(
          fixture.orderId, fixture.productId, fixture.targets[0]!,
          { storeId: fixture.storeId, sub: fixture.pickerId },
          {
            reserveLines: async () => {
              effects.push('reserve');
              // Deterministic interleaving through the canonical repository
              // transition, after the service snapshot and before item write.
              await repository.updateOrderStatus(fixture.orderId, nextStatus, fixture.pickerId, { expectedStatus: 'PICKING' });
              return true;
            },
            releaseLines: async () => { effects.push('release'); return true; },
          },
        )).rejects.toMatchObject({ details: { code: 'STALE_ORDER_VERSION' } });
        const persisted = await prisma.order.findUniqueOrThrow({
          where: { id: fixture.orderId }, include: { items: true },
        });
        expect(persisted).toMatchObject({
          status: nextStatus, totalPaisa: 10_000, codDuePaisa: 10_000, codCollectedPaisa: 4_000,
          items: [{ id: fixture.items[0]!.id, productId: fixture.productId,
            substituteOfProductId: null, quantity: 2, unitPricePaisa: 5_000 }],
        });
        expect(effects).toEqual(['reserve']);
        expect(await prisma.orderEvent.count({ where: { orderId: fixture.orderId, toStatus: nextStatus } })).toBe(1);
      } finally {
        await cleanupFixture(fixture);
        await prisma.user.deleteMany({ where: { id: fixture.pickerId } });
      }
    },
  );

  // Real Order/OrderItem/OrderEvent writes, with a deterministic inventory
  // adapter. This is not a proof of the PostgreSQL StockOperation implementation.
  it.each(['cancellation-after-reserve', 'substitution-after-cancellation-read'] as const)(
    'conserves stock across substitution and cancellation: %s',
    async (interleaving) => {
      const { service } = await load();
      const fixture = await seedPickingOrder();
      const target = fixture.targets[0]!;
      const hard = new Map([[fixture.productId, 2], [target, 0]]);
      const available = new Map([[fixture.productId, 8], [target, 10]]);
      const journal = new Map<string, string>();
      const cancellationAttempts: string[][] = [];
      const move = (kind: 'reserve' | 'release', storeId: string,
        lines: { productId: string; quantity: number }[], key?: string): boolean => {
        expect(storeId).toBe(fixture.storeId);
        if (!key) throw new Error('Missing stock operation identity');
        const payload = JSON.stringify([kind, storeId, lines]);
        const previous = journal.get(key);
        if (previous !== undefined) {
          expect(previous).toBe(payload);
          return true;
        }
        const from = kind === 'reserve' ? available : hard;
        const to = kind === 'reserve' ? hard : available;
        if (lines.some(line => (from.get(line.productId) ?? 0) < line.quantity)) return false;
        for (const line of lines) {
          from.set(line.productId, (from.get(line.productId) ?? 0) - line.quantity);
          to.set(line.productId, (to.get(line.productId) ?? 0) + line.quantity);
        }
        journal.set(key, payload);
        return true;
      };
      const stock = {
        reserveLines: async (storeId: string, lines: { productId: string; quantity: number }[], _holder?: string, key?: string) =>
          move('reserve', storeId, lines, key),
        releaseLines: async (storeId: string, lines: { productId: string; quantity: number }[], _holder?: string, key?: string) => {
          if (key === `${fixture.orderId}:CANCELLED`) cancellationAttempts.push(lines.map(line => line.productId));
          return move('release', storeId, lines, key);
        },
      };
      const cancel = () => service.transitionOrder(fixture.orderId, 'CANCELLED', fixture.buyerId, stock);
      const swap = () => service.substituteOrderItem(fixture.orderId, fixture.productId, target,
        { storeId: fixture.storeId, sub: fixture.pickerId }, stock);
      try {
        if (interleaving === 'cancellation-after-reserve') {
          let injected = false;
          await Promise.allSettled([service.substituteOrderItem(fixture.orderId, fixture.productId, target,
            { storeId: fixture.storeId, sub: fixture.pickerId }, {
              ...stock,
              reserveLines: async (storeId, lines, holder, key) => {
                const reserved = await stock.reserveLines(storeId, lines, holder, key);
                if (reserved && !injected) {
                  injected = true;
                  // A durable mutation fence may refuse this cancellation.
                  await Promise.allSettled([cancel()]);
                }
                return reserved;
              },
            })]);
          expect(injected).toBe(true);
        } else {
          let injected = false;
          await Promise.allSettled([service.transitionOrder(fixture.orderId, 'CANCELLED', fixture.buyerId, {
            ...stock,
            isMenuStore: async () => {
              if (!injected) {
                injected = true;
                await swap();
              }
              return false;
            },
          })]);
          expect(injected).toBe(true);
        }
        const beforeRecovery = await prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId } });
        if (beforeRecovery.status === 'PICKING') await cancel();
        await service.reconcileCommittedStockEffects(fixture.orderId, stock);
        await service.reconcileCommittedStockEffects(fixture.orderId, stock);
        const persisted = await prisma.order.findUniqueOrThrow({
          where: { id: fixture.orderId }, include: { items: true },
        });
        expect(persisted).toMatchObject({
          status: 'CANCELLED', totalPaisa: 10_000, codDuePaisa: 10_000, codCollectedPaisa: 4_000,
        });
        expect(await prisma.orderEvent.count({ where: { orderId: fixture.orderId, toStatus: 'CANCELLED' } })).toBe(1);
        // A cancellation must not even attempt a stock effect from a stale
        // snapshot. A failed attempt followed by recovery is not sufficient.
        expect(cancellationAttempts.length).toBeGreaterThan(0);
        for (const products of cancellationAttempts) {
          expect(products).toEqual(persisted.items.map(item => item.productId));
        }
        expect([...hard.values()]).toEqual([0, 0]);
        expect([...available.values()]).toEqual([10, 10]);
      } finally {
        await cleanupFixture(fixture);
        await prisma.user.deleteMany({ where: { id: fixture.pickerId } });
      }
    },
  );
});
