import { describe, expect, it } from 'vitest';
import { deriveFacilityHealth, type FacilityHealthInput } from './facility-health';

const NOW = Date.parse('2026-09-18T12:00:00Z');

function input(partial: Partial<FacilityHealthInput> = {}): FacilityHealthInput {
  return {
    orders: [],
    products: [],
    inventory: [],
    dispatchQueue: [],
    riderLoads: [],
    ...partial,
  };
}

describe('deriveFacilityHealth', () => {
  it('all clear when no active work and no issues', () => {
    const h = deriveFacilityHealth(input(), NOW);
    expect(h.allClear).toBe(true);
    expect(h.activeCount).toBe(0);
    expect(h.attention).toEqual([]);
  });

  it('buckets orders by operational status', () => {
    const h = deriveFacilityHealth(
      input({
        orders: [
          { status: 'PAYMENT_CONFIRMED' },
          { status: 'STORE_ACCEPTED' },
          { status: 'PICKING' },
          { status: 'PACKED' },
          { status: 'ASSIGNED' },
          { status: 'IN_TRANSIT' },
          { status: 'DELIVERED' },
        ],
      }),
      NOW,
    );
    expect(h.counts).toMatchObject({
      awaitingAccept: 1,
      preparing: 1,
      picking: 1,
      ready: 1,
      inTransit: 2,
    });
    expect(h.activeCount).toBe(6); // DELIVERED excluded
  });

  it('splits low vs out-of-stock at the boundary', () => {
    const products = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const h = deriveFacilityHealth(
      input({
        products,
        inventory: [
          { productId: 'a', available: 0 }, // out
          { productId: 'b', available: 1 }, // low
          { productId: 'c', available: 5 }, // low (ceiling)
          { productId: 'd', available: 6 }, // ok
        ],
      }),
      NOW,
    );
    expect(h.counts.outOfStock).toBe(1);
    expect(h.counts.lowStock).toBe(2);
  });

  it('counts only PACKED queue rows without a rider as handoff backlog', () => {
    const h = deriveFacilityHealth(
      input({
        dispatchQueue: [
          { status: 'PACKED', assignment: null },
          { status: 'PACKED', assignment: { riderId: 'r1' } },
          { status: 'ASSIGNED', assignment: { riderId: 'r2' } },
        ],
      }),
      NOW,
    );
    expect(h.attention.some((a) => a.text.includes('awaiting a rider'))).toBe(true);
    expect(h.attention.find((a) => a.text.includes('awaiting a rider'))?.severity).toBe('HIGH');
  });

  it('orders attention by severity: out-of-stock before low stock', () => {
    const h = deriveFacilityHealth(
      input({
        products: [{ id: 'a' }, { id: 'b' }],
        inventory: [
          { productId: 'a', available: 0 },
          { productId: 'b', available: 2 },
        ],
      }),
      NOW,
    );
    expect(h.attention.map((a) => a.severity)).toEqual(['CRITICAL', 'MEDIUM']);
  });

  it('reports the oldest active order age', () => {
    const h = deriveFacilityHealth(
      input({
        orders: [
          { status: 'PICKING', createdAt: '2026-09-18T11:30:00Z' }, // 30m
          { status: 'PACKED', createdAt: '2026-09-18T11:55:00Z' }, // 5m
        ],
      }),
      NOW,
    );
    expect(h.oldestActiveMinutes).toBe(30);
    expect(h.attention.some((a) => a.text.includes('30m old'))).toBe(true);
  });

  it('ignores delivered orders when computing oldest age', () => {
    const h = deriveFacilityHealth(
      input({
        orders: [
          { status: 'DELIVERED', createdAt: '2026-09-18T09:00:00Z' },
          { status: 'PACKED', createdAt: '2026-09-18T11:58:00Z' },
        ],
      }),
      NOW,
    );
    expect(h.oldestActiveMinutes).toBe(2);
  });

  it('counts riders with active load', () => {
    const h = deriveFacilityHealth(
      input({ riderLoads: [{ active: 1 }, { active: 0 }, { active: 2 }] }),
      NOW,
    );
    expect(h.counts.ridersActive).toBe(2);
  });
});
