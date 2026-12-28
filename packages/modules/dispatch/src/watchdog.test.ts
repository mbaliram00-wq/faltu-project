import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const order = { findUnique: vi.fn(), findMany: vi.fn() };
  const dispatchAssignment = { upsert: vi.fn(), create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn(async () => []) as never };
  const dispatchOffer = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    createManyAndReturn: vi.fn(),
    upsert: vi.fn(),
  };
  const tx = { order, dispatchAssignment, dispatchOffer, $queryRaw: vi.fn() };
  return { prisma: { ...tx, $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)) } };
});

import { prisma } from '@faltu/db';
import { conflict } from '@faltu/utils/error';
import { reofferStuckOrders, reconcileStalledAssignments, OFFER_TTL_MS } from './service.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_ID_2 = '33333333-3333-4333-8333-333333333333';
const RIDER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function memKv(): { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> } {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}

const minAgo = (ms: number) => new Date(Date.now() - ms);

/** One PACKED order with no assignment and no open offer. */
function stuckOrder(offerAgeMs: number | null) {
  return {
    id: ORDER_ID,
    updatedAt: minAgo(offerAgeMs ?? 10 * 60_000),
    offers: offerAgeMs === null ? [] : [{ createdAt: minAgo(offerAgeMs) }],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.dispatchOffer.updateMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.dispatchOffer.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.dispatchAssignment.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.dispatchOffer.createManyAndReturn).mockResolvedValue([
    {
      id: 'offer-1',
      orderId: ORDER_ID,
      riderId: RIDER_A,
      status: 'OFFERED',
      score: 0.9,
      factors: null,
      expiresAt: new Date(Date.now() + OFFER_TTL_MS),
      createdAt: new Date(),
    },
  ] as never);
  vi.mocked(prisma.order.findUnique).mockResolvedValue({
    id: ORDER_ID,
    status: 'PACKED',
    storeId: 'store-1',
    deliveryLat: 28.5,
    deliveryLng: 77.1,
    store: { lat: 28.4, lng: 77.0 },
  } as never);
});

describe('reofferStuckOrders (Stage 1 R6, F4)', () => {
  it('re-offers a PACKED order whose offer pool lapsed long ago', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([stuckOrder(10 * 60_000)] as never);
    const reoffered = await reofferStuckOrders({ riderPool: [RIDER_A] });
    expect(reoffered).toBe(1);
    expect(prisma.order.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ORDER_ID } }),
    );
  });

  it('leaves a fresh order alone (offer still inside its TTL window)', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([stuckOrder(1_000)] as never);
    const reoffered = await reofferStuckOrders({ riderPool: [RIDER_A] });
    expect(reoffered).toBe(0);
    expect(prisma.order.findUnique).not.toHaveBeenCalled();
  });

  it('never-offered PACKED orders are re-offered once they age past the threshold', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([stuckOrder(null)] as never);
    const reoffered = await reofferStuckOrders({ riderPool: [RIDER_A] });
    expect(reoffered).toBe(1);
  });

  it('dedupes against a recent NO_AVAILABLE_RIDER escalation (no ops spam)', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([stuckOrder(10 * 60_000)] as never);
    const kv = memKv();
    await kv.set(
      'dispatch:escalations',
      JSON.stringify([
        {
          id: 'e1',
          orderId: ORDER_ID,
          reason: 'NO_AVAILABLE_RIDER',
          bestScore: 0,
          at: new Date().toISOString(),
        },
      ]),
    );
    const reoffered = await reofferStuckOrders({ riderPool: [RIDER_A], escalationKv: kv });
    expect(reoffered).toBe(0);
    expect(prisma.order.findUnique).not.toHaveBeenCalled();
  });

  it('an old escalation does not block the re-offer', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([stuckOrder(10 * 60_000)] as never);
    const kv = memKv();
    await kv.set(
      'dispatch:escalations',
      JSON.stringify([
        {
          id: 'e1',
          orderId: ORDER_ID,
          reason: 'NO_AVAILABLE_RIDER',
          bestScore: 0,
          at: minAgo(30 * 60_000).toISOString(),
        },
      ]),
    );
    const reoffered = await reofferStuckOrders({ riderPool: [RIDER_A], escalationKv: kv });
    expect(reoffered).toBe(1);
  });

  it('threshold is 3x the offer TTL by default', () => {
    expect(OFFER_TTL_MS).toBe(30_000);
  });
});

describe('reconcileStalledAssignments (Phase 3 wedge recovery)', () => {
  it('advances a wedged PACKED order to ASSIGNED and writes no assignments/offers', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }] as never);
    const transitionOrder = vi.fn().mockResolvedValue({ id: ORDER_ID, status: 'ASSIGNED' });
    const r = await reconcileStalledAssignments({ transitionOrder } as never);
    expect(r).toEqual({ stalled: 1, reconciled: 1 });
    expect(transitionOrder).toHaveBeenCalledWith(ORDER_ID, 'ASSIGNED', 'system:dispatch-reconcile');
    expect(vi.mocked(prisma.dispatchAssignment.upsert)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.dispatchOffer.createManyAndReturn)).not.toHaveBeenCalled();
  });

  it('credits a concurrent winner and does not re-fire the CAS', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }] as never);
    const transitionOrder = vi.fn().mockResolvedValue(null); // lost the CAS race
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ status: 'ASSIGNED' } as never);
    const r = await reconcileStalledAssignments({ transitionOrder } as never);
    expect(r).toEqual({ stalled: 1, reconciled: 1 });
    expect(transitionOrder).toHaveBeenCalledTimes(1);
  });

  it('leaves an order wedged (still PACKED) for the next pass and reports residual', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }, { id: ORDER_ID_2 }] as never);
    const transitionOrder = vi.fn().mockResolvedValue(null);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ status: 'PACKED' } as never);
    const r = await reconcileStalledAssignments({ transitionOrder } as never);
    expect(r).toEqual({ stalled: 2, reconciled: 0 });
  });

  it('is a no-op without transition deps and never touches assignment writes', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }] as never);
    const r = await reconcileStalledAssignments();
    expect(r).toEqual({ stalled: 1, reconciled: 0 });
    expect(vi.mocked(prisma.dispatchAssignment.upsert)).not.toHaveBeenCalled();
  });

  it('does not escalate an expected stale CAS race', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }] as never);
    const transitionOrder = vi.fn().mockRejectedValue(conflict('stale', { code: 'STALE_ORDER_VERSION' }));
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ status: 'PACKED' } as never);
    const escalateToOps = vi.fn();
    const r = await reconcileStalledAssignments({ transitionOrder, escalateToOps } as never);
    expect(r).toEqual({ stalled: 1, reconciled: 0 });
    expect(escalateToOps).not.toHaveBeenCalled();
  });

  it('reports unexpected transition failures through Ops escalation', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }] as never);
    const transitionOrder = vi.fn().mockRejectedValue(new Error('DB_DOWN'));
    vi.mocked(prisma.order.findUnique).mockResolvedValue({ status: 'PACKED' } as never);
    const escalateToOps = vi.fn();
    const r = await reconcileStalledAssignments({ transitionOrder, escalateToOps } as never);
    expect(r).toEqual({ stalled: 1, reconciled: 0 });
    expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'RECONCILE_FAILED', 0);
  });

  it('reports unexpected status re-check failures without aborting the pass', async () => {
    vi.mocked(prisma.order.findMany).mockResolvedValue([{ id: ORDER_ID }, { id: ORDER_ID_2 }] as never);
    const transitionOrder = vi.fn().mockResolvedValue(null);
    vi.mocked(prisma.order.findUnique).mockRejectedValue(new Error('DB_DOWN'));
    const escalateToOps = vi.fn();
    const r = await reconcileStalledAssignments({ transitionOrder, escalateToOps } as never);
    expect(r).toEqual({ stalled: 2, reconciled: 0 });
    expect(escalateToOps).toHaveBeenCalledTimes(2);
  });
});
