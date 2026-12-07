import { describe, expect, it } from 'vitest';
import { resolveOutletDelivery } from './outlet-delivery';

const open = { storeId: 'outlet-a', serviceable: true, openNow: true, etaMinutes: 32 };

describe('exact restaurant outlet confirmation', () => {
  it('accepts a single matching open and serviceable outlet', () => {
    expect(resolveOutletDelivery({ scope: 'store', hits: [open] }, 'outlet-a')).toEqual({ state: 'available', openNow: true, etaMinutes: 32 });
  });
  it('rejects city fallback, other outlets, missing and ambiguous hits', () => {
    for (const result of [{ scope: 'city', hits: [open] }, { scope: 'store', hits: [{ ...open, storeId: 'other' }] }, { scope: 'store', hits: [] }, { scope: 'store', hits: [open, open] }]) {
      expect(resolveOutletDelivery(result, 'outlet-a').state).toBe('unknown');
    }
  });
  it('never confirms a closed or out-of-range outlet', () => {
    for (const hit of [{ ...open, openNow: false }, { ...open, serviceable: false }]) {
      expect(resolveOutletDelivery({ scope: 'store', hits: [hit] }, 'outlet-a')).toMatchObject({ state: 'unavailable', etaMinutes: null });
    }
  });
  it('does not invent an ETA from invalid values', () => {
    for (const etaMinutes of [null, NaN, Infinity, 0, -1]) {
      expect(resolveOutletDelivery({ scope: 'store', hits: [{ ...open, etaMinutes }] }, 'outlet-a')).toEqual({ state: 'available', openNow: true, etaMinutes: null });
    }
  });
});
