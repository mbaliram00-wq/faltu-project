import { describe, it, expect } from 'vitest';
import {
  dist,
  itemPos,
  sequencePicks,
  sequenceByZone,
  batchOrders,
  batchingSavings,
  type Layout,
  type PickItem,
} from './index.js';

const layout: Layout = {
  zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
};

function item(id: string, x: number, y: number, zone: PickItem['zone']): PickItem {
  return { productId: id, x, y, zone, quantity: 1 };
}

describe('geometry', () => {
  it('manhattan distance', () => {
    expect(dist({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(7);
  });

  it('item position includes zone origin', () => {
    expect(itemPos(layout, item('f', 2, 3, 'frozen'))).toEqual({ x: 42, y: 3 });
  });
});

describe('sequencePicks', () => {
  it('nearest-neighbor beats naive order on distance', () => {
    const items = [item('a', 10, 0, 'ambient'), item('b', 0, 0, 'ambient'), item('c', 9, 0, 'ambient')];
    const seq = sequencePicks(layout, items);
    // start (0,0) → b (0) → c (9) → a (10) → return (10+10=20)... greedy: b,c,a or b,a,c both 0+9+1+10 = wait
    expect(seq.items[0]!.productId).toBe('b');
    // travel: b(0) → c(9) → a(1) → return(10) = 20
    expect(seq.totalDistance).toBe(20);
  });

  it('counts zone transitions', () => {
    const seq = sequencePicks(layout, [
      item('a', 0, 0, 'ambient'),
      item('f', 0, 0, 'frozen'),
      item('c', 1, 1, 'chilled'),
    ]);
    expect(seq.zoneTransitions).toBe(2);
    expect(seq.runs).toHaveLength(3);
  });
});

describe('sequenceByZone', () => {
  it('groups frozen → chilled → ambient, minimizing transitions', () => {
    const seq = sequenceByZone(layout, [
      item('a', 0, 0, 'ambient'),
      item('f1', 0, 0, 'frozen'),
      item('c', 0, 0, 'chilled'),
      item('f2', 1, 0, 'frozen'),
    ]);
    expect(seq.runs.map((r) => r.zone)).toEqual(['frozen', 'chilled', 'ambient']);
    expect(seq.zoneTransitions).toBe(2);
  });
});

describe('batchOrders', () => {
  it('batches zone-sharing orders with savings', () => {
    const orders = [
      { orderId: 'o1', items: [item('a', 0, 0, 'frozen')] },
      { orderId: 'o2', items: [item('b', 1, 0, 'frozen')] },
      { orderId: 'o3', items: [item('c', 0, 0, 'ambient')] },
    ];
    const batched = batchOrders({ layout, orders, maxBatchSize: 4 });
    expect(batched.batches).toHaveLength(2);
    // frozen pair batched together, ambient solo
    const frozenBatch = batched.batches.find((b) => b.pickIds.includes('a'));
    expect(frozenBatch?.pickIds).toContain('b');

    const solo = batchOrders({ layout, orders: orders.map((o) => ({ ...o, items: [...o.items] })), maxBatchSize: 1 });
    expect(batchingSavings(batched, solo)).toBeGreaterThan(0);
  });
});
