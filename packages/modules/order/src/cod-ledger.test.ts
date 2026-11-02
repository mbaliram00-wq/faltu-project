import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@faltu/db', () => {
  const codCollection = { findUnique: vi.fn(), create: vi.fn() };
  const order = { findUnique: vi.fn(), updateMany: vi.fn() };
  const tx = { codCollection, order };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { prisma };
});

vi.mock('@faltu/utils/error', () => {
  const make = (statusCode: number) => (message: string, details?: unknown) =>
    Object.assign(new Error(message), { statusCode, details });
  return {
    badRequest: make(400),
    conflict: make(409),
    notFound: make(404),
  };
});

import { prisma } from '@faltu/db';
import { recordCodCollection } from './repository.js';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const RIDER_ID = '22222222-2222-4222-8222-222222222222';
const KEY = 'cod_attempt_0001';

function orderRow(collectedPaisa = 0) {
  return {
    id: ORDER_ID,
    buyerId: '33333333-3333-4333-8333-333333333333',
    storeId: '44444444-4444-4444-8444-444444444444',
    status: 'IN_TRANSIT',
    totalPaisa: 1_000,
    deliveryFeePaisa: 0,
    surgeMultiplier: 1,
    surgeFeePaisa: 0,
    version: 3,
    paymentMethod: 'COD',
    codDuePaisa: 1_000,
    codCollectedPaisa: collectedPaisa,
    codStatus: collectedPaisa > 0 ? 'PARTIAL' : 'UNPAID',
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
    items: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('recordCodCollection tender provenance', () => {
  it('persists UPI with the amount, actor and idempotency key in the same transaction', async () => {
    vi.mocked(prisma.codCollection.findUnique).mockResolvedValue(null as never);
    vi.mocked(prisma.codCollection.create).mockResolvedValue({} as never);
    vi.mocked(prisma.order.findUnique)
      .mockResolvedValueOnce(orderRow(0) as never)
      .mockResolvedValueOnce(orderRow(400) as never);
    vi.mocked(prisma.order.updateMany).mockResolvedValue({ count: 1 } as never);

    const result = await recordCodCollection({
      orderId: ORDER_ID,
      amountPaisa: 400,
      method: 'UPI',
      idempotencyKey: KEY,
      actorId: RIDER_ID,
    });

    expect(prisma.codCollection.create).toHaveBeenCalledWith({
      data: {
        orderId: ORDER_ID,
        idempotencyKey: KEY,
        amountPaisa: 400,
        method: 'UPI',
        actorId: RIDER_ID,
      },
    });
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: ORDER_ID, version: 3, codCollectedPaisa: 0 },
      data: {
        codCollectedPaisa: 400,
        codStatus: 'PARTIAL',
        version: { increment: 1 },
      },
    });
    expect(result).toMatchObject({ replayed: false, order: { codCollectedPaisa: 400 } });
  });

  it('rejects same-key replay if a known tender method changes', async () => {
    vi.mocked(prisma.codCollection.findUnique).mockResolvedValue({
      amountPaisa: 400,
      method: 'CASH',
    } as never);

    await expect(recordCodCollection({
      orderId: ORDER_ID,
      amountPaisa: 400,
      method: 'UPI',
      idempotencyKey: KEY,
      actorId: RIDER_ID,
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'IDEMPOTENCY_CONFLICT' },
    });

    expect(prisma.codCollection.create).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('keeps legacy NULL tender unknown on replay instead of relabelling it', async () => {
    vi.mocked(prisma.codCollection.findUnique).mockResolvedValue({
      amountPaisa: 400,
      method: null,
    } as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValue(orderRow(400) as never);

    const result = await recordCodCollection({
      orderId: ORDER_ID,
      amountPaisa: 400,
      method: 'CASH',
      idempotencyKey: KEY,
      actorId: RIDER_ID,
    });

    expect(result.replayed).toBe(true);
    expect(prisma.codCollection.create).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
});
