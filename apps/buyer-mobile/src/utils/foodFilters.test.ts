import { describe, expect, it } from 'vitest';
import { applyFoodFilters, DEFAULT_FOOD_FILTERS } from './foodFilters';

const store = (over: Partial<{
  rating: { average: number | null };
  slaMinutes: number;
  etaMinutes: number;
  deliveryFeePaisa: number;
  freeDeliveryAbovePaisa: number;
}> = {}) => ({
  id: Math.random().toString(),
  rating: over.rating ?? { average: 4.2 },
  slaMinutes: over.slaMinutes ?? 25,
  etaMinutes: over.etaMinutes,
  deliveryFeePaisa: over.deliveryFeePaisa ?? 0,
  freeDeliveryAbovePaisa: over.freeDeliveryAbovePaisa,
});

describe('applyFoodFilters', () => {
  it('returns the input untouched with default filters', () => {
    const stores = [store({ slaMinutes: 40 }), store({ slaMinutes: 10 })];
    expect(applyFoodFilters(stores, DEFAULT_FOOD_FILTERS).map((s) => s.slaMinutes)).toEqual([40, 10]);
  });

  it('keeps only ratings >= 4.0 when minRating4 is on', () => {
    const stores = [store({ rating: { average: 4.5 } }), store({ rating: { average: 3.6 } })];
    expect(applyFoodFilters(stores, { ...DEFAULT_FOOD_FILTERS, minRating4: true })).toHaveLength(1);
  });

  it('drops stores past the fast-delivery threshold, incl. unknown ETA', () => {
    const stores = [store({ slaMinutes: 20 }), store({ slaMinutes: 45 })];
    // ponytail: etaMinutes null + slaMinutes null never passes fast delivery
    stores.push({ id: 'x', rating: { average: 4 }, deliveryFeePaisa: 0 } as never);
    expect(applyFoodFilters(stores, { ...DEFAULT_FOOD_FILTERS, fastDelivery: true })).toHaveLength(1);
  });

  it('freeDelivery keeps free stores and fee stores with a free threshold', () => {
    const free = store({ deliveryFeePaisa: 0 });
    const threshold = store({ deliveryFeePaisa: 3000, freeDeliveryAbovePaisa: 20000 });
    const fee = store({ deliveryFeePaisa: 3000 });
    const out = applyFoodFilters([free, threshold, fee], { ...DEFAULT_FOOD_FILTERS, freeDelivery: true });
    expect(out).toHaveLength(2);
  });

  it('does not treat missing or unknown delivery fees as free delivery', () => {
    const knownFree = store({ deliveryFeePaisa: 0 });
    const thresholdFree = store({ deliveryFeePaisa: 3000, freeDeliveryAbovePaisa: 20000 });
    const unknownFee = { id: 'unknown-fee', rating: { average: 4.2 }, slaMinutes: 20 };
    const nullFee = { id: 'null-fee', rating: { average: 4.2 }, slaMinutes: 20, deliveryFeePaisa: null };
    const out = applyFoodFilters(
      [knownFree, thresholdFree, unknownFee, nullFee] as never,
      { ...DEFAULT_FOOD_FILTERS, freeDelivery: true },
    );
    expect(out).toEqual([knownFree, thresholdFree]);
  });

  it('sorts by rating desc and by eta asc', () => {
    const low = store({ rating: { average: 3.9 } });
    const high = store({ rating: { average: 4.8 } });
    const fast = store({ slaMinutes: 12 });
    const slow = store({ slaMinutes: 35 });
    expect(applyFoodFilters([low, high], { ...DEFAULT_FOOD_FILTERS, sort: 'rating' })[0]).toBe(high);
    expect(applyFoodFilters([slow, fast], { ...DEFAULT_FOOD_FILTERS, sort: 'eta' })[0]).toBe(fast);
  });

  it('combines filters', () => {
    const a = store({ rating: { average: 4.6 }, slaMinutes: 15, deliveryFeePaisa: 0 });
    const b = store({ rating: { average: 4.6 }, slaMinutes: 50, deliveryFeePaisa: 0 });
    expect(applyFoodFilters([a, b], { ...DEFAULT_FOOD_FILTERS, minRating4: true, fastDelivery: true })).toEqual([a]);
  });
});
