import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import type { Cart, Order } from '@faltu/api-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from '../hooks/useAuth';
import { logEvent } from '../observability/logger';
import { enqueueCartOp, peekNextCartOp, acknowledgeNextCartOp } from '../infrastructure/cartQueue';
import { replayCartQueue } from '../infrastructure/replayCartQueue';
import { jwtSubject } from '../infrastructure/jwtSubject';
import { runCheckoutCart } from '../domain/checkout';
import RazorpayCheckout from 'react-native-razorpay';
import type { CheckoutOptions } from '../domain/checkout';

// Persisted buyer state must be partitioned by authenticated subject.
const cartCacheKey = (buyerId: string) => `faltu_cart_cache:${buyerId}`;
const pendingOrderKey = (buyerId: string) => `faltu_pending_order:${buyerId}`;

// PG-22: time-to-cart-add SLO — captured once, logged on first cart addition
let _firstCartAddLogged = false;
const _appStartTime = Date.now();

function isNetworkError(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e).toLowerCase();
  const retryableHttp = /\\bhttp\\s+(408|429|500|502|503|504)\\b/.test(msg);
  return retryableHttp || msg.includes('network') || msg.includes('fetch')
    || msg.includes('econnrefused') || msg.includes('timeout') || msg.includes('aborted');
}

export type CheckoutPhase =
  | 'IDLE'
  | 'CHECKING_OUT'
  | 'PAYMENT_PENDING'
  | 'CONFIRMING'
  | 'SUCCESS'
  | 'FAILED'
  | 'UNKNOWN';

export interface CheckoutState {
  phase: CheckoutPhase;
  orderId: string | null;
  error: string | null;
}

export interface CartContextValue {
  cart: Cart | null;
  cartCount: number;
  cartItems: Record<string, number>;
  cartSubtotalPaisa: number;
  pendingOrderId: string | null;
  checkoutState: CheckoutState;
  /** Set when the last cart fetch failed — lets screens show error, not "empty". */
  loadError: string;
  /** Cache read finished — screens may leave the skeleton. */
  hydrated: boolean;
  /** A cart fetch is in flight (initial load or pull-to-refresh). */
  loading: boolean;
  loadCart: () => Promise<void>;
  addToCart: (
    storeId: string,
    productId: string,
    customizations?: { name: string; value: string; pricePaisa?: number }[],
  ) => Promise<void>;
  setQty: (productId: string, next: number) => Promise<void>;
  adjustQty: (productId: string, delta: number) => Promise<void>;
  removeFromCart: (productId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  reorder: (orderId?: string) => Promise<void>;
  checkout: (opts: CheckoutOptions) => Promise<Order>;
}

const CartCtx = createContext<CartContextValue | null>(null);

const IDLE: CheckoutState = { phase: 'IDLE', orderId: null, error: null };

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [checkoutState, setCheckoutState] = useState<CheckoutState>(IDLE);
  const [loadError, setLoadError] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(false);
  const { token } = useAuth();
  const buyerId = useMemo(() => jwtSubject(token), [token]);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const api = getApiClient();

  // G7: AbortController for checkout — released on completion or unmount
  const checkoutAbortRef = useRef<AbortController | null>(null);

  // Offline cart queue replay. One-at-a-time replay preserves dependencies;
  // the next op is not removed until its request succeeds or is terminally rejected.
  const replayingRef = useRef(false);
  const replayRequestedRef = useRef(false);
  const replayQueueRef = useRef<() => Promise<void>>(async () => {});
  const replayQueue = useCallback(async () => {
    // Never replay while signed out or when the session does not contain a
    // valid UUID buyer subject. The queue key itself is buyer-scoped.
    if (!token || !buyerId) return;
    if (replayingRef.current) {
      // An account switch can request the new buyer's queue while the prior
      // buyer's in-flight request is settling. Replay that buyer immediately
      // after the current pass releases the lock.
      replayRequestedRef.current = true;
      return;
    }
    replayingRef.current = true;
    try {
      await replayCartQueue(
        api,
        {
          peekNextCartOp: () => peekNextCartOp(buyerId),
          acknowledgeNextCartOp: (op) => acknowledgeNextCartOp(buyerId, op),
        },
        {
          onCart: setCart,
          onError: setLoadError,
          isNetworkError,
          isCurrentBuyer: () => jwtSubject(tokenRef.current) === buyerId,
        },
      );
    } catch (error) {
      if (jwtSubject(tokenRef.current) !== buyerId) return;
      const message = error instanceof Error ? error.message : String(error);
      setLoadError(message);
      logEvent('cart.queue_replay_error', { error: message });
    } finally {
      replayingRef.current = false;
      if (replayRequestedRef.current) {
        replayRequestedRef.current = false;
        void replayQueueRef.current();
      }
    }
  }, [api, buyerId, token]);
  replayQueueRef.current = replayQueue;

  // Retry pending mutations when the app returns to the foreground and
  // periodically while it remains open. This needs no extra network SDK.
  useEffect(() => {
    void replayQueue();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void replayQueue();
    });
    const interval = setInterval(() => { void replayQueue(); }, 30_000);
    return () => {
      appState.remove();
      clearInterval(interval);
    };
  }, [replayQueue]);

  // In-flight mutation guards — prevent double-fire on rapid tap
  const addToCartInFlight = useRef<Set<string>>(new Set());
  const removeFromCartInFlight = useRef<Set<string>>(new Set());
  const clearCartInFlight = useRef<Set<string>>(new Set());
  const checkoutRef = useRef<boolean>(false);

  const cartCount = (cart?.items ?? []).reduce((s, i) => s + i.quantity, 0);
  // Priced add-ons ride on the line (order-side fold) — per-portion extra.
  const cartSubtotalPaisa = (cart?.items ?? []).reduce(
    (s, i) =>
      s +
      ((i.unitPricePaisa ?? 0) + (i.customizations ?? []).reduce((m, c) => m + Math.round(c.pricePaisa ?? 0), 0)) *
        i.quantity,
    0,
  );
  const cartItems: Record<string, number> = {};
  for (const item of cart?.items ?? []) {
    cartItems[String(item.productId)] = item.quantity;
  }

  // AD-04: stale-response guard
  const loadCartReqId = useRef(0);
  const loadCart = useCallback(async () => {
    const reqId = ++loadCartReqId.current;
    setLoading(true);
    try {
      const c = await api.getCart();
      if (reqId === loadCartReqId.current && jwtSubject(tokenRef.current) === buyerId) {
        setCart(c);
        setLoadError('');
        // P2-07: persist only under the authenticated buyer's cache key.
        if (buyerId) {
          try { await AsyncStorage.setItem(cartCacheKey(buyerId), JSON.stringify(c)); } catch { /* non-fatal */ }
        }
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('cart.load_error', { error: msg });
      // Keep whatever cart we already show: a failed refresh must not wipe it
      if (reqId === loadCartReqId.current && jwtSubject(tokenRef.current) === buyerId) setLoadError(msg);
    } finally {
      if (reqId === loadCartReqId.current) setLoading(false);
    }
  }, [api, buyerId]);

  // Hydrate only the currently authenticated buyer's cache and pending order.
  // Switching account IDs clears the previous account from the visible state
  // before the new buyer's cache is loaded.
  useEffect(() => {
    let live = true;
    loadCartReqId.current += 1; // invalidate any prior buyer's in-flight response
    setCart(null);
    setPendingOrderId(null);
    setCheckoutState(IDLE);
    setLoadError('');
    setLoading(false);
    setHydrated(false);

    const hydrate = async () => {
      if (!buyerId) {
        if (live) setHydrated(true);
        return;
      }

      const cacheKey = cartCacheKey(buyerId);
      const pendingKey = pendingOrderKey(buyerId);
      const isCurrentBuyer = () => live && jwtSubject(tokenRef.current) === buyerId;

      try {
        const cached = await AsyncStorage.getItem(cacheKey);
        if (isCurrentBuyer() && cached) {
          try {
            setCart(JSON.parse(cached) as Cart);
          } catch {
            await AsyncStorage.removeItem(cacheKey).catch(() => {});
          }
        }
      } catch {
        // Cache is best-effort; the server remains authoritative.
      }
      if (!isCurrentBuyer()) return;
      setHydrated(true);

      if (buyerId) {
        await loadCart();
        if (!isCurrentBuyer()) return;

        // G2: recover pending checkout only from this buyer's own record.
        void AsyncStorage.getItem(pendingKey).then((orderId) => {
          if (!orderId || !isCurrentBuyer()) return;
          void api.getOrder(orderId).then((order) => {
            if (!isCurrentBuyer()) return;
            if (order.status === 'PENDING_PAYMENT') {
              setPendingOrderId(orderId);
              setCheckoutState({ phase: 'SUCCESS', orderId, error: null });
            } else {
              void AsyncStorage.removeItem(pendingKey);
            }
          }).catch(() => {
            if (isCurrentBuyer()) void AsyncStorage.removeItem(pendingKey);
          });
        });
      }
    };

    void hydrate();
    return () => {
      live = false;
      loadCartReqId.current += 1;
    };
  }, [buyerId, loadCart, api]);

  // Cart lines are thin ({productId, quantity}); price them from the store's
  // catalog (once per store) so cartSubtotalPaisa is real on every screen —
  // otherwise sticky bars render "1 item ₹0". Presence check, not truthiness:
  // a priced-at-0 line must not refetch forever.
  const priceTables = useRef<Record<string, Record<string, number>>>({});
  const priceHydrating = useRef<string | null>(null);
  useEffect(() => {
    const c = cart;
    if (!c || c.items.length === 0) return;
    if (c.items.every((i) => i.unitPricePaisa != null)) return;
    const storeId = String(c.storeId ?? '');
    if (!storeId || priceHydrating.current === storeId) return;
    const stamp = (table: Record<string, number>) =>
      setCart((cur) =>
        cur && String(cur.storeId ?? '') === storeId
          ? {
              ...cur,
              items: cur.items.map((i) =>
                i.unitPricePaisa != null ? i : { ...i, unitPricePaisa: table[String(i.productId)] ?? 0 },
              ),
            }
          : cur,
      );
    const table = priceTables.current[storeId];
    if (table) {
      stamp(table);
      return;
    }
    priceHydrating.current = storeId;
    api
      .searchCatalog(storeId, {})
      .then((r) => {
        const t: Record<string, number> = {};
        for (const p of r.products ?? []) t[String(p.id)] = p.pricePaisa ?? 0;
        priceTables.current[storeId] = t;
        stamp(t);
      })
      .catch(() => {
        // thin lines stay — screens fall back to their own catalog merge
      })
      .finally(() => {
        priceHydrating.current = null;
      });
  }, [cart, api]);

  const addToCart = useCallback(async (
    storeId: string,
    productId: string,
    customizations?: { name: string; value: string; pricePaisa?: number }[],
  ) => {
    const actionKey = `${buyerId ?? 'guest'}:${productId}`;
    if (addToCartInFlight.current.has(actionKey)) return;
    addToCartInFlight.current.add(actionKey);
    const mutationId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const c = await api.addCartItem(storeId, productId, 1, customizations, mutationId);
      if (jwtSubject(tokenRef.current) !== buyerId) return;
      setCart(c);
      if (!_firstCartAddLogged) {
        _firstCartAddLogged = true;
        const durationMs = Date.now() - _appStartTime;
        logEvent('app.time_to_cart_add', { durationMs });
      }
      logEvent('cart.add', { productId, storeId, cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0) });
    } catch (e) {
      // Offline: queue for replay
      if (isNetworkError(e)) {
        if (!buyerId) {
          setLoadError('Sign in to keep cart changes while offline.');
          throw e;
        }
        await enqueueCartOp(buyerId, { type: 'add', storeId, productId, quantity: 1, customizations, idempotencyKey: mutationId });
        if (jwtSubject(tokenRef.current) !== buyerId) return;
        logEvent('cart.add_offline', { productId, storeId });
        // Optimistic local update
        setCart((prev) => {
          if (!prev) return prev;
          const items = [...prev.items];
          const idx = items.findIndex((i) => String(i.productId) === productId);
          if (idx >= 0) {
            items[idx] = { ...items[idx], quantity: items[idx].quantity + 1 };
          } else {
            items.push({ productId, quantity: 1, customizations });
          }
          return { ...prev, items };
        });
        return;
      }
      throw e;
    } finally {
      addToCartInFlight.current.delete(actionKey);
    }
  }, [api, buyerId]);

  /**
   * Quantity changes are optimistic and coalesced: every tap updates the cart
   * immediately (badge + bill follow), and only the newest target for a
   * product is sent — a tap while a request is in flight is replayed after it
   * finishes instead of being dropped by the old in-flight guard.
   */
  const qtyTarget = useRef<Record<string, number>>({});
  const qtyRunner = useRef<Record<string, Promise<void>>>({});

  const applyQtyLocal = useCallback((productId: string, quantity: number) => {
    setCart((prev) => {
      if (!prev) return prev;
      const items = prev.items
        .map((i) => (String(i.productId) === productId ? { ...i, quantity } : i))
        .filter((i) => i.quantity > 0);
      return { ...prev, items };
    });
  }, []);

  const runQty = useCallback(async (productId: string): Promise<void> => {
    const targetKey = `${buyerId ?? 'guest'}:${productId}`;
    let attempted = 0;
    try {
      for (;;) {
        if (buyerId && jwtSubject(tokenRef.current) !== buyerId) {
          const pending = qtyTarget.current[targetKey];
          delete qtyTarget.current[targetKey];
          if (typeof pending === 'number') {
            await enqueueCartOp(buyerId, { type: 'setQty', productId, quantity: pending });
          }
          return;
        }
        if (!(targetKey in qtyTarget.current)) break;
        attempted = qtyTarget.current[targetKey];
        delete qtyTarget.current[targetKey];
        const c = await api.setCartItemQuantity(productId, attempted);
        // One event per server mutation, not per tap (rapid taps coalesce).
        logEvent('cart.qty_change', {
          productId,
          quantity: attempted,
          cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0),
        });
        // A newer tap arrived while we were waiting — keep the optimistic view
        if (jwtSubject(tokenRef.current) === buyerId && !(targetKey in qtyTarget.current)) setCart(c);
      }
    } catch (e) {
      if (isNetworkError(e)) {
        const pending = qtyTarget.current[targetKey] ?? attempted;
        delete qtyTarget.current[targetKey];
        if (!buyerId) {
          if (jwtSubject(tokenRef.current) === null) {
            setLoadError('Sign in to keep cart changes while offline.');
            setCart(null);
          }
          return;
        }
        await enqueueCartOp(buyerId, { type: 'setQty', productId, quantity: pending });
        return;
      }
      if (jwtSubject(tokenRef.current) !== buyerId) return;
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('cart.qty_error', { productId, error: msg });
      // Drop any queued targets for this product — the mutation failed, so
      // retrying stale targets would just re-fail (e.g. stock cap).
      delete qtyTarget.current[targetKey];
      setLoadError(msg);
      // Restore a server-consistent quantity (failed update must not linger).
      try {
        const fresh = await api.getCart();
        if (jwtSubject(tokenRef.current) === buyerId) setCart(fresh);
      } catch {
        // keep last known; loadError already surfaces the failure
      }
      throw e;
    } finally {
      delete qtyRunner.current[targetKey];
      if (targetKey in qtyTarget.current) {
        const p = runQty(productId).catch(() => {
          // error already surfaced through loadError
        });
        qtyRunner.current[targetKey] = p;
      }
    }
  }, [api, buyerId]);

  const setQty = useCallback(async (productId: string, next: number) => {
    const targetKey = `${buyerId ?? 'guest'}:${productId}`;
    const target = Math.min(Math.max(next, 0), 99);
    qtyTarget.current[targetKey] = target;
    applyQtyLocal(productId, target);
    const running = qtyRunner.current[targetKey];
    if (running) return running;
    const p = runQty(productId);
    qtyRunner.current[targetKey] = p;
    return p;
  }, [applyQtyLocal, runQty, buyerId]);

  // Delta-based quantity change: avoids stale-base lost updates on rapid taps
  // because the pending target is advanced relative to itself, not to a
  // possibly-stale rendered quantity.
  const adjustQty = useCallback(async (productId: string, delta: number) => {
    const base =
      `${buyerId ?? 'guest'}:${productId}` in qtyTarget.current
        ? qtyTarget.current[`${buyerId ?? 'guest'}:${productId}`]
        : (cart?.items?.find((i) => String(i.productId) === productId)?.quantity ?? 0);
    return setQty(productId, base + delta);
  }, [setQty, cart, buyerId]);

  const removeFromCart = useCallback(async (productId: string) => {
    const actionKey = buyerId ?? 'guest';
    if (removeFromCartInFlight.current.has(actionKey)) return;
    removeFromCartInFlight.current.add(actionKey);
    try {
      const c = await api.removeCartItem(productId);
      if (jwtSubject(tokenRef.current) !== buyerId) return;
      setCart(c);
      logEvent('cart.remove', { productId, cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0) });
    } catch (e) {
      if (isNetworkError(e)) {
        if (!buyerId) {
          setLoadError('Sign in to keep cart changes while offline.');
          throw e;
        }
        await enqueueCartOp(buyerId, { type: 'remove', productId });
        if (jwtSubject(tokenRef.current) !== buyerId) return;
        setCart((prev) => {
          if (!prev) return prev;
          return { ...prev, items: prev.items.filter((i) => String(i.productId) !== productId) };
        });
        return;
      }
      throw e;
    } finally {
      removeFromCartInFlight.current.delete(actionKey);
    }
  }, [api, buyerId]);

  const clearCart = useCallback(async () => {
    const actionKey = buyerId ?? 'guest';
    if (clearCartInFlight.current.has(actionKey)) return;
    clearCartInFlight.current.add(actionKey);
    try {
      const c = await api.clearCart();
      if (jwtSubject(tokenRef.current) !== buyerId) return;
      setCart(c);
      logEvent('cart.clear', {});
    } catch (e) {
      if (isNetworkError(e)) {
        if (!buyerId) {
          setLoadError('Sign in to keep cart changes while offline.');
          throw e;
        }
        await enqueueCartOp(buyerId, { type: 'clear' });
        if (jwtSubject(tokenRef.current) !== buyerId) return;
        setCart((prev) => (prev ? { ...prev, items: [] } : prev));
        return;
      }
      throw e;
    } finally {
      clearCartInFlight.current.delete(actionKey);
    }
  }, [api, buyerId]);

  const reorder = useCallback(async (orderId?: string) => {
    const r = await api.reorderCart(orderId);
    if (jwtSubject(tokenRef.current) !== buyerId) return;
    setCart(r.cart);
  }, [api, buyerId]);

  const checkout = useCallback(async (opts: CheckoutOptions): Promise<Order> => {
    if (!buyerId) throw new Error('Sign in to checkout.');
    if (checkoutRef.current) throw new Error('checkout already in flight');
    if (pendingOrderId) {
      const existing = await api.getOrder(pendingOrderId).catch(() => null);
      if (existing) {
        if (jwtSubject(tokenRef.current) === buyerId) {
          setCheckoutState({ phase: 'SUCCESS', orderId: pendingOrderId, error: null });
        }
        return existing;
      }
      // G2: stale pending order — clear it
      if (buyerId) void AsyncStorage.removeItem(pendingOrderKey(buyerId));
    }
    checkoutRef.current = true;
    // G7: create fresh AbortController for this checkout
    const abort = new AbortController();
    checkoutAbortRef.current = abort;
    // G7: 30s timeout — release ref if checkout hangs
    const timeout = setTimeout(() => abort.abort(), 30_000);
    setPendingOrderId(null);
    setCheckoutState({ phase: 'CHECKING_OUT', orderId: null, error: null });
    const startTime = Date.now();
    logEvent('cart.checkout_start', { tipPaisa: opts.tipPaisa, promoCode: opts.promoCode ?? null });
    try {
      const { order } = await runCheckoutCart(
        {
          checkoutCart: async (o) => {
            const result = await api.checkoutCart(o);
            return { order: result.order as Order };
          },
          createPaymentCheckout: api.createPaymentCheckout.bind(api),
          confirmPayment: api.confirmPayment.bind(api),
          openRazorpay: async (opts) => RazorpayCheckout.open(opts),
        },
        opts,
        abort.signal,
      );
      // G2: persist pending order for recovery
      void AsyncStorage.setItem(pendingOrderKey(buyerId), order.id);
      if (jwtSubject(tokenRef.current) !== buyerId) return order;
      setPendingOrderId(order.id);
      setCheckoutState({ phase: 'SUCCESS', orderId: order.id, error: null });
      const refreshedCart = await api.getCart().catch(() => null);
      if (jwtSubject(tokenRef.current) !== buyerId) return order;
      setCart(refreshedCart);
      logEvent('cart.checkout_success', { orderId: order.id, status: order.status, durationMs: Date.now() - startTime });
      return order;
    } catch (e) {
      if (jwtSubject(tokenRef.current) !== buyerId) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      const phase = abort.signal.aborted || msg.includes('network') || msg.includes('timeout') || msg.includes('fetch') || msg.includes('abort')
        ? 'UNKNOWN'
        : 'FAILED';
      setCheckoutState({ phase, orderId: null, error: msg });
      logEvent('cart.checkout_fail', { error: msg, phase, durationMs: Date.now() - startTime });
      throw e;
    } finally {
      clearTimeout(timeout);
      checkoutAbortRef.current = null;
      checkoutRef.current = false;
    }
  }, [api, pendingOrderId, buyerId]);

  return (
    <CartCtx.Provider value={{ cart, cartCount, cartItems, cartSubtotalPaisa, pendingOrderId, checkoutState, loadError, hydrated, loading, loadCart, addToCart, setQty, adjustQty, removeFromCart, clearCart, reorder, checkout }}>
      {children}
    </CartCtx.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartCtx);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
