import { describe, expect, it } from 'vitest';
import type { Order } from '@faltu/api-client';
import {
  DEFAULT_DELAY_MINUTES,
  deriveRequirements,
  elapsedSeconds,
  groupQueue,
  isDelayed,
  partnerBucketOf,
  partnerTransition,
  todaySnapshot,
} from './orders';

const NOW = Date.parse('2026-09-20T12:00:00Z');

function order(over: Partial<Order>): Order {
  return {
    id: 'o1',
    userId: 'u1',
    storeId: 's1',
    status: 'PAYMENT_CONFIRMED',
    totalPaisa: 10000,
    createdAt: '2026-09-20T11:55:00Z',
    ...over,
  };
}

describe('partnerBucketOf', () => {
  it('routes awaiting-acceptance orders to NEW', () => {
    expect(partnerBucketOf('PAYMENT_CONFIRMED')).toBe('NEW');
  });

  it('routes in-flight statuses to ACTIVE', () => {
    for (const s of ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'RETURN_REQUESTED']) {
      expect(partnerBucketOf(s), s).toBe('ACTIVE');
    }
  });

  it('routes closed statuses to COMPLETED', () => {
    for (const s of ['DELIVERED', 'SETTLED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'REJECTED']) {
      expect(partnerBucketOf(s), s).toBe('COMPLETED');
    }
  });

  it('treats an unknown status as ACTIVE rather than losing it', () => {
    expect(partnerBucketOf('SOMETHING_NEW')).toBe('ACTIVE');
  });
});

describe('elapsedSeconds', () => {
  it('computes from a server timestamp and clamps skew', () => {
    expect(elapsedSeconds('2026-09-20T11:59:30Z', NOW)).toBe(30);
    expect(elapsedSeconds('2026-09-20T12:05:00Z', NOW)).toBe(0);
  });

  it('is null for missing or invalid input', () => {
    expect(elapsedSeconds(null, NOW)).toBeNull();
    expect(elapsedSeconds('nonsense', NOW)).toBeNull();
  });
});

describe('isDelayed', () => {
  it('is false for NEW and COMPLETED orders regardless of age', () => {
    expect(isDelayed(order({ status: 'PAYMENT_CONFIRMED', createdAt: '2026-09-20T10:00:00Z' }), NOW)).toBe(false);
    expect(isDelayed(order({ status: 'DELIVERED', createdAt: '2026-09-20T10:00:00Z' }), NOW)).toBe(false);
  });

  it('flags an ACTIVE order past the threshold', () => {
    const old = order({ status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' });
    expect(isDelayed(old, NOW, DEFAULT_DELAY_MINUTES)).toBe(true);
  });

  it('leaves a fresh ACTIVE order alone', () => {
    const fresh = order({ status: 'PICKING', createdAt: '2026-09-20T11:58:00Z' });
    expect(isDelayed(fresh, NOW, DEFAULT_DELAY_MINUTES)).toBe(false);
  });
});

describe('partnerTransition', () => {
  it('gives the merchant exactly one action for acceptance', () => {
    expect(partnerTransition('PAYMENT_CONFIRMED')).toEqual({
      action: 'accept',
      to: 'STORE_ACCEPTED',
      destructive: false,
    });
  });

  it('offers completing a return, marked destructive', () => {
    expect(partnerTransition('RETURN_REQUESTED')).toEqual({
      action: 'completeReturn',
      to: 'RETURNED',
      destructive: true,
    });
  });

  it('offers nothing for statuses the merchant does not own', () => {
    for (const s of ['CREATED', 'PENDING_PAYMENT', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'DELIVERED', 'CANCELLED']) {
      expect(partnerTransition(s), s).toBeNull();
    }
  });
});

describe('groupQueue', () => {
  it('orders lanes NEW → ACTIVE → COMPLETED and drops empty lanes', () => {
    const lanes = groupQueue([
      order({ id: 'c', status: 'DELIVERED' }),
      order({ id: 'n', status: 'PAYMENT_CONFIRMED' }),
      order({ id: 'a', status: 'PICKING' }),
    ]);
    expect(lanes.map((l) => l.bucket)).toEqual(['NEW', 'ACTIVE', 'COMPLETED']);
  });

  it('puts the newest order first within a lane', () => {
    const lanes = groupQueue([
      order({ id: 'older', status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' }),
      order({ id: 'newer', status: 'PICKING', createdAt: '2026-09-20T11:30:00Z' }),
    ]);
    expect(lanes[0]?.orders.map((o) => o.id)).toEqual(['newer', 'older']);
  });

  it('is empty for no orders', () => {
    expect(groupQueue([])).toEqual([]);
  });
});

describe('deriveRequirements', () => {
  const none = { orders: [] as Order[], outOfStock: 0, lowStock: 0, now: NOW };

  it('is empty when nothing needs attention', () => {
    expect(deriveRequirements(none)).toEqual([]);
  });

  it('raises acceptance as the top-priority requirement', () => {
    const out = deriveRequirements({ ...none, orders: [order({})] });
    expect(out[0]?.id).toBe('accept');
    expect(out[0]?.severity).toBe('HIGH');
    expect(out[0]?.orderId).toBe('o1');
  });

  it('raises returns to complete', () => {
    const out = deriveRequirements({ ...none, orders: [order({ status: 'RETURN_REQUESTED' })] });
    expect(out.some((r) => r.id === 'returns' && r.severity === 'HIGH')).toBe(true);
  });

  it('raises delayed orders at MEDIUM', () => {
    const out = deriveRequirements({
      ...none,
      orders: [order({ status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' })],
    });
    expect(out.some((r) => r.id === 'delayed' && r.severity === 'MEDIUM')).toBe(true);
  });

  it('raises stock requirements from real counts', () => {
    const out = deriveRequirements({ ...none, outOfStock: 3, lowStock: 2 });
    expect(out.some((r) => r.id === 'oos' && r.severity === 'MEDIUM')).toBe(true);
    expect(out.some((r) => r.id === 'low' && r.severity === 'LOW')).toBe(true);
  });

  it('sorts most severe first', () => {
    const out = deriveRequirements({
      orders: [
        order({ id: 'r', status: 'RETURN_REQUESTED' }),
        order({ id: 'd', status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' }),
      ],
      outOfStock: 0,
      lowStock: 4,
      now: NOW,
    });
    expect(out.map((r) => r.severity)).toEqual(['HIGH', 'MEDIUM', 'LOW']);
  });

  it('never invents an alert when the numbers are zero', () => {
    expect(deriveRequirements({ ...none, outOfStock: 0, lowStock: 0 })).toEqual([]);
  });
});

describe('todaySnapshot', () => {
  it('sums sales and averages over the loaded orders', () => {
    const snap = todaySnapshot(
      [
        order({ id: 'a', totalPaisa: 10000, status: 'DELIVERED' }),
        order({ id: 'b', totalPaisa: 20000, status: 'PICKING' }),
      ],
      NOW,
    );
    expect(snap.orders).toBe(2);
    expect(snap.salesPaisa).toBe(30000);
    expect(snap.avgOrderPaisa).toBe(15000);
    expect(snap.active).toBe(1);
    expect(snap.completed).toBe(1);
  });

  it('counts awaiting acceptance and delayed separately', () => {
    const snap = todaySnapshot(
      [
        order({ id: 'n', status: 'PAYMENT_CONFIRMED' }),
        order({ id: 'd', status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' }),
      ],
      NOW,
    );
    expect(snap.awaitingAcceptance).toBe(1);
    expect(snap.delayed).toBe(1);
  });

  it('never divides by zero', () => {
    expect(todaySnapshot([], NOW).avgOrderPaisa).toBe(0);
  });
});
