import { describe, expect, it } from 'vitest';
import type { Order } from '@faltu/api-client';
import {
  deriveBlockers,
  groupByCategory,
  groupQueue,
  keysFor,
  lineKey,
  lineStateOf,
  floorJob,
  floorTransition,
  pickerTransition,
  progressSummary,
  resolveLine,
  stageLabel,
  stageOf,
  summarisePick,
  workSnapshot,
  type PickableItem,
} from './picking';

const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222';
const C = 'cccccccc-3333-4333-8333-333333333333';

function item(over: Partial<PickableItem> = {}): PickableItem {
  return { productId: A, quantity: 2, unitPricePaisa: 4500, ...over };
}

function order(over: Partial<Order> = {}): Order {
  return {
    id: 'o1',
    userId: 'u1',
    storeId: 's1',
    status: 'STORE_ACCEPTED',
    totalPaisa: 9000,
    items: [item()],
    createdAt: '2026-09-20T10:00:00Z',
    ...over,
  };
}

const stock = (map: Record<string, number>) => (productId: string) => map[productId] ?? 0;

describe('stageOf / stageLabel', () => {
  it('maps the picker-owned statuses', () => {
    expect(stageOf('STORE_ACCEPTED')).toBe('TO_START');
    expect(stageOf('PICKING')).toBe('PICKING');
    expect(stageOf('PACKED')).toBe('PACKED');
  });

  it('routes everything else to OTHER rather than losing it', () => {
    for (const s of ['PAYMENT_CONFIRMED', 'ASSIGNED', 'DELIVERED', 'CANCELLED', 'nonsense']) {
      expect(stageOf(s), s).toBe('OTHER');
    }
  });

  it('labels every stage', () => {
    expect(stageLabel('TO_START')).toBe('To start');
    expect(stageLabel('PICKING')).toBe('Picking');
    expect(stageLabel('PACKED')).toBe('Packed');
    expect(stageLabel('OTHER')).toBe('Other');
  });
});

describe('pickerTransition', () => {
  it('offers start and pack, and nothing else', () => {
    expect(pickerTransition('STORE_ACCEPTED')).toEqual({ action: 'start', to: 'PICKING' });
    expect(pickerTransition('PICKING')).toEqual({ action: 'pack', to: 'PACKED' });
  });

  it('packer only seals a picking order', () => {
    expect(floorJob('packer')).toBe('packer');
    expect(floorJob('picker')).toBe('picker');
    expect(floorTransition('STORE_ACCEPTED', 'packer')).toBeNull();
    expect(floorTransition('PICKING', 'packer')).toEqual({ action: 'pack', to: 'PACKED' });
    expect(floorTransition('STORE_ACCEPTED', 'picker')?.action).toBe('start');
  });

  it('offers no action for statuses the picker does not own', () => {
    for (const s of ['PAYMENT_CONFIRMED', 'PACKED', 'ASSIGNED', 'DELIVERED', 'CANCELLED']) {
      expect(pickerTransition(s), s).toBeNull();
    }
  });
});

describe('resolveLine', () => {
  it('is OK when stock covers the quantity', () => {
    const l = resolveLine(item({ quantity: 2 }), stock({ [A]: 10 }));
    expect(l.issue).toBe('OK');
    expect(l.fulfilable).toBe(2);
  });

  it('is SHORT when stock covers only part of the quantity', () => {
    const l = resolveLine(item({ quantity: 5 }), stock({ [A]: 3 }));
    expect(l.issue).toBe('SHORT');
    expect(l.fulfilable).toBe(3);
  });

  it('is OUT_OF_STOCK when nothing is available', () => {
    const l = resolveLine(item({ quantity: 2 }), stock({ [A]: 0 }));
    expect(l.issue).toBe('OUT_OF_STOCK');
    expect(l.fulfilable).toBe(0);
  });

  it('treats an unknown product as out of stock rather than assuming it exists', () => {
    expect(resolveLine(item({ productId: 'missing' }), stock({})).issue).toBe('OUT_OF_STOCK');
  });

  it('treats a substituted line as resolved regardless of stock', () => {
    const l = resolveLine(item({ substituteOfProductId: A }), stock({}));
    expect(l.issue).toBe('SUBSTITUTED');
    expect(l.substituted).toBe(true);
    expect(l.fulfilable).toBe(2);
  });

  it('never reports negative availability or quantity', () => {
    const l = resolveLine(item({ quantity: -3 }), stock({ [A]: -9 }));
    expect(l.quantity).toBe(0);
    expect(l.available).toBe(0);
  });
});

describe('summarisePick', () => {
  it('reports a fully fulfilable order as packable', () => {
    const s = summarisePick(order(), stock({ [A]: 10 }));
    expect(s.canPack).toBe(true);
    expect(s.blockReason).toBeNull();
    expect(s.totalUnits).toBe(2);
    expect(s.fulfilableUnits).toBe(2);
  });

  it('blocks packing when a line is short and names the shortfall', () => {
    const s = summarisePick(order({ items: [item({ quantity: 5 })] }), stock({ [A]: 3 }));
    expect(s.canPack).toBe(false);
    expect(s.blocked).toHaveLength(1);
    expect(s.shortfallUnits).toBe(2);
    expect(s.blockReason).toMatch(/2 units short/);
  });

  it('blocks packing when a line is entirely out of stock', () => {
    const s = summarisePick(order({ items: [item()] }), stock({}));
    expect(s.canPack).toBe(false);
    expect(s.blocked[0]?.issue).toBe('OUT_OF_STOCK');
  });

  it('unblocks when the short line has been substituted', () => {
    const s = summarisePick(order({ items: [item({ substituteOfProductId: A })] }), stock({}));
    expect(s.canPack).toBe(true);
    expect(s.substitutedLines).toBe(1);
  });

  it('counts only the unresolvable lines as blocked', () => {
    const s = summarisePick(
      order({ items: [item({ productId: A, quantity: 1 }), item({ productId: B, quantity: 4 }), item({ productId: C, quantity: 2 })] }),
      stock({ [A]: 5, [B]: 1, [C]: 0 }),
    );
    expect(s.totalLines).toBe(3);
    expect(s.blocked).toHaveLength(2);
    expect(s.totalUnits).toBe(7);
    expect(s.fulfilableUnits).toBe(2);
    expect(s.shortfallUnits).toBe(5);
  });

  it('handles an order with no items without claiming it is blocked', () => {
    const s = summarisePick(order({ items: [] }), stock({}));
    expect(s.canPack).toBe(true);
    expect(s.totalUnits).toBe(0);
  });

  it('never reports a negative shortfall', () => {
    const s = summarisePick(order({ items: [item({ quantity: 1 })] }), stock({ [A]: 99 }));
    expect(s.shortfallUnits).toBe(0);
  });
});

describe('groupQueue', () => {
  it('orders lanes PICKING → TO_START → PACKED and drops empty lanes', () => {
    const rows = [
      order({ id: 'p', status: 'PACKED' }),
      order({ id: 's', status: 'STORE_ACCEPTED' }),
      order({ id: 'k', status: 'PICKING' }),
    ];
    expect(groupQueue(rows).map((l) => l.stage)).toEqual(['PICKING', 'TO_START', 'PACKED']);
    expect(groupQueue(rows, 'packer').map((l) => l.stage)).toEqual(['PICKING', 'PACKED']);
  });

  it('puts the oldest order first within a lane', () => {
    const lanes = groupQueue([
      order({ id: 'newer', status: 'PICKING', createdAt: '2026-09-20T11:00:00Z' }),
      order({ id: 'older', status: 'PICKING', createdAt: '2026-09-20T09:00:00Z' }),
    ]);
    expect(lanes[0]?.orders.map((o) => o.id)).toEqual(['older', 'newer']);
  });

  it('excludes orders the picker does not own', () => {
    expect(groupQueue([order({ status: 'DELIVERED' }), order({ status: 'ASSIGNED' })])).toEqual([]);
  });
});

describe('workSnapshot', () => {
  it('counts each stage and the actionable total', () => {
    const snap = workSnapshot([
      order({ status: 'STORE_ACCEPTED' }),
      order({ status: 'PICKING' }),
      order({ status: 'PICKING' }),
      order({ status: 'PACKED' }),
      order({ status: 'DELIVERED' }),
    ]);
    expect(snap).toEqual({ toStart: 1, picking: 2, packed: 1, actionable: 4 });
  });

  it('is all zeros for no orders', () => {
    expect(workSnapshot([])).toEqual({ toStart: 0, picking: 0, packed: 0, actionable: 0 });
  });
});

describe('deriveBlockers', () => {
  it('lists orders with unfulfillable lines, worst shortfall first', () => {
    const out = deriveBlockers(
      [
        order({ id: 'small', status: 'PICKING', items: [item({ quantity: 3 })] }),
        order({ id: 'big', status: 'PICKING', items: [item({ quantity: 9 })] }),
      ],
      stock({ [A]: 1 }),
    );
    expect(out.map((b) => b.orderId)).toEqual(['big', 'small']);
    expect(out[0]?.shortfallUnits).toBe(8);
  });

  it('marks substitution as available only while PICKING', () => {
    const out = deriveBlockers(
      [order({ id: 'a', status: 'PICKING' }), order({ id: 'b', status: 'STORE_ACCEPTED' })],
      stock({}),
    );
    expect(out.find((b) => b.orderId === 'a')?.substitutable).toBe(true);
    expect(out.find((b) => b.orderId === 'b')?.substitutable).toBe(false);
  });

  it('ignores orders that are not the picker\'s to act on', () => {
    expect(deriveBlockers([order({ status: 'DELIVERED' })], stock({}))).toEqual([]);
  });

  it('ignores orders whose lines are all fulfillable', () => {
    expect(deriveBlockers([order({ status: 'PICKING' })], stock({ [A]: 50 }))).toEqual([]);
  });
});

describe('lineKey / keysFor', () => {
  it('keys a line by product and position so duplicates stay distinct', () => {
    expect(lineKey(A, 0)).toBe(`${A}#0`);
    expect(keysFor([item({ productId: A }), item({ productId: A }), item({ productId: B })])).toEqual([
      `${A}#0`,
      `${A}#1`,
      `${B}#2`,
    ]);
  });
});

describe('lineStateOf', () => {
  it('classifies from what the picker recorded', () => {
    expect(lineStateOf(3, undefined)).toBe('PENDING');
    expect(lineStateOf(3, { pickedQty: 3 })).toBe('DONE');
    expect(lineStateOf(3, { pickedQty: 2 })).toBe('SHORT');
    expect(lineStateOf(3, { pickedQty: 4 })).toBe('EXCESS');
    expect(lineStateOf(0, { pickedQty: 0 })).toBe('DONE');
  });
});

describe('progressSummary', () => {
  const source = order({
    items: [item({ productId: A, quantity: 2 }), item({ productId: B, quantity: 3 }), item({ productId: C, quantity: 1 })],
  });
  const lines = summarisePick(source, stock({ [A]: 9, [B]: 9, [C]: 9 })).lines;
  const keys = keysFor(lines);

  it('reports nothing handled before the picker starts', () => {
    expect(progressSummary(lines, keys, {})).toMatchObject({
      totalLines: 3,
      handledLines: 0,
      remainingLines: 3,
      percent: 0,
      unitsRemaining: 6,
    });
  });

  it('counts a short pick as handled and drops its units from the remainder', () => {
    const s = progressSummary(lines, keys, {
      [keys[0]!]: { pickedQty: 2 },
      [keys[1]!]: { pickedQty: 1 },
    });
    expect(s).toMatchObject({
      handledLines: 2,
      remainingLines: 1,
      percent: 67,
      doneLines: 1,
      shortLines: 1,
      unitsRemaining: 1,
    });
  });

  it('reports 100 percent only when every line is handled', () => {
    const full = Object.fromEntries(keys.map((k): [string, { pickedQty: number }] => [k, { pickedQty: 1 }]));
    expect(progressSummary(lines, keys, full).percent).toBe(100);
  });

  it('handles an order with no lines without dividing by zero', () => {
    expect(progressSummary([], [], {}).percent).toBe(0);
  });
});

describe('summarisePick with a local pick record', () => {
  it('stays packable when every line is picked in full', () => {
    const s = summarisePick(order({ items: [item({ quantity: 2 })] }), stock({ [A]: 10 }), {
      [lineKey(A, 0)]: { pickedQty: 2 },
    });
    expect(s.canPack).toBe(true);
    expect(s.shortPickedLines).toBe(0);
  });

  it('blocks packing on a short pick even though the catalogue had stock', () => {
    const s = summarisePick(order({ items: [item({ quantity: 2 })] }), stock({ [A]: 10 }), {
      [lineKey(A, 0)]: { pickedQty: 1 },
    });
    expect(s.canPack).toBe(false);
    expect(s.shortPickedLines).toBe(1);
    expect(s.shortPickedUnits).toBe(1);
    expect(s.blockReason).toContain('picked short');
  });

  it('does not block on an untouched line - that is just unfinished work', () => {
    const s = summarisePick(order({ items: [item({ quantity: 2 })] }), stock({ [A]: 10 }), {});
    expect(s.canPack).toBe(true);
    expect(s.shortPickedLines).toBe(0);
  });

  it('reports a catalogue shortfall and a short pick together', () => {
    const s = summarisePick(
      order({ items: [item({ productId: A, quantity: 2 }), item({ productId: B, quantity: 3 })] }),
      stock({ [A]: 10, [B]: 1 }),
      { [lineKey(A, 0)]: { pickedQty: 1 } },
    );
    expect(s.canPack).toBe(false);
    expect(s.blockReason).toContain('cannot be fulfilled');
    expect(s.blockReason).toContain('picked short');
  });
});

describe('groupByCategory', () => {
  const cat = (id: string) => (({ [A]: 'Dairy', [B]: 'Dairy', [C]: 'Snacks' }) as Record<string, string>)[id] ?? null;

  it('groups by category, largest group first', () => {
    const lines = [item({ productId: A }), item({ productId: B }), item({ productId: C })];
    expect(groupByCategory(lines, cat).map((g) => g.category)).toEqual(['Dairy', 'Snacks']);
  });

  it('falls back to Other when the catalogue has no category', () => {
    expect(groupByCategory([item({ productId: C })], () => null)[0]).toMatchObject({ category: 'Other' });
  });

  it('returns nothing for no lines', () => {
    expect(groupByCategory([], cat)).toEqual([]);
  });
});
