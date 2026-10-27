import { describe, expect, it } from 'vitest';
import { resolveOutletScope } from './service.js';

const OWNED = ['store-a', 'store-b', 'store-c'];

describe('resolveOutletScope', () => {
  it('returns every owned outlet when nothing is requested', () => {
    expect(resolveOutletScope(OWNED, null)).toEqual(OWNED);
    expect(resolveOutletScope(OWNED, [])).toEqual(OWNED);
  });

  it('narrows to the requested outlets', () => {
    expect(resolveOutletScope(OWNED, ['store-a', 'store-c'])).toEqual(['store-a', 'store-c']);
  });

  it('never widens — an outlet the partner does not own is dropped', () => {
    expect(resolveOutletScope(OWNED, ['store-a', 'someone-elses-store'])).toEqual(['store-a']);
  });

  it('is empty when the selection is all foreign outlets', () => {
    expect(resolveOutletScope(OWNED, ['x', 'y'])).toEqual([]);
  });
});
