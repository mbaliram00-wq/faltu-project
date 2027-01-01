import { describe, expect, it } from 'vitest';
import { reconcilePriceChanges, watchPrices, type PriceSnapshot } from './priceWatch';

const EMPTY: PriceSnapshot = { storeId: null, prices: {} };

describe('watchPrices', () => {
  it('first sighting never flags a change', () => {
    const r = watchPrices(EMPTY, 's1', [{ productId: 'p1', unitPricePaisa: 4500 }]);
    expect(r.changed).toBe(false);
    expect(r.snapshot.prices.p1).toBe(4500);
  });

  it('detects a price change between loads', () => {
    const first = watchPrices(EMPTY, 's1', [{ productId: 'p1', unitPricePaisa: 4500 }]);
    const r = watchPrices(first.snapshot, 's1', [{ productId: 'p1', unitPricePaisa: 5000 }]);
    expect(r.changed).toBe(true);
    expect(r.snapshot.prices.p1).toBe(5000);
  });

  it('re-arm: same price after an alert does not re-flag', () => {
    const first = watchPrices(EMPTY, 's1', [{ productId: 'p1', unitPricePaisa: 4500 }]);
    const alerted = watchPrices(first.snapshot, 's1', [{ productId: 'p1', unitPricePaisa: 5000 }]);
    const r = watchPrices(alerted.snapshot, 's1', [{ productId: 'p1', unitPricePaisa: 5000 }]);
    expect(r.changed).toBe(false);
  });

  it('store switch resets without flagging', () => {
    const prev: PriceSnapshot = { storeId: 's1', prices: { p1: 4500 } };
    const r = watchPrices(prev, 's2', [{ productId: 'p9', unitPricePaisa: 100 }]);
    expect(r.changed).toBe(false);
    expect(r.snapshot.storeId).toBe('s2');
    expect(r.snapshot.prices).toEqual({ p9: 100 });
  });

  it('zero/thin lines never flag', () => {
    const prev = watchPrices(EMPTY, 's1', [{ productId: 'p1', unitPricePaisa: 4500 }]);
    const r = watchPrices(prev.snapshot, 's1', [{ productId: 'p1', unitPricePaisa: 0 }]);
    expect(r.changed).toBe(false);
  });

  it('added line is not a change', () => {
    const prev = watchPrices(EMPTY, 's1', [{ productId: 'p1', unitPricePaisa: 4500 }]);
    const r = watchPrices(prev.snapshot, 's1', [
      { productId: 'p1', unitPricePaisa: 4500 },
      { productId: 'p2', unitPricePaisa: 9900 },
    ]);
    expect(r.changed).toBe(false);
    expect(r.snapshot.prices.p2).toBe(9900);
  });
});

describe('reconcilePriceChanges', () => {
  it('keeps the alert across an unrelated recompute with unchanged prices', () => {
    const prev: PriceSnapshot = { storeId: 's1', prices: { p1: 5000 } };
    const r = reconcilePriceChanges(prev, 's1', [{ productId: 'p1', unitPricePaisa: 5000 }]);
    expect(r.changes).toBeNull();
    expect(r.snapshot).toEqual(prev);
  });

  it('clears the alert when the cart empties or the store changes', () => {
    const prev: PriceSnapshot = { storeId: 's1', prices: { p1: 5000 } };
    expect(reconcilePriceChanges(prev, 's1', []).changes).toEqual([]);
    expect(reconcilePriceChanges(prev, 's2', [{ productId: 'p9', unitPricePaisa: 100 }]).changes).toEqual([]);
  });

  it('emits a new alert when a price actually moves', () => {
    const prev: PriceSnapshot = { storeId: 's1', prices: { p1: 5000 } };
    const r = reconcilePriceChanges(prev, 's1', [{ productId: 'p1', unitPricePaisa: 5500 }]);
    expect(r.changes).toEqual([{ productId: 'p1', beforePaisa: 5000, afterPaisa: 5500 }]);
  });
});
