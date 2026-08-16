import { describe, it, expect } from 'vitest';
import {
  dist,
  itemPos,
  sequencePicks,
  sequenceByZone,
  batchOrders,
  batchingSavings,
  reroutePickPath,
  flagColdChain,
  type Layout,
  type PickItem,
  type Zone,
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

describe('S2.7 — dynamic pick path reroute', () => {
  const layout: Layout = {
    zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
  };
  const items: PickItem[] = [
    { productId: 'a', x: 1, y: 1, zone: 'ambient', quantity: 1 },
    { productId: 'b', x: 2, y: 1, zone: 'chilled', quantity: 1 },
    { productId: 'c', x: 3, y: 1, zone: 'frozen', quantity: 1 },
  ];

  it('re-sequences after a skip and drops the item', () => {
    const seq = sequenceByZone(layout, items);
    const rerouted = reroutePickPath(layout, seq, ['b']);
    expect(rerouted.items.map((i) => i.productId)).not.toContain('b');
    expect(rerouted.items.length).toBe(2);
  });

  it('recomputes distance after removal', () => {
    const seq = sequenceByZone(layout, items);
    const rerouted = reroutePickPath(layout, seq, ['c']);
    expect(rerouted.totalDistance).toBeLessThan(seq.totalDistance);
  });

  it('skipping an unknown item changes nothing', () => {
    const seq = sequenceByZone(layout, items);
    const rerouted = reroutePickPath(layout, seq, ['zzz']);
    expect(rerouted.items.map((i) => i.productId)).toEqual(seq.items.map((i) => i.productId));
  });
});

describe('S2.8 — cold-chain flag for highlights', () => {
  const layout: Layout = {
    zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
  };
  const items: PickItem[] = [
    { productId: 'amb-1', x: 1, y: 1, zone: 'ambient', quantity: 1 },
    { productId: 'amb-2', x: 2, y: 1, zone: 'ambient', quantity: 1 },
    { productId: 'chill-1', x: 1, y: 1, zone: 'chilled', quantity: 1 },
  ];

  it('flags frozen/chilled items as cold-chain', () => {
    const flagged = flagColdChain(sequenceByZone(layout, items));
    expect(flagged.items.find((i) => i.productId === 'chill-1')?.coldChain).toBe(true);
    expect(flagged.items.find((i) => i.productId === 'amb-1')?.coldChain).toBe(false);
  });

  it('keeps zone runs contiguous so the chain is walked once', () => {
    const flagged = flagColdChain(sequenceByZone(layout, items));
    const runs = new Set(flagged.items.map((i) => i.zone));
    expect(flagged.zoneTransitions).toBe(runs.size - 1);
  });
});

describe('B.2 — within-zone position adjacency', () => {
  const layout: Layout = {
    zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
  };

  it('walks the zone in shelf-adjacent order, not input order', () => {
    const seq = sequenceByZone(layout, [
      { productId: 'far', x: 5, y: 0, zone: 'ambient', quantity: 1 },
      { productId: 'near', x: 1, y: 0, zone: 'ambient', quantity: 1 },
      { productId: 'mid', x: 3, y: 0, zone: 'ambient', quantity: 1 },
    ]);
    expect(seq.items.map((i) => i.productId)).toEqual(['near', 'mid', 'far']);
  });

  it('never increases total distance vs input order', () => {
    const input: PickItem[] = [
      { productId: 'a', x: 0, y: 2, zone: 'ambient', quantity: 1 },
      { productId: 'b', x: 4, y: 0, zone: 'ambient', quantity: 1 },
      { productId: 'c', x: 1, y: 1, zone: 'ambient', quantity: 1 },
    ];
    const seq = sequenceByZone(layout, input);
    let baseline = 0;
    let cur = { x: 0, y: 0 };
    for (const i of input) {
      baseline += dist(cur, itemPos(layout, i));
      cur = itemPos(layout, i);
    }
    baseline += dist(cur, { x: 0, y: 0 });
    expect(seq.totalDistance).toBeLessThanOrEqual(baseline);
  });

  it('keeps zone runs contiguous (no cross-zone interleaving)', () => {
    const seq = sequenceByZone(layout, [
      { productId: 'f1', x: 1, y: 1, zone: 'frozen', quantity: 1 },
      { productId: 'a1', x: 0, y: 0, zone: 'ambient', quantity: 1 },
      { productId: 'f2', x: 2, y: 1, zone: 'frozen', quantity: 1 },
    ]);
    expect(seq.runs.map((r) => r.zone)).toEqual(['frozen', 'ambient']);
  });
});

describe('B.2 — non-canonical zones', () => {
  const layout2: Layout = {
    zoneOrigin: { ambient: { x: 0, y: 0 }, chilled: { x: 20, y: 0 }, frozen: { x: 40, y: 0 } },
  };

  it('walks unknown zones last instead of dropping SKUs', () => {
    const seq = sequenceByZone(layout2, [
      { productId: 'k1', x: 5, y: 5, zone: 'bulk' as unknown as Zone, quantity: 1 },
      { productId: 'a1', x: 0, y: 0, zone: 'ambient', quantity: 1 },
    ]);
    expect(seq.items.map((i) => i.productId)).toEqual(['a1', 'k1']);
    expect(seq.totalDistance).toBeGreaterThan(0);
  });
});
