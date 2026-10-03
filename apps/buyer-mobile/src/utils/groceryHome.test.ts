import { describe, expect, it } from 'vitest';
import type { StoreProduct } from '@faltu/api-client';
import { buyAgainProducts, valueShelf } from './groceryHome';

const p = (id: string, pricePaisa: number): StoreProduct =>
  ({ id, name: `P${id}`, pricePaisa }) as StoreProduct;

const order = (...ids: string[]) => ({
  items: ids.map((productId) => ({ productId, quantity: 1 })),
});

describe('buyAgainProducts', () => {
  it('is empty with no history', () => {
    expect(buyAgainProducts([p('a', 100)], [])).toEqual([]);
  });

  it('keeps only products still in the catalog', () => {
    const products = [p('a', 100), p('b', 200)];
    const orders = [order('a', 'gone')];
    expect(buyAgainProducts(products, orders).map((x) => x.id)).toEqual(['a']);
  });

  it('reads newest order first and de-duplicates repeats', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    const orders = [order('b', 'a'), order('a', 'c')];
    expect(buyAgainProducts(products, orders).map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('honours the limit', () => {
    const products = ['1', '2', '3', '4'].map((n) => p(n, 100));
    const orders = [order('1', '2', '3', '4')];
    expect(buyAgainProducts(products, orders, 2)).toHaveLength(2);
  });

  it('survives an order with no items', () => {
    expect(buyAgainProducts([p('a', 100)], [{ items: undefined }])).toEqual([]);
  });

  it('drops out-of-stock products (a reorder add would 409)', () => {
    const oos = { ...p('a', 100), available: 0 };
    const products = [oos, p('b', 200)];
    expect(buyAgainProducts(products, [order('a', 'b')]).map((x) => x.id)).toEqual(['b']);
  });

  it('keeps products whose stock is unknown', () => {
    const unknown = { ...p('a', 100), available: null } as StoreProduct;
    expect(buyAgainProducts([unknown], [order('a')]).map((x) => x.id)).toEqual(['a']);
  });
});

describe('valueShelf', () => {
  it('drops the rail when it would just repeat the whole catalog', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300)];
    expect(valueShelf(products)).toEqual([]);
  });

  it('drops the rail when too few products qualify', () => {
    const products = [p('a', 100), p('b', 90000), p('c', 90000)];
    expect(valueShelf(products)).toEqual([]);
  });

  it('keeps the rail when it narrows to at least the minimum', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300), p('d', 90000)];
    expect(valueShelf(products).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats a missing price as not under the cap', () => {
    const products = [
      p('a', 100),
      p('b', 200),
      p('c', 300),
      ({ id: 'd', name: 'D' } as StoreProduct),
      p('e', 90000),
    ];
    expect(valueShelf(products).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('respects a custom cap', () => {
    const products = [p('a', 100), p('b', 200), p('c', 300), p('d', 400), p('e', 90000)];
    expect(valueShelf(products, 350).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(valueShelf(products, 50)).toEqual([]);
  });
});
