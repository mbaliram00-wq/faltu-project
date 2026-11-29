import { describe, expect, it } from 'vitest';
import { activeAddonChoices } from './addon-selection';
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
