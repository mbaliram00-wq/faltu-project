import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const prisma = {
    order: { findMany: vi.fn().mockResolvedValue([]) },
    user: { findMany: vi.fn() },
    dispatchAssignment: { findMany: vi.fn() },
    payoutSettlement: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    payout: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    payoutClawback: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
    payment: { aggregate: vi.fn(), findMany: vi.fn() },
    financialSettlement: { upsert: vi.fn(), findMany: vi.fn() },
    // $transaction replays the callback against the mocked models (tx === prisma)
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  };
  return { prisma, Prisma: { DbNull: 'DB_NULL' } };
});

import { prisma } from '@faltu/db';
import {
  calculateWeeklySettlements,
  getSettlementsForPayee,
  getStaleSettlements,
  createPayout,
  getEarnings,
  createClawback,
  applyClawback,
  ingestFinancialSettlement,
  getMismatches,
} from './service.js';

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps implementations — reset the partner-leg default so
  // tests not mocking order.findMany don't inherit the previous test's rows.
  vi.mocked(prisma.order.findMany).mockResolvedValue([]);
});

const ASSIGNMENT = (riderId: string, orderId: string) => ({
  riderId,
  order: { id: orderId },
});

describe('calculateWeeklySettlements', () => {
  it('fails closed when delivered rider work has no approved rate card', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      ASSIGNMENT('r1', 'o1'),
      ASSIGNMENT('r1', 'o2'),
    ] as never);

    await expect(calculateWeeklySettlements('2026-W31')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
      details: {
        code: 'RIDER_RATE_CARD_NOT_CONFIGURED',
        week: '2026-W31',
        affectedDeliveryCount: 2,
      },
    });

    // The batch is stopped before partner queries or any settlement mutation.
    expect(prisma.order.findMany).not.toHaveBeenCalled();
    expect(prisma.payoutSettlement.findMany).not.toHaveBeenCalled();
    expect(prisma.payoutSettlement.create).not.toHaveBeenCalled();
    expect(prisma.payoutSettlement.update).not.toHaveBeenCalled();
  });

  it('creates READY settlements per partner from menu stores only, excluding delivery fee', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.order.findMany).mockResolvedValue([
      { id: 'o1', totalPaisa: 10_000, deliveryFeePaisa: 2_000, store: { partnerId: 'p1', cuisine: 'north-indian' } },
      { id: 'o2', totalPaisa: 5_000, deliveryFeePaisa: 0, store: { partnerId: 'p1', cuisine: 'north-indian' } },
      { id: 'o3', totalPaisa: 8_000, deliveryFeePaisa: 1_000, store: { partnerId: 'p2', cuisine: 'south-indian' } },
      { id: 'o4', totalPaisa: 9_000, deliveryFeePaisa: 0, store: { partnerId: 'p3', cuisine: null } },
      { id: 'o5', totalPaisa: 4_000, deliveryFeePaisa: 0, store: { partnerId: null, cuisine: 'north-indian' } },
    ] as never);
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.payoutSettlement.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 's', ...args.data })) as never);

    const out = await calculateWeeklySettlements('2026-W31');

    expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.payoutSettlement.create).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(prisma.payoutSettlement.create).mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data,
    );
    // p1: food = (10000-2000) + (5000-0) = 13000, 15% = 1950, net = 11050
    // p2: food = (8000-1000) = 7000, 15% = 1050, net = 5950
    // p3: dark store (cuisine null) — skipped
    // o5: partnerId null — skipped
    expect(calls).toEqual([
      expect.objectContaining({ payeeId: 'p1', payeeType: 'partner', grossPaisa: 13_000, deductionsPaisa: 1950, netPaisa: 11_050 }),
      expect.objectContaining({ payeeId: 'p2', payeeType: 'partner', grossPaisa: 7_000, deductionsPaisa: 1050, netPaisa: 5_950 }),
    ]);
    expect(out).toHaveLength(2);
  });

  it('does not write any settlement when rider compensation is unconfigured', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([
      ASSIGNMENT('r1', 'o1'),
      ASSIGNMENT('r2', 'o2'),
    ] as never);

    await expect(calculateWeeklySettlements('2026-W31')).rejects.toMatchObject({
      details: { code: 'RIDER_RATE_CARD_NOT_CONFIGURED' },
    });

    expect(prisma.payoutSettlement.create).not.toHaveBeenCalled();
    expect(prisma.payoutSettlement.update).not.toHaveBeenCalled();
  });

  it('skips payees with no deliveries in the week', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.payoutSettlement.create).mockImplementation((() => Promise.resolve({})) as never);
    const out = await calculateWeeklySettlements('2026-W31');
    expect(out).toHaveLength(0);
    expect(prisma.payoutSettlement.create).not.toHaveBeenCalled();
  });

  it.each(['READY', 'PAYOUT_CREATED'] as const)(
    'does not overwrite existing %s partner settlements',
    async (status) => {
      vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.order.findMany).mockResolvedValue([
        { id: 'o1', totalPaisa: 10_000, deliveryFeePaisa: 0, store: { partnerId: 'p1', cuisine: 'north-indian' } },
      ] as never);
      vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
        { id: 'existing', payeeId: 'p1', payeeType: 'partner', status },
      ] as never);

      const out = await calculateWeeklySettlements('2026-W31');

      expect(out).toHaveLength(0);
      expect(prisma.payoutSettlement.update).not.toHaveBeenCalled();
      expect(prisma.payoutSettlement.create).not.toHaveBeenCalled();
    },
  );

  it.each(['FAILED', 'CALCULATING'] as const)(
    're-opens %s partner settlements using the partner fee calculation',
    async (status) => {
      vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.order.findMany).mockResolvedValue([
        { id: 'o1', totalPaisa: 10_000, deliveryFeePaisa: 0, store: { partnerId: 'p1', cuisine: 'north-indian' } },
      ] as never);
      vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
        { id: 'existing', payeeId: 'p1', payeeType: 'partner', status },
      ] as never);
      vi.mocked(prisma.payoutSettlement.update).mockImplementation(((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'existing', ...args.data })) as never);

      const out = await calculateWeeklySettlements('2026-W31');

      expect(prisma.payoutSettlement.update).toHaveBeenCalledWith({
        where: { id: 'existing' },
        data: expect.objectContaining({
          status: 'READY',
          grossPaisa: 10_000,
          deductionsPaisa: 1_500,
          netPaisa: 8_500,
        }),
      });
      expect(out).toHaveLength(1);
    },
  );
});

describe('getSettlementsForPayee', () => {
  it('returns order count and a minimal payout summary scoped to the same payee', async () => {
    const createdAt = new Date('2026-11-01T10:00:00.000Z');
    const processedAt = new Date('2026-11-02T10:00:00.000Z');
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      {
        id: 's1',
        payeeId: 'partner-1',
        payeeType: 'partner',
        week: '2026-W44',
        grossPaisa: 20_000,
        deductionsPaisa: 3_000,
        netPaisa: 17_000,
        status: 'PAYOUT_CREATED',
        orderIds: ['o1', 'o2'],
        createdAt,
        updatedAt: processedAt,
      },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([
      {
        id: 'payout-1',
        settlementId: 's1',
        amountPaisa: 17_000,
        method: 'bank',
        status: 'PROCESSING',
        gatewayPayoutId: 'pout_123',
        createdAt,
        processedAt: null,
      },
    ] as never);

    const result = await getSettlementsForPayee('partner-1', 'partner', 10);

    expect(prisma.payout.findMany).toHaveBeenCalledWith({
      where: { settlementId: { in: ['s1'] }, payeeId: 'partner-1', payeeType: 'partner' },
      select: {
        id: true,
        settlementId: true,
        amountPaisa: true,
        method: true,
        status: true,
        gatewayPayoutId: true,
        createdAt: true,
        processedAt: true,
      },
    });
    expect(result[0]).toMatchObject({
      id: 's1',
      orderCount: 2,
      payout: {
        id: 'payout-1',
        amountPaisa: 17_000,
        method: 'bank',
        status: 'PROCESSING',
        gatewayPayoutId: 'pout_123',
        createdAt,
        processedAt: null,
      },
    });
    expect(result[0]?.payout).toEqual({
      id: 'payout-1',
      amountPaisa: 17_000,
      method: 'bank',
      status: 'PROCESSING',
      gatewayPayoutId: 'pout_123',
      createdAt,
      processedAt: null,
    });
  });

  it('does not query payouts when the payee has no settlements', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);

    await expect(getSettlementsForPayee('partner-1', 'partner', 10)).resolves.toEqual([]);

    expect(prisma.payout.findMany).not.toHaveBeenCalled();
  });

  it('preserves unknown order counts when legacy settlement order IDs are null', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      {
        id: 's-legacy',
        payeeId: 'partner-1',
        payeeType: 'partner',
        week: '2026-W40',
        grossPaisa: 5_000,
        deductionsPaisa: 750,
        netPaisa: 4_250,
        status: 'READY',
        orderIds: null,
        createdAt: new Date('2026-10-01T10:00:00.000Z'),
        updatedAt: new Date('2026-10-01T10:00:00.000Z'),
      },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);

    const result = await getSettlementsForPayee('partner-1', 'partner', 10);

    expect(result[0]?.orderCount).toBeNull();
    expect(result[0]?.payout).toBeNull();
  });

  it('returns no payout details when the settlement has no matching payout', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      {
        id: 's2',
        payeeId: 'partner-1',
        payeeType: 'partner',
        week: '2026-W44',
        grossPaisa: 10_000,
        deductionsPaisa: 1_500,
        netPaisa: 8_500,
        status: 'READY',
        orderIds: [],
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
        updatedAt: new Date('2026-11-01T10:00:00.000Z'),
      },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);

    const result = await getSettlementsForPayee('partner-1', 'partner', 10);

    expect(result[0]).toMatchObject({ id: 's2', orderCount: 0, payout: null });
  });
});

describe('getStaleSettlements', () => {
  it('keys the query on readiedAt (or createdAt fallback) and selects only safe fields', async () => {
    const now = Date.now();
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      { id: 's1', payeeId: 'private-1', payeeType: 'partner', week: '2026-W45', grossPaisa: 10000,
        deductionsPaisa: 1500, netPaisa: 8500, status: 'READY', orderIds: ['o1'],
        readiedAt: new Date(now - 10 * 86400000), createdAt: new Date(now - 30 * 86400000), updatedAt: new Date(now - 10 * 86400000) },
      { id: 's2', payeeId: 'private-2', payeeType: 'rider', week: '2026-W45', grossPaisa: 5000,
        deductionsPaisa: 0, netPaisa: 5000, status: 'READY', orderIds: ['o2'],
        readiedAt: null, createdAt: new Date(now - 20 * 86400000), updatedAt: new Date(now - 20 * 86400000) },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);
    const out = await getStaleSettlements(7);
    expect(out).toHaveLength(2);
    expect(out[0]).not.toHaveProperty('payeeId');
    expect(out[0]).not.toHaveProperty('orderIds');
    const query = vi.mocked(prisma.payoutSettlement.findMany).mock.calls[0]?.[0] as {
      where: { status: string; OR: unknown[] };
      select: Record<string, boolean>;
    };
    expect(query.where.status).toBe('READY');
    expect(query.where.OR).toHaveLength(2);
    expect(query.select).toEqual({
      id: true, payeeType: true, week: true, grossPaisa: true, deductionsPaisa: true,
      netPaisa: true, status: true, readiedAt: true, createdAt: true, updatedAt: true,
    });
  });

  it('omits unknown payee types from the admin attention projection', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      { id: 'valid', payeeType: 'partner', week: '2026-W45', grossPaisa: 1000,
        deductionsPaisa: 100, netPaisa: 900, status: 'READY', readiedAt: new Date(),
        createdAt: new Date(), updatedAt: new Date() },
      { id: 'unknown', payeeType: 'supplier', week: '2026-W45', grossPaisa: 1000,
        deductionsPaisa: 100, netPaisa: 900, status: 'READY', readiedAt: new Date(),
        createdAt: new Date(), updatedAt: new Date() },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);
    const out = await getStaleSettlements(7);
    expect(out.map((row) => row.id)).toEqual(['valid']);
    expect(out[0]?.payeeType).toBe('partner');
  });

  it('excludes settlements with a live payout but keeps ones whose payout FAILED', async () => {
    const oldReady = { id: 's1', payeeType: 'partner', week: '2026-W45', grossPaisa: 10000,
      deductionsPaisa: 1500, netPaisa: 8500, status: 'READY', readiedAt: new Date(Date.now() - 10 * 86400000),
      createdAt: new Date(), updatedAt: new Date() };
    const oldFailed = { id: 's2', payeeType: 'rider', week: '2026-W45', grossPaisa: 7000,
      deductionsPaisa: 0, netPaisa: 7000, status: 'READY', readiedAt: new Date(Date.now() - 10 * 86400000),
      createdAt: new Date(), updatedAt: new Date() };
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([oldReady, oldFailed] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([{ settlementId: 's1' }] as never);
    const out = await getStaleSettlements(7);
    expect(out).toEqual([{ ...oldFailed, status: 'READY', payeeType: 'rider' }]);
    expect(prisma.payout.findMany).toHaveBeenCalledWith({
      where: { settlementId: { in: ['s1', 's2'] }, status: { not: 'FAILED' } },
      select: { settlementId: true },
    });
  });
});

describe('createPayout', () => {
  it('is idempotent on idempotencyKey', async () => {
    const existing = { id: 'p1', status: 'PENDING' };
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(existing as never);
    const out = await createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      amountPaisa: 1000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k1',
    });
    expect(out).toBe(existing);
    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('creates a PENDING payout in the same transaction that claims the settlement', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 12_750,
    } as never);
    vi.mocked(prisma.payoutSettlement.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.payout.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'p1', ...args.data })) as never);

    const out = await createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      settlementId: 's1',
      amountPaisa: 12_750,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k1',
    });

    expect(out).toMatchObject({ status: 'PENDING', amountPaisa: 12_750 });
    expect(prisma.payoutSettlement.updateMany).toHaveBeenCalledWith({
      where: {
        id: 's1',
        status: 'READY',
        payeeId: 'r1',
        payeeType: 'rider',
        netPaisa: 12_750,
      },
      data: { status: 'PAYOUT_CREATED' },
    });
    expect(prisma.payoutSettlement.update).not.toHaveBeenCalled();
    expect(prisma.payout.create).toHaveBeenCalledTimes(1);
  });

  it('does not insert a payout when the atomic settlement claim was lost', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 12_750,
    } as never);
    vi.mocked(prisma.payoutSettlement.updateMany).mockResolvedValue({ count: 0 } as never);

    await expect(createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      settlementId: 's1',
      amountPaisa: 12_750,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'racing-key',
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'SETTLEMENT_NOT_READY' },
    });

    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('maps a conflicting settlement payout to a typed 409 instead of leaking P2002', async () => {
    const existingSettlementPayout = { id: 'existing-payout', settlementId: 's1', status: 'PENDING' };
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce(null) // initial idempotency read
      .mockResolvedValueOnce(null) // concurrent idempotency winner read
      .mockResolvedValueOnce(existingSettlementPayout as never); // settlement unique read
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 12_750,
    } as never);
    vi.mocked(prisma.payoutSettlement.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.payout.create).mockRejectedValue({ code: 'P2002' });

    await expect(createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      settlementId: 's1',
      amountPaisa: 12_750,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'fresh-key',
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PAYOUT_ALREADY_CREATED' },
    });
  });

  it('rejects a settlement-linked payout when the caller overrides the settlement payee', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 12_750,
    } as never);
    await expect(createPayout({
      payeeId: 'r2',
      payeeType: 'rider',
      settlementId: 's1',
      amountPaisa: 12_750,
      method: 'upi',
      accountSnapshot: { razorpayFundAccountId: 'fa_other' },
      idempotencyKey: 'mismatch-key',
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PAYOUT_PAYEE_MISMATCH' },
    });

    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('rejects a caller-supplied Razorpay fund account before creating a payout', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    await expect(createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      amountPaisa: 12_750,
      method: 'upi',
      accountSnapshot: { razorpayFundAccountId: 'fa_untrusted' },
      idempotencyKey: 'untrusted-destination',
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PAYOUT_DESTINATION_UNVERIFIED' },
    });

    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('does not mark a settlement paid when its destination is unverified', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 12_750,
    } as never);
    await expect(createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      settlementId: 's1',
      amountPaisa: 12_750,
      method: 'upi',
      accountSnapshot: { razorpayFundAccountId: 'fa_untrusted' },
      idempotencyKey: 'unverified-settlement-destination',
    })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PAYOUT_DESTINATION_UNVERIFIED' },
    });

    expect(prisma.payout.create).not.toHaveBeenCalled();
    expect(prisma.payoutSettlement.update).not.toHaveBeenCalled();
  });
});

describe('clawbacks', () => {
  const paidOrigin = (overrides: Record<string, unknown> = {}) => ({
    id: 'p1',
    payeeId: 'r1',
    payeeType: 'rider',
    amountPaisa: 2_000_000,
    status: 'SUCCESS',
    ...overrides,
  });

  it('createClawback requires an existing payout', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    await expect(createClawback({ payoutId: 'p1', amountPaisa: 500, reason: 'FRAUD_DELIVERY' }))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it('createClawback records a PENDING entry for a successfully paid payout', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin() as never);
    vi.mocked(prisma.payoutClawback.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'c1', ...args.data })) as never);
    const out = await createClawback({ payoutId: 'p1', amountPaisa: 500, reason: 'COLLUSION' });
    expect(out).toMatchObject({ status: 'PENDING', amountPaisa: 500 });
  });

  it('rejects clawback creation when the original payout is not SUCCESS', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin({ status: 'PROCESSING' }) as never);
    await expect(createClawback({ payoutId: 'p1', amountPaisa: 500, reason: 'FRAUD_DELIVERY' }))
      .rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'CLAWBACK_ORIGIN_NOT_PAID' },
      });
    expect(prisma.payoutClawback.create).not.toHaveBeenCalled();
  });

  it('rejects a clawback larger than the original paid amount', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin({ amountPaisa: 500 }) as never);
    await expect(createClawback({ payoutId: 'p1', amountPaisa: 501, reason: 'FRAUD_DELIVERY' }))
      .rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'CLAWBACK_EXCEEDS_ORIGINAL' },
      });
    expect(prisma.payoutClawback.create).not.toHaveBeenCalled();
  });

  it('requires a demand notice for clawback above Rs 10,000', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin() as never);
    await expect(createClawback({ payoutId: 'p1', amountPaisa: 1_000_001, reason: 'FRAUD_DELIVERY' }))
      .rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'CLAWBACK_DEMAND_REQUIRED' },
      });
    expect(prisma.payoutClawback.create).not.toHaveBeenCalled();
  });

  it('accepts clawback at the Rs 10,000 boundary without notice', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin({ amountPaisa: 1_000_000 }) as never);
    vi.mocked(prisma.payoutClawback.create).mockImplementation((() => Promise.resolve({ id: 'c1' })) as never);
    await createClawback({ payoutId: 'p1', amountPaisa: 1_000_000, reason: 'FRAUD_DELIVERY' });
    expect(prisma.payoutClawback.create).toHaveBeenCalled();
  });

  it('stores the demand notice reference when provided', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(paidOrigin() as never);
    vi.mocked(prisma.payoutClawback.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'c1', ...args.data })) as never);
    const out = await createClawback({
      payoutId: 'p1',
      amountPaisa: 1_500_000,
      reason: 'FAKE_ORDERS',
      demandNoticeRef: 'DN-2026-081',
    });
    expect(out).toMatchObject({ demandNoticeRef: 'DN-2026-081' });
  });

  it('applyClawback rejects already-applied clawbacks', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({ id: 'c1', status: 'APPLIED' } as never);
    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_NOT_PENDING' },
    });
  });

  it('applies exactly once to a future pending payout with the same recipient', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1',
      payoutId: 'p1',
      status: 'PENDING',
      amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);
    vi.mocked(prisma.payoutClawback.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.payout.updateMany).mockResolvedValue({ count: 1 } as never);

    const out = await applyClawback('c1', 'p2');

    expect(prisma.payoutClawback.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', status: 'PENDING' },
      data: { status: 'APPLIED', appliedToPayoutId: 'p2' },
    });
    expect(prisma.payout.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'p2',
        status: 'PENDING',
        payeeId: 'r1',
        payeeType: 'rider',
        amountPaisa: { gte: 500 },
      },
      data: { amountPaisa: { decrement: 500 } },
    });
    expect(prisma.payout.update).not.toHaveBeenCalled();
    expect(out).toMatchObject({ status: 'APPLIED', appliedToPayoutId: 'p2' });
  });

  it.each(['PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED'])(
    'does not change a clawback target in %s status',
    async (status) => {
      vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
        id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
      } as never);
      vi.mocked(prisma.payout.findUnique)
        .mockResolvedValueOnce({
          id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status,
        } as never)
        .mockResolvedValueOnce(paidOrigin() as never);

      await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'CLAWBACK_TARGET_NOT_PENDING' },
      });
      expect(prisma.payoutClawback.updateMany).not.toHaveBeenCalled();
      expect(prisma.payout.updateMany).not.toHaveBeenCalled();
    },
  );

  it('does not apply after the origin payout has been reversed', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin({ status: 'REVERSED' }) as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_ORIGIN_NOT_PAID' },
    });
    expect(prisma.payoutClawback.updateMany).not.toHaveBeenCalled();
    expect(prisma.payout.updateMany).not.toHaveBeenCalled();
  });

  it('rejects clawback when next payout belongs to another rider', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r2', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_RECIPIENT_MISMATCH' },
    });
  });

  it('rejects clawback when payee type does not match', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'partner', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_RECIPIENT_MISMATCH' },
    });
  });

  it('rejects clawback exceeding the future payout amount', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 20_000,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_EXCEEDS_PAYOUT' },
    });
    expect(prisma.payout.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a second concurrent claim when the clawback is no longer PENDING', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);
    vi.mocked(prisma.payoutClawback.updateMany).mockResolvedValue({ count: 0 } as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_NOT_PENDING' },
    });
    expect(prisma.payout.updateMany).not.toHaveBeenCalled();
  });

  it('rejects if the target payout changes before the conditional adjustment', async () => {
    vi.mocked(prisma.payoutClawback.findUnique).mockResolvedValue({
      id: 'c1', payoutId: 'p1', status: 'PENDING', amountPaisa: 500,
    } as never);
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce({
        id: 'p2', payeeId: 'r1', payeeType: 'rider', amountPaisa: 10_000, status: 'PENDING',
      } as never)
      .mockResolvedValueOnce(paidOrigin() as never);
    vi.mocked(prisma.payoutClawback.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.payout.updateMany).mockResolvedValue({ count: 0 } as never);

    await expect(applyClawback('c1', 'p2')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CLAWBACK_TARGET_CHANGED' },
    });
  });
});

describe('ingestFinancialSettlement', () => {
  const base = {
    reportDate: '2026-08-01',
    provider: 'razorpay',
    pspBatchId: 'batch-1',
    pspFeesPaisa: 0,
    pspNetPaisa: 0,
    rawReport: { rows: 1 },
  };

  it('MATCHED on exact zero variance', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 100_000, 0, 100_000, { rows: 1 });
    expect(out).toMatchObject({ status: 'MATCHED', variancePaisa: 0 });
  });

  it('MISMATCH_OVER when PSP reports more than internal ledger', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 120_000, 0, 120_000, { rows: 1 });
    expect(out).toMatchObject({ status: 'MISMATCH_OVER', variancePaisa: 20_000 });
  });

  it('MISMATCH_UNDER when internal ledger exceeds PSP report', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 50_000, 0, 50_000, { rows: 1 });
    expect(out).toMatchObject({ status: 'MISMATCH_UNDER', variancePaisa: -50_000 });
  });

  it('MATCHED for nonzero variance within ₹10 tolerance (PAYMENT_ARCHITECTURE auto-adjust)', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const small = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 100_050, 0, 100_050, { rows: 1 });
    expect(small).toMatchObject({ status: 'MATCHED', variancePaisa: 50 });
    const boundary = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 101_000, 0, 101_000, { rows: 1 });
    expect(boundary).toMatchObject({ status: 'MATCHED', variancePaisa: 1000 });
  });

  it('MISMATCH_OVER just beyond ₹10 tolerance', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 101_001, 0, 101_001, { rows: 1 });
    expect(out).toMatchObject({ status: 'MISMATCH_OVER', variancePaisa: 1001 });
  });

  it('per-txn: lists unmatched internal and PSP lines beyond tolerance', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.payment.findMany).mockResolvedValue([
      { gatewayTxId: 'txn_1' },
      { gatewayTxId: 'txn_2' },
      { gatewayTxId: null },
    ] as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement(
      '2026-08-01', 'razorpay', 'batch-1', 120_000, 0, 120_000,
      [{ paymentId: 'txn_1', amountPaisa: 100_000 }, { paymentId: 'txn_ghost', amountPaisa: 20_000 }],
    );
    expect(out.discrepancies).toEqual({
      internalCount: 3,
      pspCount: 2,
      unmatchedInternal: ['txn_2'],
      unmatchedPsp: ['txn_ghost'],
    });
    const upsertCall = vi.mocked(prisma.financialSettlement.upsert).mock.calls[0]?.[0] as unknown as {
      create: { discrepancies: unknown };
    };
    expect(upsertCall.create.discrepancies).toEqual(out.discrepancies);
  });

  it('per-txn: skips discrepancies for non-array rawReport', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    const out = await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 120_000, 0, 120_000, { source: 'e2e' });
    expect(out.discrepancies).toBeUndefined();
    expect(prisma.payment.findMany).not.toHaveBeenCalled();
  });
});

describe('earnings', () => {
  it('returns current-week accrual and pending payout total', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      { id: 's1', week: '2026-W31', grossPaisa: 15_000, netPaisa: 12_750, status: 'PAYOUT_CREATED', orderIds: ['o1', 'o2'] },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([
      { amountPaisa: 10_000 },
      { amountPaisa: 2_750 },
    ] as never);
    const out = await getEarnings('r1', 'rider');
    expect(out.lastSettledWeek).toEqual({ week: '2026-W31', netPaisa: 12_750 });
    expect(out.pendingPayouts).toBe(12_750);
    expect(out.currentWeek.orderCount).toBe(0); // current week not yet settled
  });
});

describe('getMismatches', () => {
  it('lists only mismatch/review rows', async () => {
    vi.mocked(prisma.financialSettlement.findMany).mockResolvedValue([
      { id: 'f1', reportDate: '2026-08-01', provider: 'razorpay', pspBatchId: 'b1', variancePaisa: 20_000, status: 'MISMATCH_OVER' },
    ] as never);
    const out = await getMismatches(10);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ status: 'MISMATCH_OVER', variancePaisa: 20_000 });
  });
});

describe('getSettlementsForPayee', () => {
  it('returns settlements ordered by week desc', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      { id: 's2', week: '2026-W31', payeeId: 'r1', payeeType: 'rider' },
      { id: 's1', week: '2026-W30', payeeId: 'r1', payeeType: 'rider' },
    ] as never);
    const out = await getSettlementsForPayee('r1', 'rider');
    expect(out).toHaveLength(2);
    expect(prisma.payoutSettlement.findMany).toHaveBeenCalledWith({
      where: { payeeId: 'r1', payeeType: 'rider' },
      orderBy: { week: 'desc' },
      take: 50,
    });
  });

  it('respects custom limit', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    await getSettlementsForPayee('r1', 'rider', 5);
    expect(prisma.payoutSettlement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 5 }),
    );
  });

  it('returns empty array when no settlements exist', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    const out = await getSettlementsForPayee('r1', 'rider');
    expect(out).toEqual([]);
  });
});

describe('calculateWeeklySettlements default week', () => {
  it('defaults to previous week when no week argument given', async () => {
    vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    await calculateWeeklySettlements();
    const where = vi.mocked(prisma.dispatchAssignment.findMany).mock.calls[0]?.[0] as {
      where: { order: { deliveredAt: { gte: Date; lt: Date } } };
    };
    const { gte, lt } = where.where.order.deliveredAt;
    expect(lt.getTime() - gte.getTime()).toBe(7 * 86400000);
  });
});

describe('createPayout edge cases', () => {
  it('resolves payeeId/payeeType from settlementId when not provided', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 5000,
    } as never);
    vi.mocked(prisma.payout.create).mockImplementation(((args: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'p1', ...args.data })) as never);
    const out = await createPayout({
      settlementId: 's1',
      amountPaisa: 5000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k1',
    });
    expect(out).toMatchObject({ payeeId: 'r1', payeeType: 'rider' });
  });

  it('throws 404 when settlementId references nonexistent settlement', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue(null);
    await expect(createPayout({
      settlementId: 'missing',
      amountPaisa: 5000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k2',
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects an amount that is not the settlement net', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'READY', netPaisa: 5000,
    } as never);
    await expect(createPayout({
      settlementId: 's1',
      amountPaisa: 999,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k5',
    })).rejects.toMatchObject({ statusCode: 409, details: { code: 'PAYOUT_AMOUNT_MISMATCH' } });
    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('refuses to pay a settlement that is not READY (double-payout guard)', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.payoutSettlement.findUnique).mockResolvedValue({
      id: 's1', payeeId: 'r1', payeeType: 'rider', status: 'PAYOUT_CREATED', netPaisa: 5000,
    } as never);
    await expect(createPayout({
      settlementId: 's1',
      amountPaisa: 5000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k6',
    })).rejects.toMatchObject({ statusCode: 409, details: { code: 'SETTLEMENT_NOT_READY' } });
    expect(prisma.payout.create).not.toHaveBeenCalled();
  });

  it('throws 400 when no payeeId/payeeType and no settlementId', async () => {
    vi.mocked(prisma.payout.findUnique).mockResolvedValue(null);
    await expect(createPayout({
      amountPaisa: 5000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k3',
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('handles concurrent idempotencyKey race (P2002)', async () => {
    vi.mocked(prisma.payout.findUnique)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'p_winner', status: 'PENDING' } as never);
    const uniqueError = Object.assign(new Error('Unique constraint'), { code: 'P2002' });
    vi.mocked(prisma.payout.create).mockRejectedValue(uniqueError);
    const out = await createPayout({
      payeeId: 'r1',
      payeeType: 'rider',
      amountPaisa: 5000,
      method: 'bank',
      accountSnapshot: {},
      idempotencyKey: 'k_race',
    });
    expect(out).toMatchObject({ id: 'p_winner' });
  });
});

describe('getEarnings edge cases', () => {
  it('returns zeroed currentWeek and null lastSettledWeek when no settlements', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);
    const out = await getEarnings('r1', 'rider');
    expect(out.currentWeek).toEqual({ grossPaisa: 0, netPaisa: 0, orderCount: 0 });
    expect(out.lastSettledWeek).toBeNull();
    expect(out.pendingPayouts).toBe(0);
  });

  it('includes current week accrual when settlement exists for this week', async () => {
    // Replicate isoWeek() from service.ts to get the exact week string
    const now = new Date();
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 4 - (d.getDay() || 7));
    const yearStart = new Date(d.getFullYear(), 0, 1);
    const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    const currentWeek = `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;

    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([
      { id: 's1', week: currentWeek, grossPaisa: 20_000, netPaisa: 17_000, status: 'READY', orderIds: ['o1', 'o2', 'o3'] },
    ] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([] as never);
    const out = await getEarnings('r1', 'rider');
    expect(out.currentWeek.grossPaisa).toBe(20_000);
    expect(out.currentWeek.netPaisa).toBe(17_000);
    expect(out.currentWeek.orderCount).toBe(3);
  });

  it('sums pending payouts across PENDING and PROCESSING statuses', async () => {
    vi.mocked(prisma.payoutSettlement.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.payout.findMany).mockResolvedValue([
      { amountPaisa: 5000 },
      { amountPaisa: 3000 },
      { amountPaisa: 2000 },
    ] as never);
    const out = await getEarnings('r1', 'rider');
    expect(out.pendingPayouts).toBe(10_000);
  });
});

describe('ingestFinancialSettlement date window', () => {
  it('aggregates CONFIRMED payments over the UTC day of reportDate', async () => {
    vi.mocked(prisma.payment.aggregate).mockResolvedValue({ _sum: { amountPaisa: 100_000 } } as never);
    vi.mocked(prisma.financialSettlement.upsert).mockImplementation((() => Promise.resolve({})) as never);
    await ingestFinancialSettlement('2026-08-01', 'razorpay', 'batch-1', 100_000, 0, 100_000, { rows: 1 });
    const where = vi.mocked(prisma.payment.aggregate).mock.calls[0]![0]!.where;
    expect(where).toMatchObject({
      status: 'CONFIRMED',
      provider: 'razorpay',
      createdAt: { gte: new Date(Date.UTC(2026, 7, 1)), lt: new Date(Date.UTC(2026, 7, 2)) },
    });
  });
});
