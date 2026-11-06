/**
 * PostgreSQL proof for manual dispatch target-order ownership.
 *
 * Exercises the exact canManageOrderStore helper wired into the monolith's
 * /dispatch/assign and /dispatch/offers routes. Run only under the isolated
 * vitest.integration.ts database.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import type { AuthPayload } from '@faltu/utils/auth';
import { canManageOrderStore } from './dispatch-store-access.js';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
const devDatabaseUrl = process.env['DEV_DATABASE_URL'];

beforeAll(() => {
  if (!testDatabaseUrl) {
    throw new Error('dispatch store-access integration requires TEST_DATABASE_URL');
  }
  const testUrl = new URL(testDatabaseUrl);
  if (!/^postgres(ql)?:$/.test(testUrl.protocol) || !/test/i.test(testUrl.pathname)) {
    throw new Error('dispatch store-access integration requires a PostgreSQL test database');
  }
  if (devDatabaseUrl) {
    const devUrl = new URL(devDatabaseUrl);
    const sameDatabase =
      testUrl.hostname === devUrl.hostname &&
      (testUrl.port || '5432') === (devUrl.port || '5432') &&
      testUrl.pathname === devUrl.pathname;
    if (sameDatabase) {
      throw new Error('dispatch store-access integration refuses the development database');
    }
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('manual dispatch target-order store authorization (PostgreSQL)', () => {
  it('uses persisted partner ownership and active manager Staff mapping, not JWT storeId', async () => {
    const suffix = randomUUID();
    const partnerId = randomUUID();
    const otherPartnerId = randomUUID();
    const managerId = randomUUID();
    const buyerId = randomUUID();
    const ownedStoreId = randomUUID();
    const otherStoreId = randomUUID();
    const ownedOrderId = randomUUID();
    const otherOrderId = randomUUID();
    const staffId = randomUUID();

    try {
      await prisma.user.createMany({
        data: [
          { id: partnerId, role: 'partner' },
          { id: otherPartnerId, role: 'partner' },
          { id: managerId, role: 'manager' },
          { id: buyerId, role: 'buyer' },
        ],
      });
      await prisma.store.createMany({
        data: [
          { id: ownedStoreId, name: 'dispatch-owned-' + suffix, partnerId },
          { id: otherStoreId, name: 'dispatch-other-' + suffix, partnerId: otherPartnerId },
        ],
      });
      await prisma.staff.create({
        data: {
          id: staffId,
          storeId: ownedStoreId,
          userId: managerId,
          name: 'Dispatch Integration Manager',
          role: 'manager',
          active: true,
        },
      });
      await prisma.order.createMany({
        data: [
          { id: ownedOrderId, buyerId, storeId: ownedStoreId, totalPaisa: 1_000 },
          { id: otherOrderId, buyerId, storeId: otherStoreId, totalPaisa: 1_000 },
        ],
      });

      const partner = {
        sub: partnerId,
        role: 'partner',
        // Deliberately stale/malicious: the DB owner store is different.
        storeId: otherStoreId,
      } as AuthPayload;
      const manager = {
        sub: managerId,
        role: 'manager',
        // Same claim mismatch; only the active Staff row grants store access.
        storeId: otherStoreId,
      } as AuthPayload;

      await expect(canManageOrderStore(partner, ownedOrderId)).resolves.toBe(true);
      await expect(canManageOrderStore(partner, otherOrderId)).resolves.toBe(false);
      await expect(canManageOrderStore(manager, ownedOrderId)).resolves.toBe(true);
      await expect(canManageOrderStore(manager, otherOrderId)).resolves.toBe(false);
      await expect(canManageOrderStore(manager, randomUUID())).resolves.toBe(false);

      await prisma.staff.update({
        where: { id: staffId },
        data: { active: false },
      });
      await expect(canManageOrderStore(manager, ownedOrderId)).resolves.toBe(false);
    } finally {
      await prisma.staff.deleteMany({ where: { id: staffId } });
      await prisma.order.deleteMany({ where: { id: { in: [ownedOrderId, otherOrderId] } } });
      await prisma.store.deleteMany({ where: { id: { in: [ownedStoreId, otherStoreId] } } });
      await prisma.user.deleteMany({ where: { id: { in: [partnerId, otherPartnerId, managerId, buyerId] } } });
    }
  });
});
