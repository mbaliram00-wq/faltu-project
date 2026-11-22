import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    order: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
  },
}));

import { prisma } from '@faltu/db';
import {
  findOrdersByStoresAfter,
  findStoreOrderCursorAnchor,
} from './repository.js';

const storeIds = ['store-a', 'store-b'];
const anchor = {
  id: '8f6d3d72-8e6a-4cc1-9e3a-df09a9ac01f0',
  storeId: 'store-a',
  createdAt: new Date('2026-11-18T08:00:00.000Z'),
};

describe('store order keyset repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValue(null as never);
  });

  it('starts with a deterministic createdAt/id descending order and fetches one extra row', async () => {
    await findOrdersByStoresAfter(storeIds, null, 2);

    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId: { in: storeIds } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 3,
    }));
  });

  it('uses a strict tuple comparison after the prior page cursor and keeps the store scope', async () => {
    await findOrdersByStoresAfter(storeIds, anchor, 200);

    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        storeId: { in: storeIds },
        OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 201,
    }));
  });

  it('resolves only the minimum cursor anchor fields', async () => {
    vi.mocked(prisma.order.findUnique).mockResolvedValue(anchor as never);

    await expect(findStoreOrderCursorAnchor(anchor.id)).resolves.toEqual(anchor);
    expect(prisma.order.findUnique).toHaveBeenCalledWith({
      where: { id: anchor.id },
      select: { id: true, storeId: true, createdAt: true },
    });
  });

  it('clamps an invalid or oversized page size to the supported 200-row maximum', async () => {
    await findOrdersByStoresAfter(storeIds, null, 100_000);

    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 201 }));
  });
});
