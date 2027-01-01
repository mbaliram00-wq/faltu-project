import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Cart, StoreProduct } from '@faltu/api-client';
import { useCartMenu } from './useCartMenu';

const cartFor = (storeId: string, userId = 'buyer-a'): Cart => ({
  userId, storeId, items: [{ productId: 'item', quantity: 1 }],
} as Cart);

const productFor = (storeId: string): StoreProduct => ({
  id: 'item', storeId, name: storeId, description: null, pricePaisa: 100,
  category: null, available: null,
});

function deferred() {
  let resolve!: (value: { products: StoreProduct[] }) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<{ products: StoreProduct[] }>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const noDetail = vi.fn().mockRejectedValue(new Error('unexpected detail lookup'));

afterEach(cleanup);

describe('useCartMenu', () => {
  it('hides old outlet data immediately and ignores reordered responses', async () => {
    const old = deferred();
    const current = deferred();
    const search = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const catalog: StoreProduct[] = [];
    const { result, rerender } = renderHook<StoreProduct[], { cart: Cart | null }>(
      ({ cart }) => useCartMenu(cart, catalog, search, noDetail),
      { initialProps: { cart: cartFor('old') } },
    );
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    rerender({ cart: cartFor('current') });
    expect(result.current).toEqual([]);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await act(async () => current.resolve({ products: [productFor('current'), productFor('old')] }));
    await act(async () => old.resolve({ products: [productFor('old')] }));
    expect(result.current).toEqual([productFor('current')]);
  });

  it('clears loaded data on account change and cart clear', async () => {
    const pending = deferred();
    const search = vi.fn().mockResolvedValueOnce({ products: [productFor('a')] })
      .mockReturnValueOnce(pending.promise);
    const catalog: StoreProduct[] = [];
    const { result, rerender } = renderHook<StoreProduct[], { cart: Cart | null }>(
      ({ cart }) => useCartMenu(cart, catalog, search, noDetail),
      { initialProps: { cart: cartFor('a') } },
    );
    await waitFor(() => expect(result.current).toEqual([productFor('a')]));
    rerender({ cart: cartFor('a', 'buyer-b') });
    expect(result.current).toEqual([]);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    rerender({ cart: null as any });
    await act(async () => pending.resolve({ products: [productFor('a')] }));
    expect(result.current).toEqual([]);
  });

  it('recovers details for a held last pack omitted by search, once per product', async () => {
    const search = vi.fn().mockResolvedValue({ products: [] });
    const product = { ...productFor('a'), name: 'Butter', available: 0, pricePaisa: 4500 };
    const lookup = vi.fn().mockResolvedValue(product);
    const cart = cartFor('a');
    const catalog: StoreProduct[] = [];
    cart.items.push({ ...cart.items[0] });
    const { result } = renderHook(() => useCartMenu(cart, catalog, search, lookup));
    await waitFor(() => expect(result.current).toEqual([product]));
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('item');
  });

  it('ignores mismatched details and retries missing prices on a fresh cart', async () => {
    const search = vi.fn().mockResolvedValue({ products: [] });
    const lookup = vi.fn().mockResolvedValueOnce(productFor('wrong'))
      .mockResolvedValueOnce({ ...productFor('a'), id: 'other' })
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValue(productFor('a'));
    const catalog: StoreProduct[] = [];
    const { result, rerender } = renderHook(
      ({ cart }) => useCartMenu(cart, catalog, search, lookup),
      { initialProps: { cart: cartFor('a') } },
    );
    for (let attempt = 1; attempt <= 3; attempt++) {
      await waitFor(() => expect(lookup).toHaveBeenCalledTimes(attempt));
      expect(result.current).toEqual([]);
      rerender({ cart: cartFor('a') });
    }
    await waitFor(() => expect(result.current).toEqual([productFor('a')]));
  });

  it('drops a late detail response when the buyer changes at the same store', async () => {
    const pending = deferred();
    const search = vi.fn().mockResolvedValue({ products: [] });
    const lookup = vi.fn().mockReturnValueOnce(pending.promise.then(r => r.products[0]))
      .mockResolvedValue({ ...productFor('a'), name: 'Current' });
    const catalog: StoreProduct[] = [];
    const { result, rerender } = renderHook(
      ({ cart }) => useCartMenu(cart, catalog, search, lookup),
      { initialProps: { cart: cartFor('a') } },
    );
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
    rerender({ cart: cartFor('a', 'buyer-b') });
    await waitFor(() => expect(result.current[0]?.name).toBe('Current'));
    await act(async () => pending.resolve({ products: [productFor('a')] }));
    expect(result.current[0]?.name).toBe('Current');
  });

  it('does not refetch a successful lookup on quantity updates', async () => {
    const search = vi.fn().mockResolvedValue({ products: [productFor('a')] });
    const catalog: StoreProduct[] = [];
    const cart = cartFor('a');
    const { result, rerender } = renderHook(
      ({ cart }: { cart: Cart }) => useCartMenu(cart, catalog, search, noDetail),
      { initialProps: { cart } },
    );
    await waitFor(() => expect(result.current).toEqual([productFor('a')]));
    rerender({ cart: { ...cart, items: [{ ...cart.items[0], quantity: 2 }] } });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('allows retry on a new cart snapshot after failure', async () => {
    const pending = deferred();
    const search = vi.fn().mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ products: [productFor('a')] });
    const catalog: StoreProduct[] = [];
    const { result, rerender } = renderHook(
      ({ cart }: { cart: Cart }) => useCartMenu(cart, catalog, search, noDetail),
      { initialProps: { cart: cartFor('a') } },
    );
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    await act(async () => pending.reject(new Error('offline')));
    expect(result.current).toEqual([]);
    rerender({ cart: cartFor('a') });
    await waitFor(() => expect(result.current).toEqual([productFor('a')]));
    expect(search).toHaveBeenCalledTimes(2);
  });
});
