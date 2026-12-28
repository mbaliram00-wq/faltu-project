import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@faltu/db';
import { getBuyerStock } from './service.js';

vi.mock('@faltu/db', () => ({ prisma: { stockSlot: { findMany: vi.fn() } } }));

describe('buyer stock projection', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('scopes one read to the store, requested SKUs, shared stock and this buyer’s live holds', async () => {
    const start = Date.now();
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValueOnce([
      { productId: 'p1', status: 'AVAILABLE', quantity: 1 },
      { productId: 'p1', status: 'SOFT', quantity: 2 },
      { productId: 'p2', status: 'SOFT', quantity: 1 },
    ] as never);
    const stock = await getBuyerStock('outlet', ['p1', 'p1', 'p2'], 'alice');
    expect(stock.p1).toEqual({ available: 1, held: 2 });
    expect(stock.p2).toEqual({ available: 0, held: 1 });
    expect(prisma.stockSlot.findMany).toHaveBeenCalledTimes(1);
    const query = vi.mocked(prisma.stockSlot.findMany).mock.calls[0]![0]!;
    expect(query.where).toMatchObject({
      storeId: 'outlet', productId: { in: ['p1', 'p2'] },
      OR: expect.arrayContaining([
        { status: 'AVAILABLE', holderKey: '' },
        { status: 'SOFT', holderKey: 'alice', reservedUntil: { gt: expect.any(Date) } },
      ]),
    });
    const filters = query.where!.OR!;
    expect(filters).toHaveLength(2);
    const expiry = filters.find(f => f.status === 'SOFT')!.reservedUntil as { gt: Date };
    expect(expiry.gt.getTime()).toBeGreaterThanOrEqual(start);
    expect(expiry.gt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('does not query stock with a missing buyer or store', async () => {
    await expect(getBuyerStock('outlet', ['p1'], ' ')).resolves.toEqual({});
    await expect(getBuyerStock('', ['p1'], 'alice')).resolves.toEqual({});
    expect(prisma.stockSlot.findMany).not.toHaveBeenCalled();
  });

  it('does not drop the last requested SKU or read the whole store on an empty selection', async () => {
    await getBuyerStock('outlet', [], 'alice');
    expect(prisma.stockSlot.findMany).not.toHaveBeenCalled();
    const ids = Array.from({ length: 101 }, (_, i) => 'p' + i);
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValueOnce([]);
    await getBuyerStock('outlet', ids, 'alice');
    expect(prisma.stockSlot.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ productId: { in: ids } }),
    }));
  });
});
