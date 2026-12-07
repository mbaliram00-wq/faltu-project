import { describe, expect, it } from 'vitest';
import { productsForStore } from './media';

describe('store detail menu scope', () => {
  const products = [
    { id: 'a', storeId: 'outlet-a', listed: true },
    { id: 'b', storeId: 'outlet-b', listed: true },
    { id: 'hidden', storeId: 'outlet-a', listed: false },
    { id: 'legacy', storeId: 'outlet-a' },
    { id: 'unknown' },
  ];

  it('renders only the exact outlet and excludes explicitly unlisted items', () => {
    expect(productsForStore(products, 'outlet-a').map((p) => p.id)).toEqual(['a', 'legacy']);
    expect(productsForStore(products, 'outlet-b').map((p) => p.id)).toEqual(['b']);
  });

  it('does not reuse a prior outlet or show unknown ownership', () => {
    expect(productsForStore(products, 'outlet-c')).toEqual([]);
    expect(productsForStore(products, undefined)).toEqual([]);
  });
});
