import React from 'react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { ApiError } from '@faltu/api-client';
import { CartProvider, useCart, type CartContextValue } from './CartProvider';
import { pendingIntentKeyForBuyer, pendingOrderKeyForBuyer } from '../utils/buyerIdentity';

const ctx = vi.hoisted(() => ({
  id: null as string | null, token: '', disk: new Map<string, string>(), failStore: false,
  secrets: new Map<string, string>(), stall: '' as string,
  api: { searchCatalog: vi.fn(), getCart: vi.fn(), getOrder: vi.fn(), checkoutCart: vi.fn(), createPaymentCheckout: vi.fn() },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => ctx.secrets.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { ctx.secrets.set(k, v); },
  deleteItemAsync: async (k: string) => { ctx.secrets.delete(k); },
}));
vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: vi.fn() }) } }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ token: ctx.token }) }));
vi.mock('./SecureAuthProvider', () => ({ useBuyerId: () => ctx.id }));
vi.mock('../infrastructure/apiClient', () => ({ getApiClient: () => ctx.api }));
vi.mock('../observability/logger', () => ({ logEvent: vi.fn() }));
vi.mock('../infrastructure/cartQueue', () => ({
  replayCartQueue: async () => {}, cartQueueLength: async () => 0,
  enqueueCartOp: vi.fn(), isRetryableCartError: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => ctx.disk.get(k) ?? null,
  setItem: async (k: string, v: string) => {
    if (ctx.stall === 'intent' && k.endsWith(':intent')) return new Promise<void>(() => {});
    ctx.disk.set(k, v);
  },
  setMany: async (o: Record<string, string>) => {
    if (ctx.stall === 'pointer') return new Promise<void>(() => {});
    if (ctx.failStore) throw new Error('simulated storage failure');
    for (const [k, v] of Object.entries(o)) ctx.disk.set(k, v);
  },
  removeItem: async (k: string) => { ctx.disk.delete(k); },
  removeMany: async (ks: string[]) => { for (const k of ks) ctx.disk.delete(k); },
} }));

let cart: CartContextValue;
function ReadCart() { cart = useCart(); return null; }
const tree = () => <CartProvider><ReadCart /></CartProvider>;
async function mount() {
  const view = render(tree());
  await act(async () => {});
  return view;
}
const opts = { quoteId: 'same-quote', paymentMethod: 'COD' } as const;
const key = pendingIntentKeyForBuyer('fixture-buyer');
const pending = pendingOrderKeyForBuyer('fixture-buyer');
function persist() {
  ctx.disk.set(key, JSON.stringify({ quoteId: opts.quoteId, options: opts, createdAt: Date.now() }));
}
const committed = '7e2da941-9563-4e18-a312-d8f9cf07a19f';
const placed = () => new ApiError(409, 'CONFLICT', 'Already placed', {
  code: 'CHECKOUT_ALREADY_PLACED', orderId: committed,
});
beforeEach(() => {
  ctx.disk.clear();
  ctx.secrets.clear();
  ctx.stall = '';
  ctx.failStore = false;
  ctx.id = 'fixture-buyer';
  ctx.token = 'opaque-session-a';
  ctx.api.getCart.mockReset().mockResolvedValue({ storeId: 'local', items: [] });
  ctx.api.getOrder.mockReset().mockResolvedValue({ id: committed, status: 'CREATED', paymentMethod: 'COD' });
  ctx.api.checkoutCart.mockReset().mockResolvedValue({ order: { id: committed, totalPaisa: 12000, status: 'CREATED' } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('preserves missing prices for held products while accepting a real zero', async () => {
  ctx.api.getCart.mockResolvedValue({
    storeId: 'local',
    items: [{ productId: 'held', quantity: 1 }, { productId: 'free', quantity: 1 }],
  });
  ctx.api.searchCatalog.mockResolvedValue({
    products: [{ id: 'free', storeId: 'local', pricePaisa: 0 }],
  });
  await mount();
  expect(cart.cart?.items.map(line => line.unitPricePaisa)).toEqual([undefined, 0]);
  expect(ctx.api.searchCatalog).toHaveBeenCalledTimes(1);
});

it('hydrates and places one order under a verified opaque session', async () => {
  await mount();
  expect(cart.hydrated).toBe(true);
  expect(cart.cart?.storeId).toBe('local');
  await act(async () => { await cart.checkout(opts); });
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(ctx.disk.get(pending)).toBe(committed);
  expect(ctx.disk.has(key)).toBe(false);
});

it('waits for the verified identity even if the access credential contains a subject', async () => {
  ctx.id = null;
  ctx.token = 'unused.eyJzdWIiOiJmaXh0dXJlLWJ1eWVyIn0.untrusted';
  persist();
  const view = await mount();
  expect(ctx.api.getCart).not.toHaveBeenCalled();
  expect(ctx.api.checkoutCart).not.toHaveBeenCalled();
  ctx.id = 'fixture-buyer';
  await act(async () => { view.rerender(tree()); });
  expect(cart.hydrated).toBe(true);
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
});

it.each([
  [409, 'CHECKOUT_IN_FLIGHT'], [409, 'CHECKOUT_QUOTE_USED'], [408, 'TIMEOUT'],
  [429, 'RATE_LIMIT'], [503, 'UNAVAILABLE'], [401, 'UNAUTHORIZED'],
] as const)('preserves an uncertain startup result for %i %s', async (status, code) => {
  persist();
  ctx.api.checkoutCart.mockRejectedValueOnce(new ApiError(status, 'ERROR', 'wait', { code }));
  await mount();
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(ctx.disk.has(key)).toBe(true);
  expect(cart.checkoutState.phase).toBe('UNKNOWN');
});

it.each(['success', 'already placed'])('keeps the intent on startup when the %s pointer write fails', async (result) => {
  persist();
  ctx.failStore = true;
  if (result === 'already placed') ctx.api.checkoutCart.mockRejectedValueOnce(placed());
  await mount();
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(cart.pendingOrderId).toBe(committed);
  expect(ctx.disk.has(key)).toBe(true);
  cleanup();
  ctx.failStore = false;
  ctx.api.checkoutCart.mockRejectedValueOnce(placed());
  await mount();
  expect(ctx.disk.get(pending)).toBe(committed);
  expect(ctx.disk.get(pending + ':quote')).toBe(opts.quoteId);
  expect(ctx.disk.has(key)).toBe(false);
  expect(ctx.api.createPaymentCheckout).not.toHaveBeenCalled();
});

it('retains the intent when an already-placed response cannot be saved during checkout', async () => {
  await mount();
  ctx.failStore = true;
  ctx.api.checkoutCart.mockRejectedValueOnce(placed());
  await act(async () => { await expect(cart.checkout(opts)).rejects.toMatchObject({ status: 409 }); });
  expect(ctx.disk.has(key)).toBe(true);
  expect(cart.pendingOrderId).toBe(committed);
});

it.each(['CANCELLED', 'REFUNDED', 'FAILED_DELIVERY'])('routes a matching %s order to tracking, never cash success', async (status) => {
  await mount();
  ctx.api.checkoutCart.mockRejectedValueOnce(placed());
  await act(async () => { await expect(cart.checkout(opts)).rejects.toMatchObject({ status: 409 }); });
  ctx.api.getOrder.mockResolvedValueOnce({ id: committed, status, paymentMethod: 'COD' });
  await act(async () => {
    await expect(cart.checkout(opts)).rejects.toMatchObject({
      status: 409, code: 'CONFLICT', details: { code: 'CHECKOUT_ALREADY_PLACED', orderId: committed },
    });
  });
  expect(cart.checkoutState.phase).not.toBe('SUCCESS');
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(ctx.api.createPaymentCheckout).not.toHaveBeenCalled();
});

it('routes a terminal order returned by a replayed checkout directly to tracking', async () => {
  await mount();
  ctx.api.checkoutCart.mockResolvedValueOnce({ order: { id: committed, status: 'CANCELLED', totalPaisa: 12000 } });
  await act(async () => {
    await expect(cart.checkout(opts)).rejects.toMatchObject({
      details: { code: 'CHECKOUT_ALREADY_PLACED', orderId: committed },
    });
  });
  expect(ctx.disk.get(pending)).toBe(committed);
  expect(cart.checkoutState.phase).not.toBe('SUCCESS');
});

it.each(['NOT_SERVICEABLE', 'STORE_CLOSED'])('permits a corrected quote after a definitive %s rejection', async (code) => {
  await mount();
  ctx.api.checkoutCart.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'Delivery unavailable', { code }));
  await act(async () => { await expect(cart.checkout(opts)).rejects.toMatchObject({ details: { code } }); });
  expect(ctx.disk.has(key)).toBe(false);
  await act(async () => { await cart.checkout({ ...opts, quoteId: 'corrected-quote' }); });
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(2);
});

it('rejects a definitive stock error without a stale replay on restart', async () => {
  await mount();
  ctx.api.checkoutCart.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'Stock', { code: 'CART_INSUFFICIENT_STOCK' }));
  await act(async () => { await expect(cart.checkout(opts)).rejects.toThrow('Stock'); });
  expect(ctx.disk.has(key)).toBe(false);
  cleanup();
  await mount();
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
});

it('settles at the deadline even if the transport ignores abort and a new quote appears', async () => {
  await mount();
  vi.useFakeTimers();
  ctx.api.checkoutCart.mockImplementation(() => new Promise(() => {}));
  let settled = false;
  await act(async () => {
    void cart.checkout(opts).then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(31_000);
  });
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(ctx.api.checkoutCart.mock.calls[0]?.[0].signal.aborted).toBe(true);
  expect(settled).toBe(true);
  expect(cart.checkoutState.phase).toBe('UNKNOWN');
  await act(async () => { await expect(cart.checkout({ ...opts, quoteId: 'different' })).rejects.toThrow(); });
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
  expect(JSON.parse(ctx.disk.get(key)!).quoteId).toBe(opts.quoteId);
});

it('retires stale completions on account switch and keeps recovery scoped to the first buyer', async () => {
  const view = await mount();
  let resolve!: (value: unknown) => void;
  ctx.api.checkoutCart.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  let request!: Promise<unknown>;
  await act(async () => { request = cart.checkout(opts).catch((e: unknown) => e); });
  expect(ctx.disk.has(key)).toBe(true);
  ctx.id = 'buyer-b';
  ctx.token = 'opaque-session-b';
  await act(async () => { view.rerender(tree()); });
  await act(async () => {
    resolve({ order: { id: committed, totalPaisa: 1000, status: 'CREATED' } });
    expect(await request).toBeInstanceOf(Error);
  });
  expect(cart.pendingOrderId).toBeNull();
  expect(cart.checkoutState.phase).toBe('IDLE');
  expect(ctx.disk.has(key)).toBe(true);
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
});

it.each(['CHECKOUT_COORDINATION_UNAVAILABLE', 'ORDER_CREATION_CLAIM_LOST', 'CHECKOUT_RECOVERY_UNAVAILABLE', 'UNKNOWN_NEW_CONFLICT'])(
  'keeps the original quote when the backend returns %s', async (code) => {
    persist();
    ctx.api.checkoutCart.mockRejectedValueOnce(new ApiError(409, 'CONFLICT', 'Review Orders', { code }));
    await mount();
    expect(ctx.disk.has(key)).toBe(true);
    expect(cart.checkoutState.phase).toBe('UNKNOWN');
  },
);

it.each([{}, { id: 'unrelated', status: 'DELIVERED' }, { id: committed, status: 'UNKNOWN' }])(
  'keeps the pointer on incomplete or mismatched status %j', async (response) => {
    ctx.disk.set(pending, committed);
    ctx.disk.set(pending + ':quote', opts.quoteId);
    ctx.api.getOrder.mockResolvedValueOnce(response);
    await mount();
    expect(cart.checkoutState).toMatchObject({ orderId: committed, phase: 'UNKNOWN' });
    expect(ctx.disk.get(pending)).toBe(committed);
    expect(ctx.api.checkoutCart).not.toHaveBeenCalled();
  },
);

it('an old known order does not conceal a newer interrupted quote', async () => {
  ctx.disk.set(pending, 'older-order');
  ctx.disk.set(pending + ':quote', 'older-quote');
  persist();
  ctx.api.checkoutCart.mockRejectedValueOnce(placed());
  await mount();
  expect(ctx.disk.get(pending)).toBe(committed);
  expect(ctx.disk.get(pending + ':quote')).toBe(opts.quoteId);
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
});

it('does not auto-place a corrupt intent or permanently lock out an explicit new checkout', async () => {
  ctx.disk.set(key, '{');
  await mount();
  expect(ctx.api.checkoutCart).not.toHaveBeenCalled();
  expect(cart.checkoutState.phase).toBe('UNKNOWN');
  await act(async () => { await cart.checkout(opts); });
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(1);
});

it('does not dispatch or store an intent for a disabled tender', async () => {
  vi.stubGlobal('__DEV__', false);
  await mount();
  await act(async () => { await expect(cart.checkout({ ...opts, paymentMethod: 'PREPAID' })).rejects.toThrow(/unavailable/); });
  expect(ctx.disk.has(key)).toBe(false);
  expect(ctx.api.checkoutCart).not.toHaveBeenCalled();
});

it.each(['intent', 'pointer'])('releases the UI lock on stalled %s storage', async (stall) => {
  await mount();
  vi.useFakeTimers();
  ctx.stall = stall;
  let settled = false;
  await act(async () => {
    void cart.checkout(opts).then(() => { settled = true; }, () => { settled = true; });
    await vi.advanceTimersByTimeAsync(31_000);
  });
  expect(settled).toBe(true);
  expect(ctx.api.checkoutCart).toHaveBeenCalledTimes(stall === 'intent' ? 0 : 1);
  expect(cart.checkoutState.phase).toBe(stall === 'pointer' ? 'SUCCESS' : 'UNKNOWN');
  if (stall === 'pointer') expect(ctx.disk.has(key)).toBe(true);
});

it('keeps location and instructions out of plain storage and recovers the original options', async () => {
  const privateOpts = { ...opts, lat: 26.12345, lng: 84.12345, deliveryNote: 'blue gate', cookingInstructions: 'mild' };
  ctx.api.checkoutCart.mockRejectedValueOnce(new ApiError(409, 'CHECKOUT_IN_FLIGHT', 'wait'));
  await mount();
  await act(async () => { await expect(cart.checkout(privateOpts)).rejects.toMatchObject({ status: 409 }); });
  expect(ctx.disk.get(key)).not.toMatch(/26.12345|84.12345|blue gate|mild/);
  cleanup();
  await mount();
  expect(ctx.api.checkoutCart).toHaveBeenLastCalledWith(expect.objectContaining(privateOpts));
  expect(ctx.disk.has(key)).toBe(false);
  expect(ctx.secrets.size).toBe(0);
});
