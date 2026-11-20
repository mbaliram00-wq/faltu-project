import { describe, expect, it } from 'vitest';
import type { Order } from '@faltu/api-client';
import {
  deriveBlockers,
  groupByCategory,
  groupQueue,
  hasCompletePickProgress,
  keysFor,
  lineKey,
  pickLineMutationKey,
  lineStateOf,
  floorJob,
  floorTransition,
  pickerTransition,
  progressSummary,
  progressFromPicklist,
  clampPickedQty,
  resolveLine,
  scanVerdict,
  scannedQty,
  stageLabel,
  stageOf,
  summarisePick,
  workSnapshot,
  type PickableItem,
  type ProgressMap,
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

  it('allocates one SKU stock balance across repeated order lines', () => {
    const s = summarisePick(
      order({ items: [item({ productId: A, quantity: 2 }), item({ productId: A, quantity: 2 })] }),
      stock({ [A]: 3 }),
    );
    expect(s.lines.map((line) => line.available)).toEqual([3, 1]);
    expect(s.lines.map((line) => line.fulfilable)).toEqual([2, 1]);
    expect(s.fulfilableUnits).toBe(3);
    expect(s.shortfallUnits).toBe(1);
    expect(s.canPack).toBe(false);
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

describe('pickLineMutationKey', () => {
  it('isolates the same SKU when it appears in different orders', () => {
    expect(pickLineMutationKey('order-a', A)).not.toBe(pickLineMutationKey('order-b', A));
  });

  it('returns the same key for the same order and SKU', () => {
    expect(pickLineMutationKey('order-a', A)).toBe(pickLineMutationKey('order-a', A));
    expect(pickLineMutationKey('order-a', A)).not.toBe(pickLineMutationKey('order-a', B));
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

describe('hasCompletePickProgress', () => {
  const lines = [item({ productId: A }), item({ productId: B })];
  const keys = keysFor(lines);

  it('requires a server record for each order line', () => {
    expect(hasCompletePickProgress(lines, {})).toBe(false);
    expect(hasCompletePickProgress(lines, { [keys[0]!]: { pickedQty: 2 } })).toBe(false);
  });

  it('accepts explicit zero quantities as known server state', () => {
    expect(hasCompletePickProgress(lines, {
      [keys[0]!]: { pickedQty: 0 },
      [keys[1]!]: { pickedQty: 0 },
    })).toBe(true);
  });

  it('treats an empty order as complete', () => {
    expect(hasCompletePickProgress([], {})).toBe(true);
  });
});

describe('lineStateOf', () => {
  it('classifies from what the picker recorded', () => {
    expect(lineStateOf(3, undefined)).toBe('PENDING');
    expect(lineStateOf(3, { pickedQty: 3 })).toBe('DONE');
    expect(lineStateOf(3, { pickedQty: 2 })).toBe('PENDING');
    expect(lineStateOf(3, { pickedQty: 2, reason: 'NOT_STOCKED' })).toBe('SHORT');
    expect(lineStateOf(3, { pickedQty: 0, reason: null })).toBe('PENDING');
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

  it('does not count an initial zero or partial quantity as handled without a reason', () => {
    const s = progressSummary(lines, keys, {
      [keys[0]!]: { pickedQty: 0, reason: null },
      [keys[1]!]: { pickedQty: 1, reason: null },
    });
    expect(s).toMatchObject({ handledLines: 0, remainingLines: 3, percent: 0, shortLines: 0, unitsRemaining: 6 });
  });

  it('counts a zero-quantity short only when the picker records a reason', () => {
    const s = progressSummary(lines.slice(0, 1), keys.slice(0, 1), {
      [keys[0]!]: { pickedQty: 0, reason: 'EXPIRED' },
    });
    expect(s).toMatchObject({ handledLines: 1, remainingLines: 0, shortLines: 1, unitsRemaining: 0 });
  });

  it('counts a short pick as handled and drops its units from the remainder', () => {
    const s = progressSummary(lines, keys, {
      [keys[0]!]: { pickedQty: 2 },
      [keys[1]!]: { pickedQty: 1, reason: 'NOT_STOCKED' },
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
    const full = Object.fromEntries(lines.map((line, index): [string, { pickedQty: number }] => [keys[index]!, { pickedQty: line.quantity }]));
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
      [lineKey(A, 0)]: { pickedQty: 1, reason: 'DAMAGED' },
    });
    expect(s.canPack).toBe(false);
    expect(s.shortPickedLines).toBe(1);
    expect(s.shortPickedUnits).toBe(1);
    expect(s.blockReason).toContain('picked short');
  });

  it('does not report an unfinished partial quantity as a confirmed short pick', () => {
    const s = summarisePick(order({ items: [item({ quantity: 2 })] }), stock({ [A]: 10 }), {
      [lineKey(A, 0)]: { pickedQty: 1, reason: null },
    });
    expect(s.shortPickedLines).toBe(0);
    expect(s.shortPickedUnits).toBe(0);
  });

  it('does not block on an untouched line - that is just unfinished work', () => {
    const s = summarisePick(order({ items: [item({ quantity: 2 })] }), stock({ [A]: 10 }), {});
    expect(s.canPack).toBe(true);
    expect(s.shortPickedLines).toBe(0);
  });

  it('does not double-count the same line or units when catalogue and shelf both report a shortage', () => {
    const s = summarisePick(
      order({ items: [item({ productId: A, quantity: 3 })] }),
      stock({ [A]: 1 }),
      { [lineKey(A, 0)]: { pickedQty: 0, reason: 'NOT_STOCKED' } },
    );
    expect(s.blocked).toHaveLength(1);
    expect(s.shortPickedLines).toBe(0);
    expect(s.shortfallUnits + s.shortPickedUnits).toBe(3);
    expect(s.blockReason).toContain('1 additional unit');
  });

  it('reports a catalogue shortfall and a short pick together', () => {
    const s = summarisePick(
      order({ items: [item({ productId: A, quantity: 2 }), item({ productId: B, quantity: 3 })] }),
      stock({ [A]: 10, [B]: 1 }),
      { [lineKey(A, 0)]: { pickedQty: 1, reason: 'NOT_STOCKED' } },
    );
    expect(s.canPack).toBe(false);
    expect(s.blockReason).toContain('cannot be fulfilled');
    expect(s.blockReason).toContain('picked short');
  });
});

describe('scanVerdict', () => {
  const expected = { productId: A, barcode: '8901030500015' };

  it('confirms when the scanned code is the expected product GTIN', () => {
    expect(scanVerdict('8901030500015', expected)).toBe('MATCH');
  });

  it('confirms when the code resolves to the expected product', () => {
    expect(scanVerdict('9900000000009', expected, A)).toBe('MATCH');
  });

  it('refuses a different product', () => {
    expect(scanVerdict('9900000000009', expected, B)).toBe('WRONG_PRODUCT');
  });

  it('reports unknown when nothing resolves', () => {
    expect(scanVerdict('0000000000000', expected, null)).toBe('UNKNOWN');
  });

  it('never confirms a line whose product has no barcode', () => {
    expect(scanVerdict('8901030500015', { productId: A, barcode: null })).toBe('NO_BARCODE');
    expect(scanVerdict('8901030500015', { productId: A, barcode: null }, A)).toBe('NO_BARCODE');
  });

  it('refuses an empty scan', () => {
    expect(scanVerdict('   ', expected)).toBe('UNKNOWN');
  });

  it('tolerates surrounding whitespace on either side', () => {
    expect(scanVerdict(' 8901030500015 ', expected)).toBe('MATCH');
  });
});

describe('scannedQty', () => {
  it('counts one unit for one scan rather than assuming the full line was picked', () => {
    expect(scannedQty(3)).toBe(1);
    expect(scannedQty(1)).toBe(1);
    expect(scannedQty(0)).toBe(0);
  });

  it('increments the server-confirmed quantity and never exceeds the order need', () => {
    expect(scannedQty(3, 1)).toBe(2);
    expect(scannedQty(3, 2)).toBe(3);
    expect(scannedQty(3, 3)).toBe(3);
    expect(scannedQty(3, 99)).toBe(3);
  });

  it('normalises invalid quantities safely', () => {
    expect(scannedQty(Number.NaN, 0)).toBe(1);
    expect(scannedQty(3, Number.NaN)).toBe(1);
    expect(scannedQty(-2, -1)).toBe(0);
  });
});

describe('clampPickedQty', () => {
  it('keeps a valid quantity', () => {
    expect(clampPickedQty(3, 2)).toBe(2);
  });

  it('refuses negatives', () => {
    expect(clampPickedQty(3, -1)).toBe(0);
  });

  it('refuses more than the order needs', () => {
    expect(clampPickedQty(3, 9)).toBe(3);
  });

  it('refuses junk', () => {
    expect(clampPickedQty(3, Number.NaN)).toBe(0);
    expect(clampPickedQty(3, 2.7)).toBe(2);
  });
});

describe('progressFromPicklist', () => {
  const lines = (...ids: string[]) => ids.map((productId) => ({ productId }));
  const row = (productId: string, pickedQty: number) => ({ productId, quantity: 1, pickedQty });

  it('keys the server record by the same line key the UI uses', () => {
    const map = progressFromPicklist(lines(A, B), [row(A, 2), row(B, 0)]);
    expect(map[lineKey(A, 0)]).toEqual({ pickedQty: 2, reason: null });
    expect(map[lineKey(B, 1)]).toEqual({ pickedQty: 0, reason: null });
  });

  it('does not turn server-created zero rows into handled short picks', () => {
    const map = progressFromPicklist(lines(A, B), [row(A, 0), row(B, 0)]);
    const resolved = summarisePick(order({ items: [item({ productId: A, quantity: 1 }), item({ productId: B, quantity: 1 })] }), stock({ [A]: 5, [B]: 5 }), map);
    expect(progressSummary(resolved.lines, keysFor(resolved.lines), map)).toMatchObject({
      handledLines: 0,
      remainingLines: 2,
      percent: 0,
      shortLines: 0,
    });
    expect(resolved.shortPickedLines).toBe(0);
  });

  it('matches by product when the picklist arrives in a different order', () => {
    // Real: Postgres returns picklist rows unordered; the order's items are not.
    const map = progressFromPicklist(lines(A, B), [row(B, 1), row(A, 2)]);
    expect(map[lineKey(A, 0)].pickedQty).toBe(2);
    expect(map[lineKey(B, 1)].pickedQty).toBe(1);
  });

  it('consumes rows in order when a product repeats on two lines', () => {
    const map = progressFromPicklist(lines(A, A), [row(A, 1), row(A, 3)]);
    expect(map[lineKey(A, 0)].pickedQty).toBe(1);
    expect(map[lineKey(A, 1)].pickedQty).toBe(3);
  });

  it('leaves a line absent when the picklist has no row for it', () => {
    const map = progressFromPicklist(lines(A, C), [row(A, 1)]);
    expect(map[lineKey(A, 0)]).toEqual({ pickedQty: 1, reason: null });
    expect(map[lineKey(C, 1)]).toBeUndefined();
  });

  it('drops a negative server value to zero rather than trusting it', () => {
    const map = progressFromPicklist(lines(A), [row(A, -5)]);
    expect(map[lineKey(A, 0)].pickedQty).toBe(0);
  });

  it('is empty for an empty picklist', () => {
    expect(progressFromPicklist(lines(A, B), [])).toEqual({});
  });
});

describe('deriveBlockers', () => {
  const pick = (id: string, map?: ProgressMap) => (orderId: string) => (orderId === id ? map : undefined);

  it('reports a catalogue shortfall', () => {
    const out = deriveBlockers([order({ status: 'PICKING', items: [item({ productId: A, quantity: 3 })] })], stock({ [A]: 1 }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ blockedLines: 1, shortfallUnits: 2, substitutable: true });
  });

  it('reports a picker-confirmed short pick, which no stock figure reveals', () => {
    const o = order({ status: 'PICKING', items: [item({ productId: A, quantity: 2 })] });
    const out = deriveBlockers([o], stock({ [A]: 10 }), pick('o1', { [lineKey(A, 0)]: { pickedQty: 1, reason: 'NOT_STOCKED' } }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ blockedLines: 1, shortfallUnits: 1 });
  });

  it('adds both kinds when an order has both', () => {
    const o = order({
      status: 'PICKING',
      items: [item({ productId: A, quantity: 3 }), item({ productId: B, quantity: 2 })],
    });
    const out = deriveBlockers([o], stock({ [A]: 1, [B]: 10 }), pick('o1', { [lineKey(B, 1)]: { pickedQty: 1, reason: 'NOT_STOCKED' } }));
    expect(out[0]).toMatchObject({ blockedLines: 2, shortfallUnits: 3 });
  });

  it('ignores a clean order', () => {
    const o = order({ status: 'PICKING', items: [item({ productId: A, quantity: 2 })] });
    expect(deriveBlockers([o], stock({ [A]: 10 }), pick('o1', { [lineKey(A, 0)]: { pickedQty: 2 } }))).toEqual([]);
  });

  it('is not substitutable before picking starts', () => {
    const o = order({ status: 'STORE_ACCEPTED', items: [item({ productId: A, quantity: 3 })] });
    expect(deriveBlockers([o], stock({ [A]: 1 }))[0].substitutable).toBe(false);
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
