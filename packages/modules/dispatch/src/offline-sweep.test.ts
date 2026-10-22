import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@faltu/db', () => {
  const order = { findUnique: vi.fn(), findMany: vi.fn() };
  const dispatchAssignment = { upsert: vi.fn(), create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() };
  const dispatchOffer = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    createManyAndReturn: vi.fn(),
    upsert: vi.fn(),
  };
  return { prisma: { order, dispatchAssignment, dispatchOffer } };
});

import { prisma } from '@faltu/db';
import { sweepOfflineDeliveries, OFFLINE_RIDER_GRACE_MS } from './service.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const RIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function memKv(): { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> } {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}

/** A location KV that holds one rider fix. */
function locKv(updatedAt: string): { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> } {
  const m = new Map<string, string>([[`faltu:rider:loc:${RIDER}`, JSON.stringify({ riderId: RIDER, lat: 28.4, lng: 77.0, updatedAt })]]);
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      m.set(k, v);
    },
  };
}

const inTransit = {
  id: ORDER_ID,
  dispatch: { riderId: RIDER },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.order.findMany).mockResolvedValue([inTransit] as never);
  vi.mocked(prisma.dispatchAssignment.findUnique).mockResolvedValue({ riderId: RIDER } as never);
});

describe('sweepOfflineDeliveries (Stage 1 W5, F5)', () => {
  it('escalates an in-transit order whose rider stopped reporting', async () => {
    const stale = new Date(Date.now() - OFFLINE_RIDER_GRACE_MS - 60_000).toISOString();
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const onDispatchSignal = vi.fn().mockResolvedValue(undefined);
    const escalated = await sweepOfflineDeliveries({
      locationKv: locKv(stale),
      escalateToOps,
      onDispatchSignal,
    });
    expect(escalated).toBe(1);
    expect(escalateToOps).toHaveBeenCalledWith(ORDER_ID, 'RIDER_OFFLINE_MID_DELIVERY', 0);
    expect(onDispatchSignal).toHaveBeenCalledWith({
      kind: 'RIDER_OFFLINE',
      orderId: ORDER_ID,
      riderId: RIDER,
    });
  });

  it('leaves a rider with a fresh fix alone', async () => {
    const fresh = new Date().toISOString();
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const escalated = await sweepOfflineDeliveries({
      locationKv: locKv(fresh),
      escalateToOps,
    });
    expect(escalated).toBe(0);
    expect(escalateToOps).not.toHaveBeenCalled();
  });

  it('escalates when the location key expired entirely (no fix at all)', async () => {
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const escalated = await sweepOfflineDeliveries({
      locationKv: memKv(),
      escalateToOps,
    });
    expect(escalated).toBe(1);
  });

  it('does not re-escalate the same order inside the dedupe window', async () => {
    const stale = new Date(Date.now() - OFFLINE_RIDER_GRACE_MS - 60_000).toISOString();
    const kv = memKv();
    await kv.set(
      'dispatch:escalations',
      JSON.stringify([
        {
          id: 'e1',
          orderId: ORDER_ID,
          reason: 'RIDER_OFFLINE_MID_DELIVERY',
          bestScore: 0,
          at: new Date().toISOString(),
        },
      ]),
    );
    const escalateToOps = vi.fn().mockResolvedValue(undefined);
    const escalated = await sweepOfflineDeliveries({
      locationKv: locKv(stale),
      escalationKv: kv,
      escalateToOps,
    });
    expect(escalated).toBe(0);
    expect(escalateToOps).not.toHaveBeenCalled();
  });

  it('never leaves the order state alone — the sweep only reports (no transition)', async () => {
    const stale = new Date(Date.now() - OFFLINE_RIDER_GRACE_MS - 60_000).toISOString();
    await sweepOfflineDeliveries({ locationKv: locKv(stale) });
    // The order row is only READ — a reconnecting rider must find its order
    // exactly as it left it.
    expect(prisma.order.update).toBeUndefined();
    expect(prisma.dispatchAssignment.upsert).not.toHaveBeenCalled();
  });
});
