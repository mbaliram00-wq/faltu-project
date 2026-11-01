import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    store: {
      findUnique: vi.fn(),
    },
    staff: {
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '@faltu/db';
import { canAccessOrderSecure, canListStoreOrdersSecure } from './access.js';

const order = { buyerId: 'buyer-1', storeId: 'store-1' };

function staffRows(...rows: Array<{ storeId: string; active: boolean }>) {
  vi.mocked(prisma.staff.findMany).mockResolvedValue(rows as never);
}

describe('database-backed order authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-1' } as never);
    staffRows({ storeId: 'store-1', active: true });
  });

  it('allows the buyer who owns the order without querying staff assignments', async () => {
    await expect(
      canAccessOrderSecure({ sub: 'buyer-1', role: 'buyer' }, order),
    ).resolves.toBe(true);

    expect(prisma.staff.findMany).not.toHaveBeenCalled();
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('denies another buyer without revealing access through a store claim', async () => {
    await expect(
      canAccessOrderSecure({ sub: 'buyer-2', role: 'buyer', storeId: 'store-1' }, order),
    ).resolves.toBe(false);

    expect(prisma.staff.findMany).not.toHaveBeenCalled();
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('allows a partner only when the database confirms current store ownership', async () => {
    await expect(
      canAccessOrderSecure({ sub: 'partner-1', role: 'partner', storeId: 'store-1' }, order),
    ).resolves.toBe(true);

    vi.mocked(prisma.store.findUnique).mockResolvedValue({ partnerId: 'partner-2' } as never);
    await expect(
      canAccessOrderSecure({ sub: 'partner-1', role: 'partner', storeId: 'store-1' }, order),
    ).resolves.toBe(false);
  });

  it('denies a store-scoped staff member when no active DB assignment exists', async () => {
    staffRows();
    await expect(
      canAccessOrderSecure({ sub: 'picker-1', role: 'picker', storeId: 'store-1' }, order),
    ).resolves.toBe(false);

    staffRows({ storeId: 'store-1', active: false });
    await expect(
      canAccessOrderSecure({ sub: 'picker-1', role: 'picker', storeId: 'store-1' }, order),
    ).resolves.toBe(false);
  });

  it('denies a staff member assigned to a different store', async () => {
    staffRows({ storeId: 'store-2', active: true });
    await expect(
      canAccessOrderSecure({ sub: 'picker-1', role: 'picker', storeId: 'store-1' }, order),
    ).resolves.toBe(false);
  });

  it('requires an active DB assignment before listing a store order board', async () => {
    staffRows();
    await expect(
      canListStoreOrdersSecure({ sub: 'manager-1', role: 'manager', storeId: 'store-1' }, 'store-1'),
    ).resolves.toBe(false);

    staffRows({ storeId: 'store-1', active: true });
    await expect(
      canListStoreOrdersSecure({ sub: 'manager-1', role: 'manager', storeId: 'store-1' }, 'store-1'),
    ).resolves.toBe(true);
  });

  it('does not query staff when the requested store differs from the JWT routing claim', async () => {
    await expect(
      canListStoreOrdersSecure({ sub: 'manager-1', role: 'manager', storeId: 'store-1' }, 'store-2'),
    ).resolves.toBe(false);

    expect(prisma.staff.findMany).not.toHaveBeenCalled();
  });
});
