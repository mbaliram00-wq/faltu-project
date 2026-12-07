import { describe, expect, it } from 'vitest';
import { activeAddonChoices, selectedAddonsUnchanged } from './addon-selection';
const valid = { id: 'a', storeId: 's1', productId: 'p1', name: 'Cheese', pricePaisa: 250, active: true };

describe('add-on options', () => {
  it('accepts confirmed empty lists and filters inactive options', () => {
    expect(activeAddonChoices([], 's1', 'p1')).toEqual([]);
    expect(activeAddonChoices([valid, { ...valid, id: 'b', active: false }], 's1', 'p1')).toEqual([valid]);
  });
  it('rejects cross-outlet and cross-product results', () => {
    expect(() => activeAddonChoices([{ ...valid, storeId: 's2' }], 's1', 'p1')).toThrow();
    expect(() => activeAddonChoices([{ ...valid, productId: 'p2' }], 's1', 'p1')).toThrow();
  });
  it('rejects duplicate IDs and invalid integer-paisa amounts', () => {
    expect(() => activeAddonChoices([valid, valid], 's1', 'p1')).toThrow();
    for (const pricePaisa of [-1, 1.5, NaN, Infinity]) {
      expect(() => activeAddonChoices([{ ...valid, pricePaisa }], 's1', 'p1')).toThrow();
    }
  });
});

describe('selected add-on reconciliation', () => {
  it('rejects duplicate active names even with different IDs', () => {
    expect(() => activeAddonChoices([valid, { ...valid, id: 'b' }], 's1', 'p1')).toThrow();
    expect(activeAddonChoices([valid, { ...valid, id: 'b', active: false }], 's1', 'p1')).toEqual([valid]);
  });
  it('retains only the original active option at the agreed price', () => {
    const selected = [{ name: valid.name, pricePaisa: valid.pricePaisa }];
    expect(selectedAddonsUnchanged(selected, [valid], [valid])).toBe(true);
    for (const fresh of [[], [{ ...valid, active: false }], [{ ...valid, id: 'b' }], [{ ...valid, pricePaisa: 251 }], [{ ...valid, name: 'Other' }]]) {
      expect(selectedAddonsUnchanged(selected, [valid], fresh)).toBe(false);
    }
    expect(selectedAddonsUnchanged([selected[0], selected[0]], [valid], [valid])).toBe(false);
  });
});
