import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getCart,
  addItem,
  removeItem,
  setItemQuantity,
  setItemQuantities,
  favoritesToCart,
  clearCart,
  replaceCart,
  checkout,
  quoteCheckout,
  reorderFromOrder,
  reorderBest,
  pickBestReorderCandidate,
  checkCartStock,
  evaluateCartStock,
  trimCartToStock,
  configureCartKv,
  listFavorites,
  listFavoritesWithNames,
  addFavorite,
  removeFavorite,
  clearFavorites,
  configureFavoritesKv,
  MAX_FAVORITES,
  getDeliveryPin,
  setDeliveryPin,
  clearDeliveryPin,
  configurePinKv,
  listAddresses,
  addAddress,
  removeAddress,
  updateAddress,
  clearAddresses,
  useAddress,
  configurePinBookKv,
  MAX_SAVED_ADDRESSES,
} from './index.js';
import { _resetCartsForTests, addItem as addFromSnapshot, clearCartIfUnchanged, readSnapshot } from './store.js';
import { _resetFavoritesForTests } from './favorites.js';
import { _resetPinsForTests } from './pin.js';
import { _resetPinBookForTests } from './pin-book.js';
import type { CartKv } from './store.js';

function memoryKv(): CartKv & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) {
      return data.get(k) ?? null;
    },
    async set(k, v) {
      data.set(k, v);
    },
    async del(k) {
      data.delete(k);
    },
    async compareAndDelete(k, expectedValue) {
      if (data.get(k) !== expectedValue) return false;
      data.delete(k);
      return true;
    },
  };
}

function checkoutQuoteKv() {
  const data = new Map<string, string>();
  const ttls = new Map<string, number>();
  return {
    data,
    ttls,
    async get(key: string) { return data.get(key) ?? null; },
    async set(key: string, value: string, ttlSec: number) {
      data.set(key, value);
      ttls.set(key, ttlSec);
    },
    async del(key: string) { data.delete(key); },
  };
}

function fakeOrderQuote(fingerprint = 'pricing-v1', totalPaisa = 4_900) {
  return async (input: {
    items: { productId: string; quantity: number; customizations?: { name: string; value: string; pricePaisa?: number }[] }[];
  }) => ({
    items: input.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      customizations: (item.customizations ?? []).map((customization) => ({
        ...customization,
        pricePaisa: customization.pricePaisa ?? 0,
      })),
      unitPricePaisa: 4_500,
    })),
    subtotalPaisa: 4_500,
    appliedDeliveryFeePaisa: 300,
    tipPaisa: 100,
    discountPaisa: 0,
    totalPaisa,
    pricingFingerprint: fingerprint,
    resumeScheduledStore: false,
  });
}

describe('cart store', () => {
  beforeEach(() => {
    _resetCartsForTests();
    _resetPinsForTests();
  });

  it('honors a remote clear and never restores a deleted line from this process', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    const before = await addItem('a', 'store', 'p', 1);
    kv.data.clear(); // another replica successfully cleared the cart
    expect(await clearCartIfUnchanged('a', before)).toBe(false);
    expect((await getCart('a')).items).toEqual([]);
    expect((await addItem('a', 'other', 'q', 1)).items).toEqual([{ productId: 'q', quantity: 1 }]);
  });

  it.each(['clear', 'checkout'])('rejects a delayed first add after %s, even within the same millisecond', async action => {
    const kv = memoryKv();
    configureCartKv({
      ...kv,
      async setNx(key, value) {
        if (kv.data.has(key)) return false;
        kv.data.set(key, value);
        return true;
      },
      async compareAndSet(key, expected, value) {
        if (kv.data.get(key) !== expected) return false;
        kv.data.set(key, value);
        return true;
      },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // One replica pauses after reserving but before publishing its initial cart.
      for (let cycle = 0; cycle < 2; cycle++) {
        const delayed = await readSnapshot('a');
        const current = await addItem('a', 's', 'p', 2);
        if (action === 'clear') await clearCart('a');
        else expect(await clearCartIfUnchanged('a', current)).toBe(true);
        await expect(addFromSnapshot(delayed, 's', 'p', 2)).rejects.toMatchObject({
          statusCode: 409, details: { code: 'CART_CHANGED' },
        });
        expect(await getCart('a')).toEqual({ userId: 'a', storeId: null, items: [], updatedAt: expect.any(String) });
      }
      expect((await addItem('a', 'other', 'q', 1)).storeId).toBe('other');
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes an unavailable or malformed authoritative cart from an empty cart', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    await addItem('a', 'store', 'p', 1);
    const unavailable = async () => { throw new Error('offline'); };
    const expected = { statusCode: 503, details: { code: 'CART_UNAVAILABLE' } };
    configureCartKv({ ...kv, get: unavailable });
    await expect(getCart('a')).rejects.toMatchObject(expected);
    configureCartKv({ ...kv, get: async () => '{' });
    await expect(getCart('a')).rejects.toMatchObject(expected);
    configureCartKv({ ...kv, set: unavailable, del: unavailable, compareAndDelete: unavailable });
    await expect(addItem('a', 'store', 'q', 1)).rejects.toMatchObject(expected);
    await expect(clearCart('a')).rejects.toMatchObject(expected);
    configureCartKv(kv);
    expect((await getCart('a')).items).toMatchObject([{ productId: 'p', quantity: 1 }]);
  });

  it('keeps the committed order identity if the subsequent cart read fails', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    await addItem('a', 'store', 'p', 1);
    const createOrder = vi.fn(async () => {
      kv.get = async () => { throw new Error('connection failed'); };
      return { id: 'order-1', status: 'PLACED', totalPaisa: 4_500 };
    });
    await expect(checkout('a', { createOrder })).rejects.toMatchObject({
      statusCode: 409, details: { code: 'CHECKOUT_ALREADY_PLACED', orderId: 'order-1' },
    });
    expect(createOrder).toHaveBeenCalledTimes(1);
  });

  it('keeps menu listing mandatory with the grocery flag off and allows removal', async () => {
    const unavailable = { statusCode: 409, details: { code: 'PRODUCT_NOT_AVAILABLE' } };
    const menu = new Set(['dish']);
    const deps = {
      isMenuStore: async () => true,
      assertRestaurantSellable: async (_store: string, ids: string[]) => {
        if (ids.some(id => !menu.has(id))) throw unavailable;
      },
      getAvailableForCart: vi.fn(),
      isFeatureEnabled: async (key: string) => key === 'reorder',
      getOrderLinesForReorder: async () => ({
        storeId: 'kitchen', orderId: 'order', items: [{ productId: 'dish', quantity: 1 }],
      }),
    };
    const original = await addItem('buyer', 'kitchen', 'dish', 1, deps);
    menu.clear();
    await expect(addItem('buyer', 'kitchen', 'dish', 1, deps)).rejects.toMatchObject(unavailable);
    await expect(setItemQuantity('buyer', 'dish', 2, deps)).rejects.toMatchObject(unavailable);
    await expect(reorderFromOrder('buyer', 'order', deps)).rejects.toMatchObject(unavailable);
    await expect(replaceCart('buyer', 'kitchen', original.items, deps)).rejects.toMatchObject(unavailable);
    expect(await getCart('buyer')).toEqual(original);
    expect((await setItemQuantity('buyer', 'dish', 0, deps)).items).toEqual([]);
    expect(deps.getAvailableForCart).not.toHaveBeenCalled();
  });

  it('allocates the buyer stock once across duplicate lines and preserves options on trim', async () => {
    const getAvailableForCart = vi.fn().mockResolvedValue({ pack: 1 });
    const line = { productId: 'pack', quantity: 1, customizations: [{ name: 'option', value: 'a' }] };
    await replaceCart('buyer', 'store', [line, { productId: 'pack', quantity: 1 }]);
    const deps = { getAvailableForCart };
    const check = await checkCartStock('buyer', deps, { shortOnly: true });
    expect(check.lines).toEqual([{ productId: 'pack', quantity: 1, available: 0, ok: false }]);
    expect(getAvailableForCart).toHaveBeenCalledWith('store', ['pack', 'pack'], 'buyer');
    expect((await trimCartToStock('buyer', deps)).cart.items).toEqual([line]);
  });

  it('keeps the cart intact when menu eligibility cannot be read', async () => {
    const original = await addItem('buyer', 'kitchen', 'dish', 1);
    const softReserveStock = vi.fn();
    await expect(addItem('buyer', 'kitchen', 'dish', 1, {
      isMenuStore: async () => { throw new Error('catalogue unavailable'); },
      softReserveStock,
    })).rejects.toThrow('catalogue unavailable');
    expect(softReserveStock).not.toHaveBeenCalled();
    expect(await getCart('buyer')).toEqual(original);
  });

  it('validates menu intake and listing without grocery checks, holds or releases', async () => {
    const deps = {
      isMenuStore: async () => true,
      assertRestaurantSellable: vi.fn().mockResolvedValue(undefined),
      getAvailableForCart: vi.fn().mockResolvedValue({}),
      softReserveStock: vi.fn().mockResolvedValue(false),
      prepareBuyerHoldRelease: vi.fn(),
      releaseSoftStock: vi.fn().mockResolvedValue(true),
      checkoutQuoteKv: checkoutQuoteKv(),
      quoteOrderPricing: fakeOrderQuote(),
      createOrder: vi.fn().mockResolvedValue({ id: 'order-1', status: 'PLACED', totalPaisa: 4_500 }),
    };
    await addItem('a', 'food', 'meal', 1, deps);
    expect(deps.assertRestaurantSellable).toHaveBeenCalledWith('food', ['meal']);
    await setItemQuantity('a', 'meal', 2, deps);
    expect((await checkCartStock('a', deps)).lines).toEqual([{ productId: 'meal', quantity: 2, available: null, ok: true }]);
    expect((await checkCartStock('a', deps, { shortOnly: true })).lines).toEqual([]);
    expect((await trimCartToStock('a', deps)).trimmed).toBe(0);
    await quoteCheckout('a', deps);
    await checkout('a', deps);
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
    await addItem('a', 'food', 'meal', 1, deps);
    deps.assertRestaurantSellable.mockRejectedValue(new Error('meal withdrawn'));
    await expect(addItem('a', 'food', 'meal', 1, deps)).rejects.toThrow('meal withdrawn');
    await expect(setItemQuantity('a', 'meal', 2, deps)).rejects.toThrow('meal withdrawn');
    await expect(checkCartStock('a', deps)).rejects.toThrow('meal withdrawn');
    await expect(quoteCheckout('a', deps)).rejects.toThrow('meal withdrawn');
    await expect(checkout('a', deps)).rejects.toThrow('meal withdrawn');
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
    await removeItem('a', 'meal', deps);
    await clearCart('a', deps);
    expect(deps.getAvailableForCart).not.toHaveBeenCalled();
    expect(deps.softReserveStock).not.toHaveBeenCalled();
    expect(deps.prepareBuyerHoldRelease).not.toHaveBeenCalled();
    expect(deps.releaseSoftStock).not.toHaveBeenCalled();
  });

  it('passes only the authenticated buyer to every stock read and holds only positive deltas', async () => {
    const getAvailableForCart = vi.fn(async (_store: string, _ids: string[], buyer: string) =>
      ({ p: buyer === 'a' ? 2 : 0 }));
    const deps = {
      getAvailableForCart,
      softReserveStock: vi.fn().mockResolvedValue(true),
      releaseSoftStock: vi.fn().mockResolvedValue(true),
      checkoutQuoteKv: checkoutQuoteKv(),
      quoteOrderPricing: fakeOrderQuote(),
    };
    await addItem('a', 'shop', 'p', 1, deps);
    await addItem('a', 'shop', 'p', 1, deps);
    await expect(addItem('b', 'shop', 'p', 1, deps)).rejects.toMatchObject({ statusCode: 409 });
    await setItemQuantity('a', 'p', 1, deps);
    await setItemQuantity('a', 'p', 2, deps);
    expect((await checkCartStock('a', deps)).ok).toBe(true);
    expect((await trimCartToStock('a', deps)).trimmed).toBe(0);
    await quoteCheckout('a', deps);
    expect(getAvailableForCart).toHaveBeenLastCalledWith('shop', ['p'], 'a',
      [expect.objectContaining({ productId: 'p', quantity: 2 })]);
    expect(deps.softReserveStock).toHaveBeenCalledTimes(3);
    for (const call of deps.softReserveStock.mock.calls) {
      expect(call).toEqual(['shop', [{ productId: 'p', quantity: 1 }], 'a']);
    }
    await expect(setItemQuantity('a', 'missing', 1, deps)).rejects.toMatchObject({ statusCode: 404 });
    expect(deps.softReserveStock).toHaveBeenCalledTimes(3);
  });

  it.each([0, 1])('reuses the exact buyer hold after a failed cart save with %i existing units', async (oldQty) => {
    const kv = memoryKv();
    configureCartKv(kv);
    if (oldQty) await addItem('a', 's', 'p', oldQty);
    const target = oldQty + 1;
    let held = oldQty;
    const softReserveStock = vi.fn(async (_store: string, lines: { quantity: number }[]) => {
      const increment = lines[0]!.quantity;
      if (held + increment > target) return false;
      held += increment;
      return true;
    });
    const deps = {
      getCartLineStock: vi.fn(async () => ({ available: target - held, held })),
      getAvailableForCart: async () => ({ p: target }),
      softReserveStock,
    };
    const increase = () => oldQty
      ? setItemQuantity('a', 'p', target, deps)
      : addItem('a', 's', 'p', target, deps);
    const set = kv.set;
    kv.set = async () => { throw new Error('write failed'); };
    await expect(increase()).rejects.toMatchObject({ statusCode: 503 });
    kv.set = set;
    expect((await increase()).items[0]?.quantity).toBe(target);
    expect(deps.getCartLineStock).toHaveBeenCalledWith('s', 'p', 'a');
    expect(softReserveStock).toHaveBeenCalledTimes(1);
    expect(held).toBe(target);
  });

  it('rejects a stale add when another request has just claimed the same last unit', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    let held = 0;
    const reserve = vi.fn(async () => { held++; return true; });
    // Both calls see a missing cart. The faster call saves while the first reads stock.
    const slow = addItem('a', 's', 'p', 1, {
      softReserveStock: reserve,
      getCartLineStock: async () => {
        await addItem('a', 's', 'p', 1, {
          getCartLineStock: async () => ({ available: 1, held: 0 }),
          softReserveStock: reserve,
        });
        return { available: 0, held };
      },
    });
    await expect(slow).rejects.toMatchObject({ statusCode: 409, details: { code: 'CART_CHANGED' } });
    expect(reserve).toHaveBeenCalledTimes(1);
    expect((await getCart('a')).items).toMatchObject([{ productId: 'p', quantity: 1 }]);
  });

  it('requests the absolute hold target when two adds see the same available units', async () => {
    const kv = memoryKv();
    configureCartKv({
      ...kv,
      setNx: async (key, value) => {
        if (kv.data.has(key)) return false;
        kv.data.set(key, value);
        return true;
      },
    });
    let held = 0;
    const ensureBuyerHold = vi.fn(async (_store: string, _sku: string, _buyer: string, target: number) => {
      held = Math.max(held, target);
      return true;
    });
    const softReserveStock = vi.fn(async () => { held++; return true; });
    const deps = {
      getCartLineStock: async () => ({ available: 2, held: 0 }),
      softReserveStock,
      ensureBuyerHold,
    };
    const results = await Promise.allSettled([
      addItem('a', 's', 'p', 1, deps),
      addItem('a', 's', 'p', 1, deps),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({
      reason: { statusCode: 409, details: { code: 'CART_CHANGED' } },
    });
    expect((await getCart('a')).items[0]?.quantity).toBe(1);
    expect(held).toBe(1);
    expect(softReserveStock).not.toHaveBeenCalled();
    expect(ensureBuyerHold).toHaveBeenCalledTimes(2);
    await setItemQuantity('a', 'p', 2, deps);
    expect(ensureBuyerHold).toHaveBeenLastCalledWith('s', 'p', 'a', 2);
    expect(held).toBe(2);
  });

  it.each(['decrease', 'remove', 'clear', 'checkout'])('protects a reused hold after a delayed %s', async action => {
    const kv = memoryKv();
    configureCartKv(kv);
    await addItem('a', 's', 'p', 2);
    let held = 2;
    let version = 1;
    const releaseSoftStock = vi.fn(async (_store: string, lines: { quantity: number }[]) => {
      held -= lines[0]!.quantity;
      return true;
    });
    const deps = {
      ensureBuyerHold: async () => { version++; return true; },
      prepareBuyerHoldRelease: vi.fn(async (_store: string, lines: { quantity: number }[]) => {
        const expected = version;
        return async () => {
          if (expected !== version) return false;
          held -= lines[0]!.quantity;
          return true;
        };
      }),
      releaseSoftStock,
      createOrder: vi.fn().mockResolvedValue({ id: 'order-1', status: 'PLACED', totalPaisa: 4_500 }),
    };
    const quantity = action === 'decrease' ? 1 : 2;
    // Another replica sees the committed Redis change before this writer resumes.
    const reuse = async () => {
      configureCartKv(kv);
      await addItem('a', 's', 'p', quantity, deps);
    };
    configureCartKv({
      ...kv,
      set: async (key, value, ttl) => { await kv.set(key, value, ttl); await reuse(); },
      compareAndDelete: async (key, expected) => {
        if (!await kv.compareAndDelete!(key, expected)) return false;
        await reuse();
        return true;
      },
    });
    if (action === 'decrease') await setItemQuantity('a', 'p', 1, deps);
    if (action === 'remove') await removeItem('a', 'p', deps);
    if (action === 'clear') await clearCart('a', deps);
    if (action === 'checkout') await checkout('a', deps);
    expect((await getCart('a')).items[0]?.quantity).toBe(2);
    expect(held).toBe(2);
    expect(deps.prepareBuyerHoldRelease).toHaveBeenCalledWith('s', [{ productId: 'p', quantity }], 'a');
    expect(releaseSoftStock).not.toHaveBeenCalled();
  });

  it('leaves holds to expire if preparing a guarded release fails', async () => {
    await addItem('a', 's', 'p', 2);
    const releaseSoftStock = vi.fn();
    const prepareBuyerHoldRelease = vi.fn().mockRejectedValue(new Error('inventory unavailable'));
    await clearCart('a', { prepareBuyerHoldRelease, releaseSoftStock });
    expect((await getCart('a')).items).toEqual([]);
    expect(prepareBuyerHoldRelease).toHaveBeenCalledOnce();
    expect(releaseSoftStock).not.toHaveBeenCalled();
  });

  it('keeps the hold when the cart changes during order creation', async () => {
    await addItem('a', 's', 'p', 1);
    const release = vi.fn().mockResolvedValue(true);
    const createOrder = async () => {
      await addItem('a', 's', 'p', 1);
      return { id: 'order-1', status: 'PLACED', totalPaisa: 4_500 };
    };
    await checkout('a', { createOrder, prepareBuyerHoldRelease: async () => release, releaseSoftStock: release });
    expect((await getCart('a')).items[0]?.quantity).toBe(2);
    expect(release).not.toHaveBeenCalled();
  });

  it('fails before the write if the inventory transaction rejects the target or is unavailable', async () => {
    const ensureBuyerHold = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('DB offline'));
    const deps = { ensureBuyerHold, getCartLineStock: async () => ({ available: 1, held: 0 }) };
    await expect(addItem('a', 's', 'p', 1, deps)).rejects.toMatchObject({
      statusCode: 409, details: { code: 'CART_INSUFFICIENT_STOCK' },
    });
    await expect(addItem('a', 's', 'p', 1, deps)).rejects.toThrow('DB offline');
    expect((await getCart('a')).items).toEqual([]);
    await addItem('a', 's', 'p', 1, { ...deps, isFeatureEnabled: async key => key !== 'soft_stock_hold' });
    expect(ensureBuyerHold).toHaveBeenCalledTimes(2);
  });

  it('creates only on an absent key and never overwrites a concurrent edit or clear', async () => {
    const kv = memoryKv();
    const setNx = vi.fn(async (k: string, value: string, ttl: number) => {
      if (kv.data.has(k)) return false;
      await kv.set(k, value, ttl);
      return true;
    });
    const compareAndSet = vi.fn(async (k: string, expected: string, value: string, ttl: number) => {
      if (kv.data.get(k) !== expected) return false;
      await kv.set(k, value, ttl);
      return true;
    });
    configureCartKv({ ...kv, setNx, compareAndSet });
    await addItem('a', 's', 'p', 1);
    expect(setNx).toHaveBeenCalledWith('faltu:cart:a', expect.any(String), 604800);
    const original = kv.data.get('faltu:cart:a');
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    const conflict = { statusCode: 409, details: { code: 'CART_CHANGED' } };
    await expect(setItemQuantity('a', 'p', 2, {
      getCartLineStock: async () => {
        await addItem('a', 's', 'q', 1);
        return { available: 2, held: 0 };
      },
      releaseSoftStock,
    })).rejects.toMatchObject(conflict);
    expect(compareAndSet).toHaveBeenLastCalledWith('faltu:cart:a', original, expect.any(String), 604800);
    expect((await getCart('a')).items).toMatchObject([{ productId: 'p', quantity: 1 }, { productId: 'q' }]);
    await expect(trimCartToStock('a', {
      getAvailableForCart: async () => { kv.data.clear(); return {}; },
    })).rejects.toMatchObject(conflict);
    expect(kv.data.size).toBe(0);
    expect(releaseSoftStock).not.toHaveBeenCalled();
  });

  it('never releases a hold if a concurrent writer wins a remove or clear', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    await addItem('a', 's', 'p', 1);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    const release = vi.fn().mockResolvedValue(true);
    const deps = { releaseSoftStock, prepareBuyerHoldRelease: async () => release };
    configureCartKv({ ...kv, compareAndSet: async () => false, compareAndDelete: async () => false });
    const conflict = { statusCode: 409, details: { code: 'CART_CHANGED' } };
    await expect(removeItem('a', 'p', deps)).rejects.toMatchObject(conflict);
    await expect(clearCart('a', deps)).rejects.toMatchObject(conflict);
    expect(release).not.toHaveBeenCalled();
    expect(releaseSoftStock).not.toHaveBeenCalled();
    expect((await getCart('a')).items[0]?.quantity).toBe(1);
  });

  it('preserves all surviving customizations on a grocery trim', async () => {
    const customizations = [{ name: 'size', value: 'large' }];
    await replaceCart('a', 's', [
      { productId: 'p', quantity: 3, customizations },
      { productId: 'q', quantity: 1, customizations },
    ]);
    const result = await trimCartToStock('a', { getAvailableForCart: async () => ({ p: 2, q: 1 }) });
    expect(result.cart.items).toEqual([
      { productId: 'p', quantity: 2, customizations },
      { productId: 'q', quantity: 1, customizations },
    ]);
  });

  it('adds and merges quantities', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const c = await addItem('u1', storeId, productId, 2);
    expect(c.items).toHaveLength(1);
    expect(c.items[0]?.quantity).toBe(3);
    expect(c.storeId).toBe(storeId);
  });

  it('Stage 44: addItem rejects resulting qty above stock', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    const deps = {
      getAvailableForCart: async () => ({ [productId]: 2 }),
    };
    await addItem('u1', storeId, productId, 2, deps);
    await expect(addItem('u1', storeId, productId, 1, deps)).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CART_INSUFFICIENT_STOCK', available: 2, quantity: 3 },
    });
  });

  it('setItemQuantity sets absolute qty and 0 removes', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 2);
    let c = await setItemQuantity('u1', productId, 5);
    expect(c.items[0]?.quantity).toBe(5);
    c = await setItemQuantity('u1', productId, 0);
    expect(c.items).toHaveLength(0);
  });

  it('setItemQuantity 404 when product not in cart', async () => {
    await expect(
      setItemQuantity('u1', '33333333-3333-4333-8333-333333333333', 1),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('setItemQuantity rejects invalid qty', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    await expect(setItemQuantity('u1', productId, -1)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(setItemQuantity('u1', productId, 100)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('Stage 41: setItemQuantity rejects qty above available stock', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    await expect(
      setItemQuantity('u1', productId, 5, {
        getAvailableForCart: async () => ({ [productId]: 2 }),
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CART_INSUFFICIENT_STOCK', available: 2, quantity: 5 },
    });
    // at/under available ok
    const c = await setItemQuantity('u1', productId, 2, {
      getAvailableForCart: async () => ({ [productId]: 2 }),
    });
    expect(c.items[0]?.quantity).toBe(2);
    // qty 0 always ok
    const cleared = await setItemQuantity('u1', productId, 0, {
      getAvailableForCart: async () => ({ [productId]: 0 }),
    });
    expect(cleared.items).toHaveLength(0);
  });

  it('conditionally clears only the exact cart snapshot that was ordered', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const first = '33333333-3333-4333-8333-333333333333';
    const second = '33333333-3333-4333-8333-333333333334';
    const kv = memoryKv();
    configureCartKv(kv);
    await addItem('u1', storeId, first, 1);
    const orderedSnapshot = await getCart('u1');
    await addItem('u1', storeId, second, 1);

    expect(await clearCartIfUnchanged('u1', orderedSnapshot)).toBe(false);
    expect(await getCart('u1')).toMatchObject({
      storeId,
      items: [
        { productId: first, quantity: 1 },
        { productId: second, quantity: 1 },
      ],
    });

    const currentSnapshot = await getCart('u1');
    expect(await clearCartIfUnchanged('u1', currentSnapshot)).toBe(true);
    expect((await getCart('u1')).items).toHaveLength(0);
  });

  it('rejects a store switch without changing the existing cart', async () => {
    const s1 = '22222222-2222-4222-8222-222222222222';
    const s2 = '22222222-2222-4222-8222-222222222221';
    const p1 = '33333333-3333-4333-8333-333333333333';
    const p2 = '33333333-3333-4333-8333-333333333334';
    await addItem('u1', s1, p1, 1);

    await expect(addItem('u1', s2, p2, 1)).rejects.toMatchObject({
      statusCode: 409,
      details: {
        code: 'CART_STORE_MISMATCH',
        currentStoreId: s1,
        requestedStoreId: s2,
        currentItemCount: 1,
      },
    });
    expect(await getCart('u1')).toMatchObject({
      storeId: s1,
      items: [{ productId: p1, quantity: 1 }],
    });

    // Explicit buyer confirmation clears the old basket before adding.
    await clearCart('u1');
    const replacement = await addItem('u1', s2, p2, 1);
    expect(replacement).toMatchObject({
      storeId: s2,
      items: [{ productId: p2, quantity: 1 }],
    });
  });

  it('removes and clears', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    await removeItem('u1', productId);
    expect((await getCart('u1')).items).toHaveLength(0);
    await addItem('u1', storeId, productId, 1);
    await clearCart('u1');
    expect((await getCart('u1')).items).toHaveLength(0);
  });

  it('persists via CartKv', async () => {
    const kv = memoryKv();
    configureCartKv(kv);
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 2);
    expect(kv.data.size).toBe(1);
    // simulate new process memory empty but kv still has data
    _resetCartsForTests();
    configureCartKv(kv);
    const c = await getCart('u1');
    expect(c.items[0]?.quantity).toBe(2);
  });

  it('creates a buyer-bound, short-lived server quote without changing cart or creating an order', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const quoteOrderPricing = vi.fn(fakeOrderQuote());
    const softReserveStock = vi.fn();

    const quote = await quoteCheckout('u1', {
      quoteOrderPricing,
      checkoutQuoteKv: kv,
      softReserveStock,
      getAvailableForCart: async () => ({ [productId]: 5 }),
      getCityDeliveryFees: async () => ({
        deliveryFeePaisa: 300,
        freeDeliveryAbovePaisa: 10_000,
      }),
    }, {
      citySlug: 'patna',
      lat: 25.6,
      lng: 85.1,
      tipPaisa: 100,
      paymentMethod: 'PREPAID',
    });

    expect(quote.quoteId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(Date.parse(quote.expiresAt)).toBeGreaterThan(Date.now());
    expect(quote.storeId).toBe(storeId);
    expect(quote.itemCount).toBe(1);
    expect(quote.pricing).toMatchObject({
      subtotalPaisa: 4_500,
      appliedDeliveryFeePaisa: 300,
      tipPaisa: 100,
      totalPaisa: 4_900,
      lines: [{ productId, quantity: 1, unitPricePaisa: 4_500, lineTotalPaisa: 4_500 }],
    });
    expect(kv.ttls.get(`faltu:checkout:quote:${quote.quoteId}`)).toBe(120);
    expect(quoteOrderPricing).toHaveBeenCalledTimes(1);
    expect(softReserveStock).not.toHaveBeenCalled();
    expect((await getCart('u1')).items).toMatchObject([{ productId, quantity: 1 }]);
  });

  it('does not show a surge surcharge when the free-delivery threshold waives delivery', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const quoteOrderPricing = vi.fn(async (input: { deliveryFeePaisa?: number; freeDeliveryAbovePaisa?: number }) => {
      expect(input.deliveryFeePaisa).toBe(600); // ₹3 base + ₹3 surge
      expect(input.freeDeliveryAbovePaisa).toBe(4_500);
      return {
        items: [{ productId, quantity: 1, customizations: [], unitPricePaisa: 4_500 }],
        subtotalPaisa: 4_500,
        appliedDeliveryFeePaisa: 0,
        tipPaisa: 0,
        discountPaisa: 0,
        totalPaisa: 4_500,
        pricingFingerprint: 'free-delivery-threshold',
        resumeScheduledStore: false,
      };
    });
    const quote = await quoteCheckout('u1', {
      quoteOrderPricing,
      checkoutQuoteKv: checkoutQuoteKv(),
      getCityDeliveryFees: async () => ({
        deliveryFeePaisa: 300,
        freeDeliveryAbovePaisa: 4_500,
      }),
      getSurgeMultiplier: async () => 2,
    }, { citySlug: 'patna' });

    expect(quote.pricing).toMatchObject({
      deliveryFeePaisa: 300,
      appliedDeliveryFeePaisa: 0,
      freeDeliveryApplied: true,
      surgeMultiplier: 2,
      surgeFeePaisa: 0,
      totalPaisa: 4_500,
    });
  });

  it('creates the order only when the cart and current server price still match its quote', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const quoteOrderPricing = vi.fn(fakeOrderQuote());
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-quoted',
      status: 'CREATED',
      totalPaisa: 4_900,
      subtotalPaisa: 4_500,
      appliedDeliveryFeePaisa: 300,
      tipPaisa: 100,
      discountPaisa: 0,
    });
    const deps = {
      quoteOrderPricing,
      checkoutQuoteKv: kv,
      createOrder,
      claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim-1' })),
      releaseCheckoutOrder: vi.fn(async () => undefined),
      getCityDeliveryFees: async () => ({ deliveryFeePaisa: 300, freeDeliveryAbovePaisa: 10_000 }),
    };
    const opts = { citySlug: 'patna', lat: 25.6, lng: 85.1, tipPaisa: 100, paymentMethod: 'PREPAID' as const };
    const quote = await quoteCheckout('u1', deps, opts);
    const result = await checkout('u1', deps, { ...opts, quoteId: quote.quoteId });

    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
      buyerId: 'u1',
      storeId,
      items: [{ productId, quantity: 1 }],
    }), 'pricing-v1', {
      key: quote.quoteId,
      payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      claimId: 'claim-1',
    });
    expect(result.order.id).toBe('o-quoted');
    expect((await getCart('u1')).items).toHaveLength(0);
    expect(kv.data.has(`faltu:checkout:quote:${quote.quoteId}`)).toBe(false);
  });

  it('preserves items added by another session while an order is being created', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const first = '33333333-3333-4333-8333-333333333333';
    const second = '33333333-3333-4333-8333-333333333334';
    await addItem('u1', storeId, first, 1);
    const kv = checkoutQuoteKv();
    const createOrder = vi.fn(async () => {
      // Simulate another device adding an item after the final pre-order check.
      await addItem('u1', storeId, second, 1);
      return {
        id: 'o-concurrent-cart',
        status: 'CREATED',
        totalPaisa: 4_900,
        subtotalPaisa: 4_500,
        appliedDeliveryFeePaisa: 300,
        tipPaisa: 100,
        discountPaisa: 0,
      };
    });
    const deps = {
      quoteOrderPricing: vi.fn(fakeOrderQuote()),
      checkoutQuoteKv: kv,
      createOrder,
      claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim-1' })),
      releaseCheckoutOrder: vi.fn(async () => undefined),
      getCityDeliveryFees: async () => ({ deliveryFeePaisa: 300, freeDeliveryAbovePaisa: 10_000 }),
    };
    const opts = { citySlug: 'patna', tipPaisa: 100 };
    const quote = await quoteCheckout('u1', deps, opts);

    const result = await checkout('u1', deps, { ...opts, quoteId: quote.quoteId });
    expect(result.order.id).toBe('o-concurrent-cart');
    expect(result.cart.items).toMatchObject([
      { productId: first, quantity: 1 },
      { productId: second, quantity: 1 },
    ]);
    expect((await getCart('u1')).items).toHaveLength(2);
  });

  it('does not allow another buyer to consume or invalidate a checkout quote', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    await addItem('u2', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const deps = {
      quoteOrderPricing: vi.fn(fakeOrderQuote()),
      checkoutQuoteKv: kv,
      createOrder: vi.fn(),
    };
    const quote = await quoteCheckout('u1', deps, { citySlug: 'patna' });
    const key = `faltu:checkout:quote:${quote.quoteId}`;
    const original = kv.data.get(key);

    await expect(checkout('u2', deps, { citySlug: 'patna', quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_EXPIRED' },
    });
    expect(kv.data.get(key)).toBe(original);
    expect(deps.createOrder).not.toHaveBeenCalled();
  });

  it('rejects expired quotes before creating an order', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const createOrder = vi.fn();
    const deps = { quoteOrderPricing: vi.fn(fakeOrderQuote()), checkoutQuoteKv: kv, createOrder };
    const quote = await quoteCheckout('u1', deps, { citySlug: 'patna' });
    const key = `faltu:checkout:quote:${quote.quoteId}`;
    const saved = JSON.parse(kv.data.get(key)!);
    saved.quote.expiresAt = new Date(Date.now() - 1_000).toISOString();
    kv.data.set(key, JSON.stringify(saved));

    await expect(checkout('u1', deps, { citySlug: 'patna', quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_EXPIRED' },
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect(kv.data.has(key)).toBe(false);
    expect((await getCart('u1')).items).toHaveLength(1);
  });

  it('rejects a quote after cart contents change and creates no order', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    const secondProductId = '33333333-3333-4333-8333-333333333334';
    await addItem('u1', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const quoteOrderPricing = vi.fn(fakeOrderQuote());
    const createOrder = vi.fn();
    const deps = { quoteOrderPricing, checkoutQuoteKv: kv, createOrder };
    const quote = await quoteCheckout('u1', deps, { citySlug: 'patna' });
    await addItem('u1', storeId, secondProductId, 1);

    await expect(checkout('u1', deps, { citySlug: 'patna', quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_CHANGED' },
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect((await getCart('u1')).items).toHaveLength(2);
  });

  it('rejects a quote when catalogue pricing changes before order creation', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const kv = checkoutQuoteKv();
    const quoteOrderPricing = vi.fn()
      .mockImplementationOnce(fakeOrderQuote('pricing-v1', 4_900))
      .mockImplementationOnce(fakeOrderQuote('pricing-v2', 5_100));
    const createOrder = vi.fn();
    const deps = { quoteOrderPricing, checkoutQuoteKv: kv, createOrder };
    const opts = { citySlug: 'patna' };
    const quote = await quoteCheckout('u1', deps, opts);

    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_CHANGED' },
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('checkout creates order and clears', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 2);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o1',
      status: 'CREATED',
      totalPaisa: 9000,
      subtotalPaisa: 9000,
      appliedDeliveryFeePaisa: 0,
    });
    const result = await checkout('u1', { createOrder });
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerId: 'u1',
        tipPaisa: 0,
        storeId,
        items: [{ productId, quantity: 2 }],
        deliveryFeePaisa: 0,
        freeDeliveryAbovePaisa: 0,
        citySlug: 'gurgaon',
        discountPaisa: 0,
      }),
    );
    expect(result.order.id).toBe('o1');
    expect(result.pricing.citySlug).toBe('gurgaon');
    expect(result.pricing.appliedDeliveryFeePaisa).toBe(0);
    expect(result.pricing.tipPaisa).toBe(0);
    expect((await getCart('u1')).items).toHaveLength(0);
  });

  it('checkout forwards paymentMethod to createOrder (COD)', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'oCod',
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
    });
    await checkout('u1', { createOrder }, { paymentMethod: 'COD' });
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'COD' }),
    );
  });

  it('checkout forwards the dropoff coordinates to createOrder', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'oGeo',
      status: 'CREATED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
    });
    await checkout('u1', { createOrder }, { lat: 28.4595, lng: 77.0266 });
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ deliveryLat: 28.4595, deliveryLng: 77.0266 }),
    );
  });

  it('checkout passes city delivery fees', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o2',
      status: 'CREATED',
      totalPaisa: 7400,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 2900,
    });
    const getCityDeliveryFees = vi.fn().mockResolvedValue({
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19900,
    });
    const result = await checkout(
      'u1',
      { createOrder, getCityDeliveryFees },
      { citySlug: 'gurgaon' },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFeePaisa: 2900,
        freeDeliveryAbovePaisa: 19900,
        citySlug: 'gurgaon',
      }),
    );
    expect(result.pricing.deliveryFeePaisa).toBe(2900);
    expect(result.pricing.subtotalPaisa).toBe(4500);
    expect(result.pricing.appliedDeliveryFeePaisa).toBe(2900);
    expect(result.pricing.freeDeliveryApplied).toBe(false);
  });

  it('checkout applies surge multiplier to the delivery fee (fee itemization)', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o3',
      status: 'CREATED',
      totalPaisa: 7400,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 5220,
    });
    const getCityDeliveryFees = vi.fn().mockResolvedValue({
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19900,
    });
    const getSurgeMultiplier = vi.fn().mockResolvedValue(1.8);
    const result = await checkout(
      'u1',
      { createOrder, getCityDeliveryFees, getSurgeMultiplier },
      { citySlug: 'gurgaon' },
    );
    expect(getSurgeMultiplier).toHaveBeenCalled();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFeePaisa: 5220,
        surgeMultiplier: 1.8,
        surgeFeePaisa: 2320,
      }),
    );
    expect(result.pricing.deliveryFeePaisa).toBe(2900);
    expect(result.pricing.appliedDeliveryFeePaisa).toBe(5220);
  });

  it('checkout skips surge when fee is free (promo/free-delivery)', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o4',
      status: 'CREATED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
    });
    const getSurgeMultiplier = vi.fn().mockResolvedValue(1.8);
    const resolvePromo = vi.fn().mockResolvedValue({
      code: 'FREE',
      freeDelivery: true,
      discountPaisa: 0,
      discountPercent: 0,
      minSubtotalPaisa: 0,
    });
    await checkout(
      'u1',
      {
        createOrder,
        getSurgeMultiplier,
        resolvePromo,
        getCityDeliveryFees: undefined,
      },
      { citySlug: 'gurgaon', promoCode: 'FREE' },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFeePaisa: 0,
        surgeMultiplier: 1,
        surgeFeePaisa: 0,
      }),
    );
  });

  it('checkout rejects empty cart', async () => {
    await expect(checkout('u1', { createOrder: vi.fn() })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('evaluateCartStock detects shortfall (Stage 25)', () => {
    const r = evaluateCartStock(
      [
        { productId: 'p1', quantity: 3 },
        { productId: 'p2', quantity: 1 },
      ],
      { p1: 2, p2: 5 },
    );
    expect(r.ok).toBe(false);
    expect(r.lines.find((l) => l.productId === 'p1')?.ok).toBe(false);
    expect(r.lines.find((l) => l.productId === 'p2')?.ok).toBe(true);
  });

  it('checkout blocks when cart stock insufficient', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 5);
    const createOrder = vi.fn();
    await expect(
      checkout('u1', {
        createOrder,
        getAvailableForCart: async () => ({ [productId]: 2 }),
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CART_INSUFFICIENT_STOCK' },
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('Stage 46: checkout trimStock auto-trims then creates order', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 5);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-trim',
      status: 'CREATED',
      totalPaisa: 9000,
      subtotalPaisa: 9000,
      appliedDeliveryFeePaisa: 0,
    });
    const r = await checkout(
      'u1',
      {
        createOrder,
        getAvailableForCart: async () => ({ [productId]: 2 }),
      },
      { trimStock: true },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ productId, quantity: 2 }],
      }),
    );
    expect(r.pricing.stockTrimmed).toBe(1);
  });

  it('checkout allows when stock covers and flag can disable check', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 2);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-stock',
      status: 'CREATED',
      totalPaisa: 9000,
    });
    await checkout('u1', {
      createOrder,
      getAvailableForCart: async () => ({ [productId]: 10 }),
    });
    expect(createOrder).toHaveBeenCalled();

    await addItem('u1', storeId, productId, 1);
    createOrder.mockClear();
    await checkout(
      'u1',
      {
        createOrder,
        getAvailableForCart: async () => ({ [productId]: 0 }),
        isFeatureEnabled: async (k) => k !== 'cart_stock_check',
      },
    );
    expect(createOrder).toHaveBeenCalled();
  });

  it('checkCartStock returns line details', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 3);
    const r = await checkCartStock('u1', {
      getAvailableForCart: async () => ({ [productId]: 1 }),
    });
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toMatchObject({ quantity: 3, available: 1, ok: false });
  });

  it('trimCartToStock reduces qty and removes zero (Stage 26)', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const p1 = '33333333-3333-4333-8333-333333333333';
    const p2 = '33333333-3333-4333-8333-333333333334';
    await addItem('u1', storeId, p1, 5);
    await addItem('u1', storeId, p2, 2);
    const r = await trimCartToStock('u1', {
      getAvailableForCart: async () => ({ [p1]: 2, [p2]: 0 }),
    });
    expect(r.trimmed).toBe(2);
    expect(r.removed).toBe(1);
    expect(r.cart.items).toHaveLength(1);
    expect(r.cart.items[0]).toMatchObject({ productId: p1, quantity: 2 });
    expect(r.stock.ok).toBe(true);
  });

  it('trimCartToStock no-op when already ok', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const p1 = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, p1, 1);
    const r = await trimCartToStock('u1', {
      getAvailableForCart: async () => ({ [p1]: 10 }),
    });
    expect(r.trimmed).toBe(0);
    expect(r.cart.items[0]?.quantity).toBe(1);
  });

  it('reorderFromOrder fills cart from injected order lines', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    const getOrderLinesForReorder = vi.fn().mockResolvedValue({
      orderId: 'o-past',
      storeId,
      items: [{ productId, quantity: 2 }],
    });
    const result = await reorderFromOrder('u1', undefined, { getOrderLinesForReorder });
    expect(result.sourceOrderId).toBe('o-past');
    expect(result.cart.items).toEqual([{ productId, quantity: 2 }]);
    expect(result.cart.storeId).toBe(storeId);
    expect(getOrderLinesForReorder).toHaveBeenCalledWith({ buyerId: 'u1', orderId: undefined });
  });

  it('reorderFromOrder 404 when no order', async () => {
    await expect(
      reorderFromOrder('u1', undefined, {
        getOrderLinesForReorder: vi.fn().mockResolvedValue(null),
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('pickBestReorderCandidate prefers DELIVERED over newer non-successful', () => {
    const orders = [
      { orderId: 'o-newest', storeId: 's1', status: 'PENDING_PAYMENT', createdAt: new Date().toISOString(), items: [{ productId: 'p', quantity: 1 }] },
      { orderId: 'o-delivered', storeId: 's1', status: 'DELIVERED', createdAt: new Date(Date.now() - 86_400_000).toISOString(), items: [{ productId: 'p', quantity: 3 }] },
      { orderId: 'o-cancelled', storeId: 's1', status: 'CANCELLED', createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), items: [{ productId: 'p', quantity: 1 }] },
    ];
    expect(pickBestReorderCandidate(orders)?.orderId).toBe('o-delivered');
  });

  it('pickBestReorderCandidate returns null when no items anywhere', () => {
    expect(
      pickBestReorderCandidate([
        { orderId: 'a', storeId: 's1', status: 'DELIVERED', items: [] },
      ]),
    ).toBeNull();
  });

  it('reorderBest fills cart from picked candidate and reports it', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const listRecentOrdersForReorder = vi.fn().mockResolvedValue([
      {
        orderId: 'o-best',
        storeId,
        status: 'DELIVERED',
        createdAt: new Date().toISOString(),
        items: [{ productId: 'p1', quantity: 2 }],
      },
    ]);
    const r = await reorderBest('u1', { listRecentOrdersForReorder });
    expect(r.sourceOrderId).toBe('o-best');
    expect(r.candidate.status).toBe('DELIVERED');
    expect(r.cart.items).toEqual([{ productId: 'p1', quantity: 2 }]);
    expect(listRecentOrdersForReorder).toHaveBeenCalledWith('u1', 5);
  });

  it('reorderBest 404 when no candidate', async () => {
    await expect(
      reorderBest('u1', { listRecentOrdersForReorder: vi.fn().mockResolvedValue([]) }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('reorderBest honors injected LLM picker', async () => {
    const pickReorderCandidate = vi.fn().mockReturnValue({
      orderId: 'o-llm',
      storeId: 's1',
      status: 'SETTLED',
      items: [{ productId: 'p9', quantity: 1 }],
    });
    const r = await reorderBest('u1', {
      listRecentOrdersForReorder: vi.fn().mockResolvedValue([]),
      pickReorderCandidate,
    });
    expect(r.sourceOrderId).toBe('o-llm');
    expect(pickReorderCandidate).toHaveBeenCalled();
  });

  it('reorderFromOrder blocked when flag off', async () => {
    await expect(
      reorderFromOrder('u1', undefined, {
        isFeatureEnabled: async (k) => k !== 'reorder',
        getOrderLinesForReorder: vi.fn(),
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FEATURE_DISABLED', flag: 'reorder' },
    });
  });

  it('production quote derives the city from the persisted store when buyer omits it', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      await addItem('u1', storeId, '33333333-3333-4333-8333-333333333333', 1);
      const resolveStoreCity = vi.fn(async () => 'patna');
      const assertStoreCityMatches = vi.fn(async () => undefined);
      const assertCheckoutAllowed = vi.fn(async () => undefined);
      const getCityDeliveryFees = vi.fn(async () => ({
        deliveryFeePaisa: 2_900, freeDeliveryAbovePaisa: 19_900,
      }));
      const quoteOrderPricing = vi.fn(fakeOrderQuote());
      const quote = await quoteCheckout('u1', {
        resolveStoreCity,
        assertStoreCityMatches,
        assertCheckoutAllowed,
        getCityDeliveryFees,
        quoteOrderPricing,
        checkoutQuoteKv: checkoutQuoteKv(),
      }, { lat: 25.61, lng: 85.13, paymentMethod: 'COD' });

      expect(quote.quoteId).toBeTruthy();
      expect(resolveStoreCity).toHaveBeenCalledWith(storeId);
      expect(assertStoreCityMatches).toHaveBeenCalledWith(storeId, 'patna');
      expect(assertCheckoutAllowed).toHaveBeenCalledWith({
        citySlug: 'patna', storeId, lat: 25.61, lng: 85.13,
      });
      expect(quoteOrderPricing).toHaveBeenCalledWith(expect.objectContaining({
        citySlug: 'patna', storeId, deliveryFeePaisa: 2_900,
        deliveryLat: 25.61, deliveryLng: 85.13, paymentMethod: 'COD',
      }));
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('production direct cart checkout resolves omitted city without using Gurgaon fees', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      await addItem('u1', storeId, '33333333-3333-4333-8333-333333333333', 1);
      const createOrder = vi.fn(async () => ({
        id: 'test-order', status: 'PAYMENT_CONFIRMED', totalPaisa: 7_400,
        appliedDeliveryFeePaisa: 2_900, subtotalPaisa: 4_500, tipPaisa: 0,
      }));
      const assertStoreCityMatches = vi.fn(async () => undefined);
      const result = await checkout('u1', {
        createOrder,
        resolveStoreCity: vi.fn(async () => 'patna'),
        assertStoreCityMatches,
        assertCheckoutAllowed: vi.fn(async () => undefined),
        getCityDeliveryFees: vi.fn(async () => ({
          deliveryFeePaisa: 2_900, freeDeliveryAbovePaisa: 19_900,
        })),
      }, { lat: 25.61, lng: 85.13, paymentMethod: 'COD' });
      expect(assertStoreCityMatches).toHaveBeenCalledWith(storeId, 'patna');
      expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({
        citySlug: 'patna', deliveryFeePaisa: 2_900, paymentMethod: 'COD',
      }));
      expect(result.pricing.citySlug).toBe('patna');
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('quoted COD checkout keeps one canonical store city across quote and order creation', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      await addItem('u1', storeId, '33333333-3333-4333-8333-333333333333', 1);
      const resolveStoreCity = vi.fn(async () => 'patna');
      const assertStoreCityMatches = vi.fn(async () => undefined);
      const claimCheckoutOrder = vi.fn(async () => ({ claimed: true as const, claimId: 'claim-1' }));
      const createOrder = vi.fn(async () => ({
        id: 'placed-order', status: 'PAYMENT_CONFIRMED', totalPaisa: 4_900,
        appliedDeliveryFeePaisa: 300, subtotalPaisa: 4_500, tipPaisa: 100,
      }));
      const checkoutQuote = checkoutQuoteKv();
      const deps = {
        resolveStoreCity,
        assertStoreCityMatches,
        assertCheckoutAllowed: vi.fn(async () => undefined),
        getCityDeliveryFees: vi.fn(async () => ({
          deliveryFeePaisa: 300, freeDeliveryAbovePaisa: 19_900,
        })),
        quoteOrderPricing: fakeOrderQuote('same-quote-pricing'),
        checkoutQuoteKv: checkoutQuote,
        claimCheckoutOrder,
        createOrder,
      };
      const opts = { lat: 25.61, lng: 85.13, paymentMethod: 'COD' as const };
      const quote = await quoteCheckout('u1', deps, opts);
      const placed = await checkout('u1', deps, { ...opts, quoteId: quote.quoteId });

      expect(resolveStoreCity).toHaveBeenCalledTimes(2);
      expect(assertStoreCityMatches).toHaveBeenNthCalledWith(1, storeId, 'patna');
      expect(assertStoreCityMatches).toHaveBeenNthCalledWith(2, storeId, 'patna');
      expect(claimCheckoutOrder).toHaveBeenCalledWith(
        'u1', quote.quoteId, expect.stringMatching(/^[a-f0-9]{64}$/),
      );
      expect(createOrder).toHaveBeenCalledWith(
        expect.objectContaining({ citySlug: 'patna', paymentMethod: 'COD' }),
        'same-quote-pricing',
        expect.objectContaining({ key: quote.quoteId }),
      );
      expect(placed.pricing.citySlug).toBe('patna');
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('production rejects missing city resolver instead of selecting Gurgaon', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      await addItem('u1', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 1);
      const createOrder = vi.fn();
      const assertStoreCityMatches = vi.fn();
      await expect(checkout('u1', {
        createOrder,
        assertStoreCityMatches,
      }, { lat: 25.61, lng: 85.13, paymentMethod: 'COD' }))
        .rejects.toMatchObject({
          statusCode: 409,
          details: { code: 'STORE_CITY_GUARD_UNAVAILABLE' },
        });
      expect(assertStoreCityMatches).not.toHaveBeenCalled();
      expect(createOrder).not.toHaveBeenCalled();
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('production rejects an empty city resolver response before pricing or stock writes', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      await addItem('u1', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 1);
      const createOrder = vi.fn();
      const getCityDeliveryFees = vi.fn();
      await expect(checkout('u1', {
        createOrder,
        resolveStoreCity: vi.fn(async () => ' '),
        getCityDeliveryFees,
      }, { lat: 25.61, lng: 85.13, paymentMethod: 'COD' }))
        .rejects.toMatchObject({
          statusCode: 409,
          details: { code: 'STORE_CITY_NOT_CONFIGURED' },
        });
      expect(getCityDeliveryFees).not.toHaveBeenCalled();
      expect(createOrder).not.toHaveBeenCalled();
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('rejects missing delivery coordinates in production even with serviceability off', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      const productId = '33333333-3333-4333-8333-333333333333';
      await addItem('u1', storeId, productId, 1);
      const createOrder = vi.fn();
      await expect(checkout('u1', {
        createOrder,
        isFeatureEnabled: async () => false,
      }, { citySlug: 'gurgaon' })).rejects.toMatchObject({
        statusCode: 400,
        details: { code: 'PIN_REQUIRED' },
      });
      expect(createOrder).not.toHaveBeenCalled();
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('live checkout fails closed without serviceability injection before pricing or order mutation', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      const productId = '33333333-3333-4333-8333-333333333333';
      await addItem('u1', storeId, productId, 1);
      const createOrder = vi.fn();
      const assertStoreCityMatches = vi.fn().mockResolvedValue(undefined);
      const getCityDeliveryFees = vi.fn();
      await expect(checkout('u1', {
        createOrder,
        assertStoreCityMatches,
        getCityDeliveryFees,
        // A rollout flag must never disable live serviceability enforcement.
        isFeatureEnabled: async () => false,
      }, { citySlug: 'patna', lat: 25.6, lng: 85.1 })).rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'SERVICEABILITY_GUARD_UNAVAILABLE' },
      });
      expect(assertStoreCityMatches).toHaveBeenCalledWith(storeId, 'patna');
      expect(getCityDeliveryFees).not.toHaveBeenCalled();
      expect(createOrder).not.toHaveBeenCalled();
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('live checkout quote also refuses missing serviceability injection', async () => {
    const originalEnv = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      const storeId = '22222222-2222-4222-8222-222222222222';
      const productId = '33333333-3333-4333-8333-333333333333';
      await addItem('u1', storeId, productId, 1);
      const quoteOrderPricing = vi.fn();
      const assertStoreCityMatches = vi.fn().mockResolvedValue(undefined);
      await expect(quoteCheckout('u1', {
        quoteOrderPricing,
        checkoutQuoteKv: checkoutQuoteKv(),
        assertStoreCityMatches,
        isFeatureEnabled: async () => false,
      }, { citySlug: 'patna', lat: 25.6, lng: 85.1 })).rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'SERVICEABILITY_GUARD_UNAVAILABLE' },
      });
      expect(quoteOrderPricing).not.toHaveBeenCalled();
    } finally {
      if (originalEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalEnv;
    }
  });

  it('refuses another city\'s fee schedule for the selected store', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn();
    const getCityDeliveryFees = vi.fn();
    const assertStoreCityMatches = vi.fn().mockRejectedValue(new Error('STORE_CITY_MISMATCH'));
    await expect(checkout('u1', {
      createOrder,
      getCityDeliveryFees,
      assertStoreCityMatches,
    }, { citySlug: 'other-city' })).rejects.toThrow('STORE_CITY_MISMATCH');
    expect(assertStoreCityMatches).toHaveBeenCalledWith(storeId, 'other-city');
    expect(getCityDeliveryFees).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('refuses checkout rather than inventing free delivery when city pricing lookup fails', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn();
    await expect(checkout('u1', {
      createOrder,
      getCityDeliveryFees: async () => null,
    }, { citySlug: 'patna' })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CITY_PRICING_UNAVAILABLE', citySlug: 'patna' },
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('checkout skips fees when city_delivery_fees off', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o3',
      status: 'CREATED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
    });
    const getCityDeliveryFees = vi.fn().mockResolvedValue({
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19900,
    });
    await checkout(
      'u1',
      {
        createOrder,
        getCityDeliveryFees,
        isFeatureEnabled: async (k) => k !== 'city_delivery_fees',
      },
      { citySlug: 'gurgaon' },
    );
    expect(getCityDeliveryFees).not.toHaveBeenCalled();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ deliveryFeePaisa: 0 }),
    );
  });

  it('checkout calls assertCheckoutAllowed with city + pin', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o4',
      status: 'CREATED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
    });
    const assertCheckoutAllowed = vi.fn().mockResolvedValue(undefined);
    await checkout(
      'u1',
      { createOrder, assertCheckoutAllowed },
      { citySlug: 'gurgaon', lat: 28.46, lng: 77.03 },
    );
    expect(assertCheckoutAllowed).toHaveBeenCalledWith({
      citySlug: 'gurgaon',
      storeId,
      lat: 28.46,
      lng: 77.03,
    });
  });

  it('checkout uses saved pin when lat/lng omitted (Stage 28)', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    await setDeliveryPin('u1', { lat: 28.5, lng: 77.1, citySlug: 'gurgaon' });
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-pin',
      status: 'CREATED',
      totalPaisa: 4500,
    });
    const assertCheckoutAllowed = vi.fn().mockResolvedValue(undefined);
    const r = await checkout(
      'u1',
      { createOrder, assertCheckoutAllowed },
      { citySlug: 'gurgaon' }, // no lat/lng
    );
    expect(assertCheckoutAllowed).toHaveBeenCalledWith({
      citySlug: 'gurgaon',
      storeId,
      lat: 28.5,
      lng: 77.1,
    });
    expect(r.pricing.pinApplied).toBe(true);
    expect(r.pricing.lat).toBe(28.5);
    expect(r.pricing.lng).toBe(77.1);
  });

  it('checkout blocked when assertCheckoutAllowed throws', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn();
    await expect(
      checkout(
        'u1',
        {
          createOrder,
          assertCheckoutAllowed: async () => {
            throw Object.assign(new Error('closed'), {
              statusCode: 409,
              details: { code: 'STORE_CLOSED' },
            });
          },
        },
        { citySlug: 'gurgaon' },
      ),
    ).rejects.toMatchObject({ details: { code: 'STORE_CLOSED' } });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('checkout FREEDEL zeros delivery fee', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-promo',
      status: 'CREATED',
      totalPaisa: 4500,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 0,
      tipPaisa: 0,
      discountPaisa: 0,
      promoCode: 'FREEDEL',
    });
    const getCityDeliveryFees = vi.fn().mockResolvedValue({
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19900,
    });
    const resolvePromo = vi.fn().mockResolvedValue({
      code: 'FREEDEL',
      freeDelivery: true,
      discountPaisa: 0,
      minSubtotalPaisa: 0,
    });
    const result = await checkout(
      'u1',
      { createOrder, getCityDeliveryFees, resolvePromo },
      { citySlug: 'gurgaon', promoCode: 'FREEDEL' },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryFeePaisa: 0,
        promoCode: 'FREEDEL',
      }),
    );
    expect(result.pricing.promoCode).toBe('FREEDEL');
    expect(result.pricing.freeDeliveryApplied).toBe(true);
    expect(result.pricing.deliveryFeePaisa).toBe(2900);
  });

  it('checkout applies tipPaisa', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-tip',
      status: 'CREATED',
      totalPaisa: 7700,
      subtotalPaisa: 4500,
      appliedDeliveryFeePaisa: 2900,
      tipPaisa: 300,
    });
    const result = await checkout(
      'u1',
      { createOrder },
      { citySlug: 'gurgaon', tipPaisa: 300 },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ tipPaisa: 300 }),
    );
    expect(result.pricing.tipPaisa).toBe(300);
    expect(result.order.totalPaisa).toBe(7700);
  });

  it('checkout ignores tip when tips_enabled off', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-notip',
      status: 'CREATED',
      totalPaisa: 4500,
      tipPaisa: 0,
    });
    await checkout(
      'u1',
      {
        createOrder,
        isFeatureEnabled: async (k) => k !== 'tips_enabled',
      },
      { tipPaisa: 500 },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ tipPaisa: 0 }),
    );
  });

  it('checkout skips assert when serviceability_enforcement off', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o5',
      status: 'CREATED',
      totalPaisa: 4500,
    });
    const assertCheckoutAllowed = vi.fn().mockRejectedValue(new Error('should not run'));
    await checkout(
      'u1',
      {
        createOrder,
        assertCheckoutAllowed,
        isFeatureEnabled: async (k) => k !== 'serviceability_enforcement',
      },
      { citySlug: 'gurgaon', lat: 19, lng: 72 },
    );
    expect(assertCheckoutAllowed).not.toHaveBeenCalled();
    expect(createOrder).toHaveBeenCalled();
  });
});

describe('favorites (Stage 19)', () => {
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';
  const productId2 = '33333333-3333-4333-8333-333333333334';

  beforeEach(() => {
    _resetFavoritesForTests();
    _resetCartsForTests();
  });

  it('adds, lists, and removes favorites', async () => {
    let list = await addFavorite('u1', storeId, productId);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.productId).toBe(productId);
    list = await addFavorite('u1', storeId, productId2);
    expect(list.items).toHaveLength(2);
    // most recent first
    expect(list.items[0]?.productId).toBe(productId2);
    list = await removeFavorite('u1', productId);
    expect(list.items.map((i) => i.productId)).toEqual([productId2]);
    list = await listFavorites('u1');
    expect(list.items).toHaveLength(1);
  });

  it('Stage 36: listFavoritesWithNames attaches product names', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const list = await listFavoritesWithNames('u1', async (ids) => {
      const out: Record<string, string> = {};
      for (const id of ids) {
        if (id === productId) out[id] = 'Milk 1L';
        if (id === productId2) out[id] = 'Eggs 6pk';
      }
      return out;
    });
    expect(list.items).toHaveLength(2);
    expect(list.items.find((i) => i.productId === productId)?.name).toBe('Milk 1L');
    expect(list.items.find((i) => i.productId === productId2)?.name).toBe('Eggs 6pk');
  });

  it('idempotent re-add moves to front', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const list = await addFavorite('u1', storeId, productId);
    expect(list.items).toHaveLength(2);
    expect(list.items[0]?.productId).toBe(productId);
  });

  it('persists via KV', async () => {
    const kv = memoryKv();
    configureFavoritesKv(kv);
    await addFavorite('u1', storeId, productId);
    expect(kv.data.has('faltu:favorites:u1')).toBe(true);
    _resetFavoritesForTests();
    configureFavoritesKv(kv);
    const list = await listFavorites('u1');
    expect(list.items[0]?.productId).toBe(productId);
  });

  it('caps at MAX_FAVORITES', async () => {
    for (let i = 0; i < MAX_FAVORITES + 5; i++) {
      const pid = `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`;
      await addFavorite('u1', storeId, pid);
    }
    const list = await listFavorites('u1');
    expect(list.items).toHaveLength(MAX_FAVORITES);
  });

  it('favoritesToCart adds all for store (Stage 23)', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const r = await favoritesToCart('u1');
    expect(r.added).toBe(2);
    expect(r.storeId).toBe(storeId);
    expect(r.cart.items).toHaveLength(2);
    expect(r.skipped).toBe(0);
    expect(r.cleared).toBe(0);
  });

  it('favoritesToCart single productId', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const r = await favoritesToCart('u1', productId);
    expect(r.added).toBe(1);
    expect(r.cart.items).toHaveLength(1);
    expect(r.cart.items[0]?.productId).toBe(productId);
  });

  it('Stage 42: favoritesToCart clear empties list', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const r = await favoritesToCart('u1', { clear: true });
    expect(r.added).toBe(2);
    expect(r.cleared).toBe(2);
    expect((await listFavorites('u1')).items).toHaveLength(0);
  });

  it('Stage 42: clear single productId only removes that favorite', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const r = await favoritesToCart('u1', { productId, clear: true });
    expect(r.added).toBe(1);
    expect(r.cleared).toBe(1);
    const left = await listFavorites('u1');
    expect(left.items.map((i) => i.productId)).toEqual([productId2]);
  });

  it('Stage 47: listFavorites filters by storeId', async () => {
    const storeB = '22222222-2222-4222-8222-222222222221';
    const pB = '33333333-3333-4333-8333-333333333335';
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeB, pB);
    const all = await listFavorites('u1');
    expect(all.items).toHaveLength(2);
    const onlyB = await listFavorites('u1', { storeId: storeB });
    expect(onlyB.items).toHaveLength(1);
    expect(onlyB.items[0]?.productId).toBe(pB);
  });

  it('Stage 61: listFavorites limit', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const limited = await listFavorites('u1', { limit: 1 });
    expect(limited.items).toHaveLength(1);
  });

  it('Stage 69: listFavorites offset', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const all = await listFavorites('u1');
    const page = await listFavorites('u1', { offset: 1, limit: 10 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.productId).toBe(all.items[1]?.productId);
  });

  it('Stage 45: favoritesToCart storeId picks store bucket', async () => {
    const storeB = '22222222-2222-4222-8222-222222222221';
    const pB = '33333333-3333-4333-8333-333333333335';
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeB, pB);
    const r = await favoritesToCart('u1', { storeId: storeB });
    expect(r.storeId).toBe(storeB);
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.cart.items[0]?.productId).toBe(pB);
    await expect(favoritesToCart('u1', { storeId: '22222222-2222-4222-8222-222222222299' })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'FAVORITES_STORE_EMPTY' },
    });
  });

  it('Stage 48: favoritesToCart quantity merges qty > 1', async () => {
    await addFavorite('u1', storeId, productId);
    const r = await favoritesToCart('u1', { productId, quantity: 3 });
    expect(r.added).toBe(1);
    expect(r.cart.items[0]?.quantity).toBe(3);
  });

  it('Stage 50: setItemQuantities bulk updates', async () => {
    await addItem('u1', storeId, productId, 1);
    await addItem('u1', storeId, productId2, 1);
    const c = await setItemQuantities('u1', [
      { productId, quantity: 4 },
      { productId: productId2, quantity: 0 },
      { productId: '33333333-3333-4333-8333-333333333399', quantity: 9 }, // skip missing
    ]);
    expect(c.items).toHaveLength(1);
    expect(c.items[0]).toMatchObject({ productId, quantity: 4 });
  });

  it('favoritesToCart empty / missing', async () => {
    await expect(favoritesToCart('u1')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'EMPTY_FAVORITES' },
    });
    await addFavorite('u1', storeId, productId);
    await expect(
      favoritesToCart('u1', '33333333-3333-4333-8333-333333333399'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('clearFavorites removes all (Stage 30)', async () => {
    await addFavorite('u1', storeId, productId);
    await addFavorite('u1', storeId, productId2);
    const r = await clearFavorites('u1');
    expect(r.cleared).toBe(2);
    expect(r.items).toHaveLength(0);
    expect((await listFavorites('u1')).items).toHaveLength(0);
  });
});

describe('delivery pin (Stage 27–28)', () => {
  beforeEach(() => {
    _resetPinsForTests();
    _resetCartsForTests();
  });

  it('set get clear pin', async () => {
    expect(await getDeliveryPin('u1')).toBeNull();
    const p = await setDeliveryPin('u1', { lat: 28.46, lng: 77.03, citySlug: 'gurgaon' });
    expect(p.lat).toBe(28.46);
    expect(p.citySlug).toBe('gurgaon');
    expect(p.label).toBeNull();
    expect(await getDeliveryPin('u1')).toMatchObject({ lat: 28.46, lng: 77.03 });
    await clearDeliveryPin('u1');
    expect(await getDeliveryPin('u1')).toBeNull();
  });

  it('Stage 49: pin label stored', async () => {
    const p = await setDeliveryPin('u1', {
      lat: 28.46,
      lng: 77.03,
      citySlug: 'gurgaon',
      label: '  Home — Sector 29  ',
    });
    expect(p.label).toBe('Home — Sector 29');
    expect((await getDeliveryPin('u1'))?.label).toBe('Home — Sector 29');
    await expect(
      setDeliveryPin('u1', { lat: 28, lng: 77, label: 'x'.repeat(241) }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects out of range lat', async () => {
    await expect(setDeliveryPin('u1', { lat: 100, lng: 0 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('persists via KV', async () => {
    const kv = memoryKv();
    configurePinKv(kv);
    await setDeliveryPin('u1', {
      lat: 12.9,
      lng: 77.6,
      citySlug: 'bengaluru',
      label: 'Office',
    });
    expect(kv.data.has('faltu:buyer:pin:u1')).toBe(true);
    _resetPinsForTests();
    configurePinKv(kv);
    const p = await getDeliveryPin('u1');
    expect(p?.citySlug).toBe('bengaluru');
    expect(p?.label).toBe('Office');
  });
});

describe('address book (Stage 54)', () => {
  beforeEach(() => {
    _resetPinBookForTests();
    _resetPinsForTests();
  });

  it('add list remove and use address', async () => {
    let book = await addAddress('u1', {
      lat: 28.46,
      lng: 77.03,
      citySlug: 'gurgaon',
      label: 'Home',
    });
    expect(book.items).toHaveLength(1);
    expect(book.items[0]?.label).toBe('Home');
    book = await addAddress('u1', { lat: 12.9, lng: 77.6, citySlug: 'bengaluru', label: 'Office' });
    expect(book.items).toHaveLength(2);
    const officeId = book.items.find((i) => i.label === 'Office')!.id;
    const used = await useAddress('u1', officeId);
    expect(used.pin.citySlug).toBe('bengaluru');
    expect(used.pin.label).toBe('Office');
    expect(await getDeliveryPin('u1')).toMatchObject({ citySlug: 'bengaluru', label: 'Office' });
    book = await removeAddress('u1', officeId);
    expect(book.items).toHaveLength(1);
  });

  it('caps at MAX_SAVED_ADDRESSES', async () => {
    for (let i = 0; i < MAX_SAVED_ADDRESSES; i++) {
      await addAddress('u1', { lat: 28 + i * 0.01, lng: 77, label: `A${i}` });
    }
    await expect(addAddress('u1', { lat: 1, lng: 1, label: 'overflow' })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ADDRESS_BOOK_FULL' },
    });
  });

  it('Stage 57: update address label/coords', async () => {
    const book = await addAddress('u1', {
      lat: 28.46,
      lng: 77.03,
      citySlug: 'gurgaon',
      label: 'Home',
    });
    const id = book.items[0]!.id;
    const updated = await updateAddress('u1', id, { label: 'Home 2', lat: 28.47 });
    expect(updated.items[0]?.label).toBe('Home 2');
    expect(updated.items[0]?.lat).toBe(28.47);
    expect(updated.items[0]?.lng).toBe(77.03);
  });

  it('Stage 68: clearAddresses empties book', async () => {
    await addAddress('u1', { lat: 1, lng: 1, label: 'A' });
    await addAddress('u1', { lat: 2, lng: 2, label: 'B' });
    const cleared = await clearAddresses('u1');
    expect(cleared.items).toHaveLength(0);
    expect((await listAddresses('u1')).items).toHaveLength(0);
  });
});

describe('replaceCart', () => {
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    _resetCartsForTests();
  });

  it('replaces entire cart contents', async () => {
    await addItem('u1', storeId, productId, 3);
    const c = await replaceCart('u1', storeId, [
      { productId: 'aaaa', quantity: 1 },
      { productId: 'bbbb', quantity: 2 },
    ]);
    expect(c.items).toHaveLength(2);
    expect(c.storeId).toBe(storeId);
    expect(c.items.find((i) => i.productId === 'aaaa')?.quantity).toBe(1);
    expect(c.items.find((i) => i.productId === 'bbbb')?.quantity).toBe(2);
    expect(c.items.find((i) => i.productId === productId)).toBeUndefined();
  });

  it('empty items clears cart', async () => {
    await addItem('u1', storeId, productId, 1);
    const c = await replaceCart('u1', storeId, []);
    expect(c.items).toHaveLength(0);
  });

  it('switches store on replace', async () => {
    await addItem('u1', storeId, productId, 1);
    const s2 = '22222222-2222-4222-8222-222222222221';
    const c = await replaceCart('u1', s2, [{ productId: 'xxxx', quantity: 5 }]);
    expect(c.storeId).toBe(s2);
    expect(c.items).toHaveLength(1);
  });
});

describe('soft stock hold', () => {
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    _resetCartsForTests();
  });

  it('addItem reserves stock before mutating cart', async () => {
    const softReserveStock = vi.fn().mockResolvedValue(true);
    await addItem('u1', storeId, productId, 2, { softReserveStock });
    expect(softReserveStock).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }], 'u1');
  });

  it('addItem throws when soft hold fails (stock vanished)', async () => {
    const softReserveStock = vi.fn().mockResolvedValue(false);
    await expect(
      addItem('u1', storeId, productId, 1, { softReserveStock }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CART_INSUFFICIENT_STOCK' },
    });
  });

  it('addItem does not swap stores silently — releases no holds, cart unchanged', async () => {
    const s2 = '22222222-2222-4222-8222-222222222221';
    await addItem('u1', storeId, productId, 1);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    const softReserveStock = vi.fn().mockResolvedValue(true);
    // Store-switch guard (CART_STORE_MISMATCH): buyer must clear explicitly.
    await expect(
      addItem('u1', s2, productId, 2, { softReserveStock, releaseSoftStock }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CART_STORE_MISMATCH' },
    });
    expect(releaseSoftStock).not.toHaveBeenCalled();
    expect((await getCart('u1')).storeId).toBe(storeId);
  });

  it('addItem soft hold skipped when feature flag off', async () => {
    const softReserveStock = vi.fn().mockResolvedValue(true);
    await addItem('u1', storeId, productId, 1, {
      softReserveStock,
      isFeatureEnabled: async (k) => k !== 'soft_stock_hold',
    });
    expect(softReserveStock).not.toHaveBeenCalled();
  });

  it('removeItem releases soft hold', async () => {
    await addItem('u1', storeId, productId, 3);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    await removeItem('u1', productId, { releaseSoftStock });
    expect(releaseSoftStock).toHaveBeenCalledWith(storeId, [{ productId, quantity: 3 }], 'u1');
  });

  it('removeItem best-effort: releaseSoftStock failure swallowed', async () => {
    await addItem('u1', storeId, productId, 1);
    const releaseSoftStock = vi.fn().mockRejectedValue(new Error('redis down'));
    const c = await removeItem('u1', productId, { releaseSoftStock });
    expect(c.items).toHaveLength(0);
  });

  it('setItemQuantity releases delta on decrease', async () => {
    await addItem('u1', storeId, productId, 5);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    await setItemQuantity('u1', productId, 2, { releaseSoftStock });
    expect(releaseSoftStock).toHaveBeenCalledWith(storeId, [{ productId, quantity: 3 }], 'u1');
  });

  it('setItemQuantity no release when quantity increases', async () => {
    await addItem('u1', storeId, productId, 1);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    await setItemQuantity('u1', productId, 5, { releaseSoftStock });
    expect(releaseSoftStock).not.toHaveBeenCalled();
  });

  it('clearCart releases all soft holds', async () => {
    await addItem('u1', storeId, productId, 2);
    const releaseSoftStock = vi.fn().mockResolvedValue(true);
    await clearCart('u1', { releaseSoftStock });
    expect(releaseSoftStock).toHaveBeenCalledWith(storeId, [{ productId, quantity: 2 }], 'u1');
  });

  it('clearCart best-effort: releaseSoftStock failure swallowed', async () => {
    await addItem('u1', storeId, productId, 1);
    const releaseSoftStock = vi.fn().mockRejectedValue(new Error('down'));
    const c = await clearCart('u1', { releaseSoftStock });
    expect(c.items).toHaveLength(0);
  });
});

describe('setItemQuantities validation', () => {
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    _resetCartsForTests();
  });

  it('rejects empty array', async () => {
    await expect(setItemQuantities('u1', [])).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects > 50 items', async () => {
    const items = Array.from({ length: 51 }, (_, i) => ({
      productId: `p${String(i).padStart(3, '0')}`,
      quantity: 1,
    }));
    await expect(setItemQuantities('u1', items)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects invalid quantity in batch', async () => {
    await addItem('u1', storeId, productId, 1);
    await expect(
      setItemQuantities('u1', [{ productId, quantity: -1 }]),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('skips items not in cart (no error)', async () => {
    await addItem('u1', storeId, productId, 1);
    const c = await setItemQuantities('u1', [
      { productId, quantity: 3 },
      { productId: 'nonexistent', quantity: 1 },
    ]);
    expect(c.items).toHaveLength(1);
    expect(c.items[0]?.quantity).toBe(3);
  });
});

describe('checkout promo edge cases', () => {
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';

  beforeEach(() => {
    _resetCartsForTests();
  });

  it('checkout rejects promo below minSubtotal', async () => {
    await addItem('u1', storeId, productId, 1); // 4500 paisa
    const resolvePromo = vi.fn().mockResolvedValue({
      code: 'BIG',
      freeDelivery: false,
      discountPaisa: 500,
      minSubtotalPaisa: 10_000,
    });
    const createOrder = vi.fn().mockImplementation((input) => {
      if (input.promoMinSubtotalPaisa && input.promoMinSubtotalPaisa > 4500) {
        throw Object.assign(new Error('min subtotal not met'), {
          statusCode: 409,
          details: { code: 'PROMO_MIN_SUBTOTAL', minSubtotalPaisa: input.promoMinSubtotalPaisa },
        });
      }
      return Promise.resolve({ id: 'o1', status: 'CREATED', totalPaisa: 4500 });
    });
    await expect(
      checkout('u1', { createOrder, resolvePromo }, { promoCode: 'BIG' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PROMO_MIN_SUBTOTAL' },
    });
  });

  it('checkout accepts promo meeting minSubtotal', async () => {
    await addItem('u1', storeId, productId, 3); // 3 × 4500 = 13500
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-promo-ok',
      status: 'CREATED',
      totalPaisa: 13_000,
      subtotalPaisa: 13_500,
      appliedDeliveryFeePaisa: 0,
      discountPaisa: 500,
    });
    const resolvePromo = vi.fn().mockResolvedValue({
      code: 'BIG',
      freeDelivery: false,
      discountPaisa: 500,
      minSubtotalPaisa: 10_000,
    });
    const r = await checkout(
      'u1',
      { createOrder, resolvePromo },
      { promoCode: 'BIG' },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ discountPaisa: 500, promoCode: 'BIG' }),
    );
    expect(r.pricing.discountPaisa).toBe(500);
  });

  it('checkout passes deliveryNote and deliveryNoteCode', async () => {
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-note',
      status: 'CREATED',
      totalPaisa: 4500,
    });
    await checkout(
      'u1',
      { createOrder },
      { deliveryNote: 'Leave at door', deliveryNoteCode: 'LEAVE_AT_DOOR' },
    );
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryNote: 'Leave at door',
        deliveryNoteCode: 'LEAVE_AT_DOOR',
      }),
    );
  });

  it('checkout defaults citySlug to gurgaon when omitted', async () => {
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-default',
      status: 'CREATED',
      totalPaisa: 4500,
    });
    await checkout('u1', { createOrder });
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ citySlug: 'gurgaon' }),
    );
  });
});

describe('durable order claims (checkout quote idempotency)', () => {
  beforeEach(() => {
    _resetCartsForTests();
  });
  const storeId = '22222222-2222-4222-8222-222222222222';
  const productId = '33333333-3333-4333-8333-333333333333';
  const opts = { citySlug: 'patna', lat: 25.6, lng: 85.1, tipPaisa: 100, paymentMethod: 'PREPAID' as const };
  const committedOrder = {
    id: 'o-durable-crash',
    status: 'CREATED',
    totalPaisa: 4_900,
    deliveryFeePaisa: 300,
    surgeMultiplier: 1,
    surgeFeePaisa: 0,
  };
  const baseDeps = () => ({
    quoteOrderPricing: vi.fn(fakeOrderQuote()),
    checkoutQuoteKv: checkoutQuoteKv(),
    getCityDeliveryFees: async () => ({ deliveryFeePaisa: 300, freeDeliveryAbovePaisa: 10_000 }),
  });

  it('passes the buyer/quote payload into atomic order insertion without a separate commit', async () => {
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn().mockResolvedValue({
      id: 'o-durable-1',
      status: 'CREATED',
      totalPaisa: 4_900,
      subtotalPaisa: 4_500,
      appliedDeliveryFeePaisa: 300,
      tipPaisa: 100,
      discountPaisa: 0,
    });
    const deps = {
      ...baseDeps(),
      createOrder,
      claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim-1' })),
      commitCheckoutOrder: vi.fn(async () => undefined),
      releaseCheckoutOrder: vi.fn(async () => undefined),
    };
    const quote = await quoteCheckout('u1', deps, opts);
    await checkout('u1', deps, { ...opts, quoteId: quote.quoteId });
    expect(createOrder).toHaveBeenCalledWith(expect.objectContaining({ buyerId: 'u1' }), 'pricing-v1', {
      key: quote.quoteId,
      payloadHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      claimId: 'claim-1',
    });
    expect(deps.commitCheckoutOrder).not.toHaveBeenCalled();
    expect(deps.releaseCheckoutOrder).not.toHaveBeenCalled();
  });

  it('replays the committed order after a crash instead of creating a duplicate', async () => {
    await addItem('u1', storeId, productId, 1);
    const deps = {
      ...baseDeps(),
      // Quote already TTL'd out (checkoutQuoteKv empty) — recovery relies on
      // the durable claim, which is the entire point of this test.
      createOrder: vi.fn().mockResolvedValue(committedOrder),
      claimCheckoutOrder: vi.fn(async () => ({
        claimed: false,
        orderId: committedOrder.id,
        payloadHashMismatch: false,
      })),
      recoverCheckoutOrder: vi.fn(async () => committedOrder),
      commitCheckoutOrder: vi.fn(async () => undefined),
      releaseCheckoutOrder: vi.fn(async () => undefined),
    };
    const result = await checkout('u1', deps, { ...opts, quoteId: 'q-crash' });
    expect(result.order.id).toBe('o-durable-crash');
    expect(result.order.totalPaisa).toBe(4_900);
    // Phase 4: recovery must preserve the buyer-facing pricing breakdown —
    // never zero out tip/discount/promo on replay.
    expect(result.pricing.tipPaisa).toBe(100);
    expect(result.pricing.discountPaisa).toBe(0);
    expect(deps.createOrder).not.toHaveBeenCalled();
  });

  it('preserves durable claim after an ambiguous order-insert error for safe replay', async () => {
    await addItem('u1', storeId, productId, 1);
    const deps = {
      ...baseDeps(),
      createOrder: vi.fn().mockRejectedValue(new Error('insufficient stock')),
      claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim-1' })),
      commitCheckoutOrder: vi.fn(async () => undefined),
      releaseCheckoutOrder: vi.fn(async () => undefined),
    };
    const quote = await quoteCheckout('u1', deps, opts);
    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toThrow('insufficient stock');
    expect(deps.releaseCheckoutOrder).not.toHaveBeenCalled();
    expect(deps.commitCheckoutOrder).not.toHaveBeenCalled();
  });

  it('rejects reuse of an already committed quote with a different cart or location intent', async () => {
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn();
    const deps = {
      ...baseDeps(),
      createOrder,
      claimCheckoutOrder: vi.fn(async () => ({
        claimed: false, orderId: committedOrder.id, payloadHashMismatch: true,
      })),
      recoverCheckoutOrder: vi.fn(async () => committedOrder),
    };
    const quote = await quoteCheckout('u1', deps, opts);
    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_QUOTE_USED' },
    });
    expect(deps.recoverCheckoutOrder).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
    expect((await getCart('u1')).items).toHaveLength(1);
  });

  it('fails closed when quoted checkout has no durable claim adapter', async () => {
    await addItem('u1', storeId, productId, 1);
    const createOrder = vi.fn();
    const deps = { ...baseDeps(), createOrder };
    const quote = await quoteCheckout('u1', deps, opts);
    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_IDEMPOTENCY_UNAVAILABLE' },
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect((await getCart('u1')).items).toHaveLength(1);
  });

  it('returns an existing order reference instead of EMPTY_CART after a cleared-cart retry', async () => {
    // A previous request committed and cleared the basket before its response
    // reached the buyer. The lookup must be read-only; never create an order.
    const createOrder = vi.fn();
    const lookupCommittedCheckoutOrder = vi.fn(async () => committedOrder.id);
    const deps = { ...baseDeps(), createOrder, lookupCommittedCheckoutOrder };
    await expect(checkout('u1', deps, { ...opts, quoteId: 'q-already-committed' }))
      .rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'CHECKOUT_ALREADY_PLACED', orderId: committedOrder.id },
      });
    expect(lookupCommittedCheckoutOrder).toHaveBeenCalledWith('u1', 'q-already-committed');
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('keeps EMPTY_CART when a read-only recovery probe finds no prior order', async () => {
    const createOrder = vi.fn();
    const lookupCommittedCheckoutOrder = vi.fn(async () => null);
    const deps = { ...baseDeps(), createOrder, lookupCommittedCheckoutOrder };
    await expect(checkout('u1', deps, { ...opts, quoteId: 'never-created' }))
      .rejects.toMatchObject({ details: { code: 'EMPTY_CART' } });
    expect(lookupCommittedCheckoutOrder).toHaveBeenCalledOnce();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('a concurrent checkout on the same quote gets 409 IN FLIGHT and creates no order', async () => {
    await addItem('u1', storeId, productId, 1);
    const deps = {
      ...baseDeps(),
      createOrder: vi.fn(),
      claimCheckoutOrder: vi.fn(async () => {
        // Real seam behaviour: claimCheckoutOrder throws when the quote is
        // claimed by an in-flight sibling request with no committed order.
        throw Object.assign(new Error('Checkout already in progress'), {
          statusCode: 409,
          details: { code: 'CHECKOUT_IN_FLIGHT' },
        });
      }),
      commitCheckoutOrder: vi.fn(async () => undefined),
      releaseCheckoutOrder: vi.fn(async () => undefined),
    };
    const quote = await quoteCheckout('u1', deps, opts);
    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'CHECKOUT_IN_FLIGHT' },
    });
    expect(deps.createOrder).not.toHaveBeenCalled();
    expect(deps.commitCheckoutOrder).not.toHaveBeenCalled();
    expect(deps.releaseCheckoutOrder).not.toHaveBeenCalled();
  });

  it('releases the durable claim when the cart changed after the quote snapshot', async () => {
    await addItem('u1', storeId, productId, 1);
    const deps = {
      ...baseDeps(),
      createOrder: vi.fn(),
      claimCheckoutOrder: vi.fn(async () => ({ claimed: true, claimId: 'claim-1' })),
      commitCheckoutOrder: vi.fn(async () => undefined),
      releaseCheckoutOrder: vi.fn(async () => undefined),
    };
    const quote = await quoteCheckout('u1', deps, opts);
    // Second device adds a new line after the quote snapshot.
    await addItem('u1', storeId, '33333333-3333-4333-8333-333333333334', 1);
    await expect(checkout('u1', deps, { ...opts, quoteId: quote.quoteId })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(deps.releaseCheckoutOrder).toHaveBeenCalledWith('u1', quote.quoteId, 'claim-1');
    expect(deps.createOrder).not.toHaveBeenCalled();
  });
});
