import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getLevelParamsSchema } from './validators.js';
import { sumAvailable, sumReserved, sumConsumed, toInventoryLevel, type StockGroupRow } from './aggregate.js';

describe('reserveLines concurrency contract', () => {
  it('documents atomic updateMany: only rows with quantity >= need are decremented', () => {
    // Pure contract: conditional update semantics (no oversell when two txs race).
    // Implementation: stockSlot.updateMany({ quantity: { gte: n } }, decrement n).
    const available = 1;
    const need = 1;
    const firstWins = available >= need;
    const remaining = firstWins ? available - need : available;
    const secondWins = remaining >= need;
    expect(firstWins).toBe(true);
    expect(secondWins).toBe(false);
  });
});

describe('getLevelParamsSchema', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  it('accepts valid UUIDs', () => {
    const result = getLevelParamsSchema.safeParse({ storeId, productId });
    expect(result.success).toBe(true);
  });

  it('rejects non-uuid storeId', () => {
    const result = getLevelParamsSchema.safeParse({ storeId: 'store_abc', productId });
    expect(result.success).toBe(false);
  });

  it('rejects non-uuid productId', () => {
    const result = getLevelParamsSchema.safeParse({ storeId, productId: 'prod_1' });
    expect(result.success).toBe(false);
  });

  it('rejects missing fields', () => {
    expect(getLevelParamsSchema.safeParse({ storeId }).success).toBe(false);
    expect(getLevelParamsSchema.safeParse({ productId }).success).toBe(false);
    expect(getLevelParamsSchema.safeParse({}).success).toBe(false);
  });
});

describe('aggregate inventory levels', () => {
  it('returns zeros for empty rows', () => {
    const level = toInventoryLevel('s1', 'p1', []);
    expect(level).toEqual({ storeId: 's1', productId: 'p1', available: 0, reserved: 0, consumed: 0 });
  });

  it('sums AVAILABLE quantity', () => {
    const rows: StockGroupRow[] = [{ status: 'AVAILABLE', _sum: { quantity: 42 } }];
    expect(sumAvailable(rows)).toBe(42);
    expect(sumReserved(rows)).toBe(0);
  });

  it('sums SOFT and HARD as reserved; CONSUMED separate', () => {
    const rows: StockGroupRow[] = [
      { status: 'AVAILABLE', _sum: { quantity: 10 } },
      { status: 'SOFT', _sum: { quantity: 2 } },
      { status: 'HARD', _sum: { quantity: 3 } },
      { status: 'CONSUMED', _sum: { quantity: 99 } },
    ];
    expect(sumAvailable(rows)).toBe(10);
    expect(sumReserved(rows)).toBe(5);
    expect(sumConsumed(rows)).toBe(99);
    expect(toInventoryLevel('s', 'p', rows)).toEqual({
      storeId: 's',
      productId: 'p',
      available: 10,
      reserved: 5,
      consumed: 99,
    });
  });

  it('treats null _sum.quantity as 0', () => {
    const rows: StockGroupRow[] = [
      { status: 'AVAILABLE', _sum: { quantity: null } },
      { status: 'HARD', _sum: { quantity: null } },
    ];
    expect(sumAvailable(rows)).toBe(0);
    expect(sumReserved(rows)).toBe(0);
  });

  it('ignores EXPIRED, RELEASED for available/reserved; tracks CONSUMED', () => {
    const rows: StockGroupRow[] = [
      { status: 'EXPIRED', _sum: { quantity: 7 } },
      { status: 'RELEASED', _sum: { quantity: 8 } },
      { status: 'CONSUMED', _sum: { quantity: 9 } },
    ];
    expect(sumAvailable(rows)).toBe(0);
    expect(sumReserved(rows)).toBe(0);
    expect(sumConsumed(rows)).toBe(9);
  });
});

const storeId = crypto.randomUUID();
const productId = crypto.randomUUID();

vi.mock('@faltu/db', () => {
  const stockSlot = {
    groupBy: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
    upsert: vi.fn(),
  };
  const stockOperation = {
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({}),
  };
  const inventoryAdjustment = { create: vi.fn().mockResolvedValue({}) };
  return {
    prisma: {
      stockSlot,
      stockOperation,
      inventoryAdjustment,
      $transaction: vi.fn(async (fn: (tx: never) => Promise<void>) => {
        return fn({ stockSlot, stockOperation, inventoryAdjustment, $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]) } as never);
      }),
    },
  };
});

import { prisma } from '@faltu/db';
import { getLevel, listStoreLevels, reserve, reserveLines, reserveOrderLines, releaseLines, consumeLines, restock, countLines, softReserveLines, promoteLines, releaseSoftLines, expireSoftReservations } from './service.js';

describe('reserveOrderLines (recovery after confirmed shortage)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retries under the fence when another expiry sweep has already freed stock', async () => {
    const key = 'order-1:ADD_ITEMS:request-1';
    const lines = [{ productId, quantity: 2 }];
    // First live-hold read, scoped expiry scan (already empty), retry read.
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    vi.mocked(prisma.stockOperation.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    await expect(reserveOrderLines(storeId, lines, 'buyer-a', key)).resolves.toBe(true);
    expect(prisma.stockSlot.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ storeId, status: 'SOFT', productId: { in: [productId] } }),
    }));
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.stockOperation.create).toHaveBeenCalledTimes(1);
    expect(prisma.stockOperation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ operationKey: key + ':reserve', kind: 'reserve' }),
    }));
  });

  it('replays a same-intent reservation committed during the zero-row expiry sweep', async () => {
    const key = 'order-1:SUBSTITUTE:old-sku';
    const lines = [{ productId, quantity: 2 }];
    const requestHash = createHash('sha256').update(JSON.stringify({ storeId, lines: [[productId, 2]] })).digest('hex');
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    vi.mocked(prisma.stockOperation.findMany).mockResolvedValueOnce([]).mockResolvedValueOnce([{
      operationKey: key + ':reserve', storeId, kind: 'reserve', status: 'committed', requestHash, response: { ok: true },
    }] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValueOnce({ count: 0 });
    await expect(reserveOrderLines(storeId, lines, 'buyer-a', key)).resolves.toBe(true);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
    expect(prisma.stockOperation.create).not.toHaveBeenCalled();
  });
});

describe('getLevel (service)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps groupBy rows via aggregate helper', async () => {
    vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([
      { status: 'AVAILABLE', _sum: { quantity: 12 } },
      { status: 'HARD', _sum: { quantity: 4 } },
    ] as never);

    const level = await getLevel(storeId, productId);
    expect(level).toEqual({ storeId, productId, available: 12, reserved: 4, consumed: 0 });
    expect(prisma.stockSlot.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: { storeId, productId },
      _sum: { quantity: true },
    });
  });

  it('returns zeros when no stock rows', async () => {
    vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([] as never);
    const level = await getLevel(storeId, productId);
    expect(level).toEqual({ storeId, productId, available: 0, reserved: 0, consumed: 0 });
  });
});

describe('listStoreLevels (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const other = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns all levels when no productIds filter', async () => {
    vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([
      { productId, status: 'AVAILABLE', _sum: { quantity: 5 } },
    ] as never);
    const levels = await listStoreLevels(storeId);
    expect(prisma.stockSlot.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { storeId },
    }));
    expect(levels).toHaveLength(1);
  });

  it('filters by productIds and dedupes', async () => {
    vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([
      { productId, status: 'AVAILABLE', _sum: { quantity: 3 } },
    ] as never);
    await listStoreLevels(storeId, { productIds: [productId, productId, other] });
    const call = vi.mocked(prisma.stockSlot.groupBy).mock.calls[0]![0] as { where: { productId?: { in: string[] } } };
    expect(call.where!.productId).toEqual({ in: [productId, other] });
  });

  it('returns [] for empty productIds array filter result', async () => {
    const levels = await listStoreLevels(storeId, { productIds: [] });
    expect(levels).toEqual([]);
  });

  it('ignores invalid entries', async () => {
    vi.mocked(prisma.stockSlot.groupBy).mockResolvedValue([] as never);
    await listStoreLevels(storeId, { productIds: ['', '   '] as unknown as string[] });
    // empty after filter → returns [] without querying
    expect(prisma.stockSlot.groupBy).not.toHaveBeenCalled();
  });
});

describe('reserve (service)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns false for non-positive quantity without hitting DB', async () => {
    expect(await reserve(productId, storeId, 0)).toBe(false);
    expect(await reserve(productId, storeId, -1)).toBe(false);
    expect(await reserve(productId, storeId, 1.5)).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns true when AVAILABLE slot has enough quantity', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    const ok = await reserve(productId, storeId, 3);
    expect(ok).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: {
        storeId,
        productId,
        status: 'AVAILABLE',
        quantity: { gte: 3 },
      },
      data: { quantity: { decrement: 3 } },
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'HARD', holderKey: '' } },
      create: { storeId, productId, quantity: 3, status: 'HARD', holderKey: '' },
      update: { quantity: { increment: 3 } },
    });
  });

  it('returns false when no AVAILABLE slot (updateMany count 0)', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await reserve(productId, storeId, 1)).toBe(false);
  });

  it('returns false when AVAILABLE quantity is insufficient', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await reserve(productId, storeId, 5)).toBe(false);
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
  });
});

describe('reserveLines (service)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();
  const p2 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects duplicate SKU quantities that overflow PostgreSQL stock Int32', async () => {
    expect(await reserveLines(storeId, [
      { productId: p1, quantity: 2_147_483_647 },
      { productId: p1, quantity: 1 },
    ])).toBe(false);
    expect(await reserveLines(storeId, [
      { productId: p1, quantity: Number.MAX_SAFE_INTEGER + 1 },
    ])).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.stockSlot.updateMany).not.toHaveBeenCalled();
  });

  it('merges duplicate product lines and reserves once', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    const ok = await reserveLines(storeId, [
      { productId: p1, quantity: 2 },
      { productId: p1, quantity: 3 },
    ]);
    expect(ok).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: {
        storeId,
        productId: p1,
        status: 'AVAILABLE',
        quantity: { gte: 5 },
      },
      data: { quantity: { decrement: 5 } },
    });
  });

  it('fails all-or-nothing when second product lacks stock', async () => {
    vi.mocked(prisma.stockSlot.updateMany)
      .mockResolvedValueOnce({ count: 1 } as never)
      .mockResolvedValueOnce({ count: 0 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    const ascendingIds = [p1, p2].sort();
    // Deliberately submit the reverse order to expose inconsistent lock order.
    const reversedLines = [...ascendingIds].reverse().map((productId) => ({ productId, quantity: 1 }));
    expect(await reserveLines(storeId, reversedLines)).toBe(false);
    expect(vi.mocked(prisma.stockSlot.updateMany).mock.calls.map(([call]) => call.where!.productId))
      .toEqual(ascendingIds);
  });
});

describe('StockOperation durable idempotency (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue(null as never);
  });

  it('propagates database outages instead of reporting insufficient stock', async () => {
    const operationKey = `reserve:${crypto.randomUUID()}`;
    const databaseFailure = new Error('database connection lost before reservation result');
    vi.mocked(prisma.stockSlot.updateMany).mockRejectedValueOnce(databaseFailure);

    await expect(reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).rejects.toBe(databaseFailure);
    expect(prisma.stockOperation.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.stockOperation.create).not.toHaveBeenCalled();
  });

  it('recovers a lost reservation acknowledgement from the committed stock journal', async () => {
    const operationKey = `reserve:${crypto.randomUUID()}`;
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    vi.mocked(prisma.stockOperation.findUnique)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        status: 'committed',
        kind: 'reserve',
        requestHash,
        response: { ok: true, lines: [{ productId, quantity: 2 }] },
      } as never);
    vi.mocked(prisma.stockSlot.updateMany)
      .mockRejectedValueOnce(new Error('commit acknowledgement lost'));

    expect(await reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).toBe(true);
    expect(prisma.stockOperation.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.stockOperation.create).not.toHaveBeenCalled();
  });

  it('writes the stock journal through the transaction client with the stock movement', async () => {
    const operationKey = `reserve:${crypto.randomUUID()}`;
    const anotherProductId = crypto.randomUUID();
    const descendingIds = [productId, anotherProductId].sort().reverse();
    const lines = descendingIds.map((productId) => ({ productId, quantity: 2 }));
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await reserveLines(storeId, lines, undefined, operationKey)).toBe(true);

    // Existing journal hashes and effect snapshots retain the original
    // request order, even though the database writes are lock-ordered.
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: descendingIds.map((id) => [id, 2]) }))
      .digest('hex');
    expect(prisma.stockOperation.create).toHaveBeenCalledWith({
      data: {
        operationKey,
        storeId,
        kind: 'reserve',
        status: 'committed',
        requestHash,
        response: { ok: true, lines },
      },
    });
    expect(vi.mocked(prisma.stockSlot.updateMany).mock.calls.map(([call]) => call.where!.productId))
      .toEqual([...descendingIds].reverse());
  });

  it('replays a committed operation with the same request hash without moving stock again', async () => {
    const operationKey = `reserve:${crypto.randomUUID()}`;
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue({
      status: 'committed',
      kind: 'reserve',
      requestHash,
      response: { ok: true },
    } as never);

    expect(await reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.stockSlot.updateMany).not.toHaveBeenCalled();
  });

  it('does not replay a reserve as a release when the key and line hash match', async () => {
    const operationKey = `stock:kind:${crypto.randomUUID()}`;
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue({
      status: 'committed',
      kind: 'reserve',
      requestHash,
      response: { ok: true, lines: [{ productId, quantity: 2 }] },
    } as never);

    // Same store, SKU and quantity have the same legacy request hash even
    // though a release is the opposite of a reserve.
    await expect(releaseLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).rejects.toMatchObject({
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.stockSlot.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a different committed operation kind after a failed stock transaction', async () => {
    const operationKey = `stock:kind:recovery:${crypto.randomUUID()}`;
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    vi.mocked(prisma.stockOperation.findUnique)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        status: 'committed',
        kind: 'release',
        requestHash,
        response: { ok: true },
      } as never);
    vi.mocked(prisma.stockSlot.updateMany)
      .mockRejectedValueOnce(new Error('commit status unknown'));

    await expect(reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).rejects.toMatchObject({
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT' },
    });
    expect(prisma.stockOperation.findUnique).toHaveBeenCalledTimes(2);
  });

  it('does not trust a committed journal with an unverifiable response', async () => {
    const operationKey = `stock:corrupt:${crypto.randomUUID()}`;
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[productId, 2]] }))
      .digest('hex');
    for (const response of [null, {}, [], { ok: 'true' }]) {
      vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue({
        status: 'committed',
        kind: 'reserve',
        requestHash,
        response,
      } as never);
      await expect(reserveLines(
        storeId,
        [{ productId, quantity: 2 }],
        undefined,
        operationKey,
      )).rejects.toMatchObject({
        details: { code: 'STOCK_OPERATION_JOURNAL_INVALID' },
      });
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.stockSlot.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a committed key reused with a different request hash', async () => {
    const operationKey = `reserve:${crypto.randomUUID()}`;
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue({
      status: 'committed',
      kind: 'reserve',
      requestHash: 'different-request-hash',
      response: { ok: true },
    } as never);

    await expect(reserveLines(
      storeId,
      [{ productId, quantity: 2 }],
      undefined,
      operationKey,
    )).rejects.toMatchObject({
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('releaseLines (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves HARD back to AVAILABLE', async () => {
    vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
      id: 'hard-1',
      storeId,
      productId,
      quantity: 5,
      status: 'HARD',
    } as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await releaseLines(storeId, [{ productId, quantity: 3 }])).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { id: 'hard-1', quantity: { gte: 3 } },
      data: { quantity: { decrement: 3 } },
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId, quantity: 3, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: { increment: 3 } },
    });
  });

  it('returns false when HARD insufficient', async () => {
    vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
      id: 'hard-1',
      quantity: 1,
      status: 'HARD',
    } as never);
    expect(await releaseLines(storeId, [{ productId, quantity: 5 }])).toBe(false);
  });
});

describe('consumeLines (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves HARD to CONSUMED', async () => {
    vi.mocked(prisma.stockSlot.findFirst).mockResolvedValue({
      id: 'hard-1',
      storeId,
      productId,
      quantity: 4,
      status: 'HARD',
    } as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await consumeLines(storeId, [{ productId, quantity: 2 }])).toBe(true);
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'CONSUMED', holderKey: '' } },
      create: { storeId, productId, quantity: 2, status: 'CONSUMED', holderKey: '' },
      update: { quantity: { increment: 2 } },
    });
  });
});

describe('restock (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('upserts AVAILABLE quantity', async () => {
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);
    expect(await restock(productId, storeId, 10)).toBe(true);
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId, quantity: 10, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: { increment: 10 } },
    });
  });

  it('rejects non-positive quantity', async () => {
    expect(await restock(productId, storeId, 0)).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('countLines (service)', () => {
  const storeId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const actor = { actorId: crypto.randomUUID(), actorRole: 'manager', reason: 'cycle count' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets AVAILABLE absolutely (not increment) per submitted line', async () => {
    const anotherProductId = crypto.randomUUID();
    const ascendingIds = [productId, anotherProductId].sort();
    const lines = [...ascendingIds].reverse().map((productId) => ({ productId, countedQty: 7 }));
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await countLines(storeId, lines, actor)).toBe(true);
    expect(prisma.inventoryAdjustment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        reason: actor.reason,
      }),
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId, quantity: 7, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: 7 },
    });
    expect(prisma.stockSlot.findMany).toHaveBeenNthCalledWith(1, {
      where: { storeId, productId: ascendingIds[0], status: { in: ['SOFT', 'HARD'] } },
      select: { quantity: true },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'Serializable' },
    );
  });

  it('subtracts SOFT/HARD so a shelf count cannot oversell reservations', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([{ quantity: 4 }] as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);
    expect(await countLines(storeId, [{ productId, countedQty: 10 }], actor)).toBe(true);
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId, quantity: 6, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: 6 },
    });
  });

  it('accepts zero (shelf empty) and rejects negatives / duplicates / empty', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);
    expect(await countLines(storeId, [{ productId, countedQty: 0 }], actor)).toBe(true);
    vi.mocked(prisma.$transaction).mockClear();
    expect(await countLines(storeId, [{ productId, countedQty: -1 }], actor)).toBe(false);
    expect(
      await countLines(storeId, [
        { productId, countedQty: 1 },
        { productId, countedQty: 2 },
      ], actor),
    ).toBe(false);
    expect(await countLines(storeId, [], actor)).toBe(false);
    expect(await countLines(storeId, [{ productId, countedQty: 1 }], { actorId: '', actorRole: 'manager' })).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('softReserveLines (service)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves AVAILABLE to SOFT with reservedUntil TTL', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await softReserveLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { storeId, productId: p1, status: 'AVAILABLE', quantity: { gte: 2 } },
      data: { quantity: { decrement: 2 } },
    });
    const upsertCall = vi.mocked(prisma.stockSlot.upsert).mock.calls[0]![0];
    expect(upsertCall.create.status).toBe('SOFT');
    expect(upsertCall.create.reservedUntil).toBeInstanceOf(Date);
  });

  it('fails all-or-nothing when stock is short', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await softReserveLines(storeId, [{ productId: p1, quantity: 5 }])).toBe(false);
  });
});

describe('promoteLines (service)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves live SOFT to HARD without clearing the remaining expiry', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { storeId, productId: p1, status: 'SOFT', holderKey: '', quantity: { gte: 2 }, reservedUntil: { gt: expect.any(Date) } },
      data: { quantity: { decrement: 2 } },
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId: p1, status: 'HARD', holderKey: '' } },
      create: { storeId, productId: p1, quantity: 2, status: 'HARD', holderKey: '' },
      update: { quantity: { increment: 2 } },
    });
  });

  it('propagates an uncertain promotion result rather than authorizing fallback', async () => {
    const error = new Error('database connection lost');
    const operationKey = 'promotion:' + crypto.randomUUID();
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockOperation.findUnique).mockResolvedValue(null as never);
    vi.mocked(prisma.stockSlot.updateMany).mockRejectedValueOnce(error);
    await expect(promoteLines(storeId, [{ productId: p1, quantity: 2 }], 'buyer-a', operationKey)).rejects.toBe(error);
    expect(prisma.stockOperation.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
  });

  it('replays a committed promotion journal after an uncertain result', async () => {
    const holderKey = 'buyer-a';
    const operationKey = 'promotion:' + crypto.randomUUID();
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ storeId, lines: [[p1, 2]], holderKey })).digest('hex');
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockOperation.findUnique)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        status: 'committed', kind: 'promote', requestHash, response: { ok: true },
      } as never);
    vi.mocked(prisma.stockSlot.updateMany).mockRejectedValueOnce(new Error('commit acknowledgement lost'));
    expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }], holderKey, operationKey)).toBe(true);
    expect(prisma.stockOperation.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
  });

  it('fails when no SOFT hold exists', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(false);
  });
});

describe('releaseSoftLines (service)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('moves SOFT back to AVAILABLE without clearing the remaining expiry', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await releaseSoftLines(storeId, [{ productId: p1, quantity: 2 }])).toBe(true);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { storeId, productId: p1, status: 'SOFT', holderKey: '', quantity: { gte: 2 } },
      data: { quantity: { decrement: 2 } },
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId: p1, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId: p1, quantity: 2, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: { increment: 2 } },
    });
  });
});

describe('per-holder SOFT holds (cart race fix)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('promote decrements the holder\u2019s own row, never another cart\u2019s hold', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    await promoteLines(storeId, [{ productId: p1, quantity: 2 }], 'buyer-a');
    // WHERE must pin holderKey — a bucket-less promote cannot drain other carts
    const call = vi.mocked(prisma.stockSlot.updateMany).mock.calls[0]![0] as {
      where: { holderKey?: string };
    };
    expect(call.where.holderKey).toBe('buyer-a');
  });

  it('another cart\u2019s promote does not match when own hold expired (count 0 \u2192 false)', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await promoteLines(storeId, [{ productId: p1, quantity: 2 }], 'buyer-b')).toBe(false);
  });

  it('softReserve keys the SOFT row by holder', async () => {
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    await softReserveLines(storeId, [{ productId: p1, quantity: 1 }], 60_000, 'buyer-c');
    const up = vi.mocked(prisma.stockSlot.upsert).mock.calls[0]![0] as {
      where: Record<string, unknown>;
      create: { holderKey?: string };
    };
    expect(up.where['storeId_productId_status_holderKey']).toMatchObject({ holderKey: 'buyer-c' });
    expect(up.create.holderKey).toBe('buyer-c');
  });

  it('expiry sweeps lapse rows per-row (no shared-row TTL), regardless of other holders', async () => {
    // Two holders with independent rows: A lapsed, B live.
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
      { id: 'soft-a', storeId, productId: p1, quantity: 2, reservedUntil: new Date('2026-08-03T00:00:00Z') },
    ] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.deleteMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    await expireSoftReservations(new Date('2026-08-03T00:01:00Z'));
    // only the single lapsed row is drained — B's row never fetched (reservedUntil not yet due)
    const sweep = vi.mocked(prisma.stockSlot.findMany).mock.calls[0]![0] as { where: unknown };
    expect(sweep.where).toEqual({ status: 'SOFT', reservedUntil: { lt: new Date('2026-08-03T00:01:00Z') } });
  });
});

describe('expireSoftReservations (service)', () => {
  const storeId = crypto.randomUUID();
  const p1 = crypto.randomUUID();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not release a hold changed after the expiry scan', async () => {
    const expiredAt = new Date('2026-08-03T00:00:00Z');
    const now = new Date('2026-08-03T00:01:00Z');
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
      { id: 'renewed', storeId, productId: p1, quantity: 3, reservedUntil: expiredAt },
    ] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    expect(await expireSoftReservations(now)).toBe(0);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { id: 'renewed', status: 'SOFT', quantity: 3, reservedUntil: { equals: expiredAt, lt: now } },
      data: { quantity: { decrement: 3 }, reservedUntil: null },
    });
    expect(prisma.stockSlot.deleteMany).not.toHaveBeenCalled();
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
  });

  it('returns SOFT rows to AVAILABLE after TTL lapse', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
      { id: 'soft-1', storeId, productId: p1, quantity: 3, reservedUntil: new Date('2026-08-03T00:00:00Z') },
    ] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.deleteMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await expireSoftReservations(new Date('2026-08-03T00:01:00Z'))).toBe(1);
    expect(prisma.stockSlot.updateMany).toHaveBeenCalledWith({
      where: { id: 'soft-1', status: 'SOFT', quantity: 3, reservedUntil: { equals: new Date('2026-08-03T00:00:00Z'), lt: new Date('2026-08-03T00:01:00Z') } },
      data: { quantity: { decrement: 3 }, reservedUntil: null },
    });
    expect(prisma.stockSlot.deleteMany).toHaveBeenCalledWith({
      where: { id: 'soft-1', quantity: 0 },
    });
    expect(prisma.stockSlot.upsert).toHaveBeenCalledWith({
      where: { storeId_productId_status_holderKey: { storeId, productId: p1, status: 'AVAILABLE', holderKey: '' } },
      create: { storeId, productId: p1, quantity: 3, status: 'AVAILABLE', holderKey: '' },
      update: { quantity: { increment: 3 } },
    });
    // no in-place status flip — would collide with the existing AVAILABLE row
    expect(prisma.stockSlot.update).not.toHaveBeenCalled();
  });

  it('skips rows a concurrent expirer already drained', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([
      { id: 'soft-1', storeId, productId: p1, quantity: 3, reservedUntil: new Date('2026-08-03T00:00:00Z') },
    ] as never);
    vi.mocked(prisma.stockSlot.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.stockSlot.upsert).mockResolvedValue({} as never);

    expect(await expireSoftReservations(new Date('2026-08-03T00:01:00Z'))).toBe(0);
    expect(prisma.stockSlot.upsert).not.toHaveBeenCalled();
  });

  it('no-ops when nothing expired', async () => {
    vi.mocked(prisma.stockSlot.findMany).mockResolvedValue([] as never);
    expect(await expireSoftReservations()).toBe(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

