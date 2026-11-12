import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { Cart, Order } from '@faltu/api-client';
import { buyerIdFromAccessToken } from '../utils/buyerIdentity';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from '../hooks/useAuth';
import { logEvent } from '../observability/logger';
import { enqueueCartOp, replayCartQueue, cartQueueLength, isRetryableCartError } from '../infrastructure/cartQueue';
import { runCheckoutCart } from '../domain/checkout';
import RazorpayCheckout from 'react-native-razorpay';
import type { CheckoutOptions } from '../domain/checkout';

// P2-07: AsyncStorage cart cache key
const CART_CACHE_KEY = 'faltu_cart_cache';
// G2: persist pending order for recovery after app kill
const PENDING_ORDER_KEY = 'faltu_pending_order';

// PG-22: time-to-cart-add SLO — captured once, logged on first cart addition
let _firstCartAddLogged = false;
const _appStartTime = Date.now();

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
  const buyerId = buyerIdFromAccessToken(token);
  const queueScope = buyerId ? `buyer:${buyerId}` : 'anonymous';

  const api = getApiClient();

  // G7: AbortController for checkout — released on completion or unmount
  const checkoutAbortRef = useRef<AbortController | null>(null);

  // Offline cart queue replay. Each operation remains persisted until its
  // server call succeeds; a transient failure stops FIFO replay without
  // dropping the failed item, later items, or the original add idempotency key.
  // Concurrent callers share one replay promise so a new mutation cannot race
  // ahead of a backlog that is already being synchronized.
  const replayPromiseRef = useRef<Promise<void> | null>(null);
  const replayQueue = useCallback((): Promise<void> => {
    if (!buyerId) return Promise.resolve();
    if (replayPromiseRef.current) return replayPromiseRef.current;

    const run = (async () => {
      await replayCartQueue(
        async (op) => {
          let nextCart;
          if (op.type === 'add' && op.storeId && op.productId) {
            nextCart = await api.addCartItem(
              op.storeId,
              op.productId,
              op.quantity ?? 1,
              op.customizations,
              op.idempotencyKey,
            );
          } else if (op.type === 'setQty' && op.productId) {
            nextCart = await api.setCartItemQuantity(op.productId, op.quantity ?? 0);
          } else if (op.type === 'remove' && op.productId) {
            nextCart = await api.removeCartItem(op.productId);
          } else if (op.type === 'clear') {
            nextCart = await api.clearCart();
          } else {
            throw new Error(`Invalid queued cart operation: ${op.type}`);
          }
          setCart(nextCart);
        },
        isRetryableCartError,
        async (_op, error) => {
          // Server rejected this operation (stock/permission/etc.): remove
          // only this rejected intent, surface it, and reconcile server truth.
          const msg = error instanceof Error ? error.message : String(error);
          setLoadError(msg);
          try { setCart(await api.getCart()); } catch { /* keep last */ }
        },
        queueScope,
      );
    })();

    replayPromiseRef.current = run;
    const clearReplayLock = () => {
      if (replayPromiseRef.current === run) replayPromiseRef.current = null;
    };
    void run.then(clearReplayLock, clearReplayLock);
    return run;
  }, [api, buyerId, queueScope]);

  // Retry on startup and foreground. loadCart and every new cart mutation also
  // invoke replay, so returning online does not require a manual app restart.
  useEffect(() => { void replayQueue(); }, [replayQueue]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void replayQueue();
    });
    return () => subscription.remove();
  }, [replayQueue]);

  // In-flight mutation guards — prevent double-fire on rapid tap
  const addToCartInFlight = useRef<Set<string>>(new Set());
  const removeFromCartRef = useRef<boolean>(false);
  const clearCartRef = useRef<boolean>(false);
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
      if (reqId === loadCartReqId.current) {
        setCart(c);
        setLoadError('');
        // P2-07: persist to cache after successful fetch
        try { await AsyncStorage.setItem(CART_CACHE_KEY, JSON.stringify(c)); } catch { /* non-fatal */ }
        void replayQueue();
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('cart.load_error', { error: msg });
      // Keep whatever cart we already show: a failed refresh must not wipe it
      if (reqId === loadCartReqId.current) setLoadError(msg);
    } finally {
      if (reqId === loadCartReqId.current) setLoading(false);
    }
  }, [api, replayQueue]);

  // P2-07: load cached cart on boot for instant UI
  // G2: also recover pending order from last session
  const bootedRef = useRef(false);
  useEffect(() => {
    let live = true;
    // Cache read runs once (guarded) so a token change re-fetches without
    // letting a stale cache overwrite the fresh cart it just downloaded.
    const hydrate = async () => {
      if (!bootedRef.current) {
        bootedRef.current = true;
        try {
          const cached = await AsyncStorage.getItem(CART_CACHE_KEY);
          if (live && cached) {
            try {
              setCart(JSON.parse(cached) as Cart);
            } catch { /* corrupt cache — ignore */ }
          }
        } catch { /* cache unreadable — ignore */ }
        if (live) setHydrated(true);
      }
      if (live && token) await loadCart();
    };
    void hydrate();
    if (!token) return;
    // G2: recover pending order
    void AsyncStorage.getItem(PENDING_ORDER_KEY).then((orderId) => {
      if (orderId) {
        void api.getOrder(orderId).then((order) => {
          if (order.status === 'PENDING_PAYMENT') {
            setPendingOrderId(orderId);
            setCheckoutState({ phase: 'SUCCESS', orderId, error: null });
          } else {
            // Order progressed or cancelled — clear pending
            void AsyncStorage.removeItem(PENDING_ORDER_KEY);
          }
        }).catch(() => {
          // Order not found — clear pending
          void AsyncStorage.removeItem(PENDING_ORDER_KEY);
        });
      }
    });
    return () => {
      live = false;
    };
  }, [token, loadCart, api]);

  // Account switch: drop the previous buyer's cached cart (never show it to
  // the next signed-in account). Mirrors clearCachedOrders() on auth changes.
  const prevBuyerIdRef = useRef(buyerId);
  useEffect(() => {
    const previousBuyerId = prevBuyerIdRef.current;
    prevBuyerIdRef.current = buyerId;
    if (previousBuyerId !== buyerId) {
      setCart(null);
      setPendingOrderId(null);
      setCheckoutState(IDLE);
      setLoadError('');
      void AsyncStorage.removeItem(CART_CACHE_KEY);
      void AsyncStorage.removeItem(PENDING_ORDER_KEY);
    }
  }, [buyerId]);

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
    if (addToCartInFlight.current.has(productId)) return;
    addToCartInFlight.current.add(productId);
    const mutationId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const queueOfflineAdd = async () => {
      await enqueueCartOp({ type: 'add', storeId, productId, quantity: 1, customizations, idempotencyKey: mutationId }, queueScope);
      logEvent('cart.add_offline', { productId, storeId });
      // Optimistic local update mirrors the action queued for the next sync.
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
    };
    try {
      await replayQueue();
      // Never send a newer mutation ahead of older unsynced intent.
      if (await cartQueueLength(queueScope) > 0) {
        await queueOfflineAdd();
        return;
      }
      const nextCart = await api.addCartItem(storeId, productId, 1, customizations, mutationId);
      setCart(nextCart);
      if (!_firstCartAddLogged) {
        _firstCartAddLogged = true;
        const durationMs = Date.now() - _appStartTime;
        logEvent('app.time_to_cart_add', { durationMs });
      }
      logEvent('cart.add', { productId, storeId, cartCount: nextCart.items.reduce((s: number, i: any) => s + i.quantity, 0) });
    } catch (e) {
      if (isRetryableCartError(e)) {
        await queueOfflineAdd();
        return;
      }
      throw e;
    } finally {
      addToCartInFlight.current.delete(productId);
    }
  }, [api, replayQueue, queueScope]);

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
    let attempted = 0;
    try {
      for (;;) {
        if (!(productId in qtyTarget.current)) break;
        attempted = qtyTarget.current[productId];
        delete qtyTarget.current[productId];
        const c = await api.setCartItemQuantity(productId, attempted);
        // One event per server mutation, not per tap (rapid taps coalesce).
        logEvent('cart.qty_change', {
          productId,
          quantity: attempted,
          cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0),
        });
        // A newer tap arrived while we were waiting — keep the optimistic view
        if (!(productId in qtyTarget.current)) setCart(c);
      }
    } catch (e) {
      if (isRetryableCartError(e)) {
        const pending = qtyTarget.current[productId] ?? attempted;
        if (pending <= 0) await enqueueCartOp({ type: 'remove', productId }, queueScope);
        else await enqueueCartOp({ type: 'setQty', productId, quantity: pending }, queueScope);
        return;
      }
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('cart.qty_error', { productId, error: msg });
      // Drop any queued targets for this product — the mutation failed, so
      // retrying stale targets would just re-fail (e.g. stock cap).
      delete qtyTarget.current[productId];
      setLoadError(msg);
      // Restore a server-consistent quantity (failed update must not linger).
      try {
        const fresh = await api.getCart();
        setCart(fresh);
      } catch {
        // keep last known; loadError already surfaces the failure
      }
      throw e;
    } finally {
      delete qtyRunner.current[productId];
      if (productId in qtyTarget.current) {
        const p = runQty(productId).catch(() => {
          // error already surfaced through loadError
        });
        qtyRunner.current[productId] = p;
      }
    }
  }, [api, queueScope]);

  const setQty = useCallback(async (productId: string, next: number) => {
    await replayQueue();
    const target = Math.min(Math.max(next, 0), 99);
    if (await cartQueueLength(queueScope) > 0) {
      if (target === 0) await enqueueCartOp({ type: 'remove', productId }, queueScope);
      else await enqueueCartOp({ type: 'setQty', productId, quantity: target }, queueScope);
      applyQtyLocal(productId, target);
      return;
    }
    qtyTarget.current[productId] = target;
    applyQtyLocal(productId, target);
    const running = qtyRunner.current[productId];
    if (running) return running;
    const p = runQty(productId);
    qtyRunner.current[productId] = p;
    return p;
  }, [applyQtyLocal, runQty, replayQueue, queueScope]);

  // Delta-based quantity change: avoids stale-base lost updates on rapid taps
  // because the pending target is advanced relative to itself, not to a
  // possibly-stale rendered quantity.
  const adjustQty = useCallback(async (productId: string, delta: number) => {
    const base =
      productId in qtyTarget.current
        ? qtyTarget.current[productId]
        : (cart?.items?.find((i) => String(i.productId) === productId)?.quantity ?? 0);
    return setQty(productId, base + delta);
  }, [setQty, cart]);

  const removeFromCart = useCallback(async (productId: string) => {
    if (removeFromCartRef.current) return;
    removeFromCartRef.current = true;
    try {
      await replayQueue();
      if (await cartQueueLength(queueScope) > 0) {
        await enqueueCartOp({ type: 'remove', productId }, queueScope);
        setCart((prev) => prev
          ? { ...prev, items: prev.items.filter((i) => String(i.productId) !== productId) }
          : prev);
        return;
      }
      const c = await api.removeCartItem(productId);
      setCart(c);
      logEvent('cart.remove', { productId, cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0) });
    } catch (e) {
      if (isRetryableCartError(e)) {
        await enqueueCartOp({ type: 'remove', productId }, queueScope);
        setCart((prev) => {
          if (!prev) return prev;
          return { ...prev, items: prev.items.filter((i) => String(i.productId) !== productId) };
        });
        return;
      }
      throw e;
    } finally {
      removeFromCartRef.current = false;
    }
  }, [api, replayQueue, queueScope]);

  const clearCart = useCallback(async () => {
    if (clearCartRef.current) return;
    clearCartRef.current = true;
    try {
      await replayQueue();
      if (await cartQueueLength(queueScope) > 0) {
        await enqueueCartOp({ type: 'clear' }, queueScope);
        setCart((prev) => (prev ? { ...prev, items: [] } : prev));
        return;
      }
      const c = await api.clearCart();
      setCart(c);
      logEvent('cart.clear', {});
    } catch (e) {
      if (isRetryableCartError(e)) {
        await enqueueCartOp({ type: 'clear' }, queueScope);
        setCart((prev) => (prev ? { ...prev, items: [] } : prev));
        return;
      }
      throw e;
    } finally {
      clearCartRef.current = false;
    }
  }, [api, replayQueue, queueScope]);

  const reorder = useCallback(async (orderId?: string) => {
    await replayQueue();
    if (await cartQueueLength(queueScope) > 0) {
      throw new Error('Your cart still has offline changes syncing. Reconnect before reordering.');
    }
    const r = await api.reorderCart(orderId);
    setCart(r.cart);
  }, [api, replayQueue, queueScope]);

  const checkout = useCallback(async (opts: CheckoutOptions): Promise<Order> => {
    if (checkoutRef.current) throw new Error('checkout already in flight');
    // Acquire the lock before awaiting queue replay so two rapid taps cannot
    // both pass the synchronization gate and create parallel orders.
    checkoutRef.current = true;
    let abort: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const startTime = Date.now();

    try {
      await replayQueue();
      if (await cartQueueLength(queueScope) > 0) {
        throw new Error('Your cart still has offline changes syncing. Reconnect and retry checkout.');
      }

      if (pendingOrderId) {
        const existing = await api.getOrder(pendingOrderId).catch(() => null);
        if (existing) {
          setCheckoutState({ phase: 'SUCCESS', orderId: pendingOrderId, error: null });
          return existing;
        }
        // G2: stale pending order — clear it
        void AsyncStorage.removeItem(PENDING_ORDER_KEY);
      }

      abort = new AbortController();
      checkoutAbortRef.current = abort;
      // G7: 30s timeout — release ref if checkout hangs
      timeout = setTimeout(() => abort?.abort(), 30_000);
      setPendingOrderId(null);
      setCheckoutState({ phase: 'CHECKING_OUT', orderId: null, error: null });
      logEvent('cart.checkout_start', { tipPaisa: opts.tipPaisa, promoCode: opts.promoCode ?? null });

      const { order } = await runCheckoutCart(
        {
          checkoutCart: async (o) => {
            const result = await api.checkoutCart(o);
            return { order: result.order as Order };
          },
          createPaymentCheckout: api.createPaymentCheckout.bind(api),
          confirmPayment: api.confirmPayment.bind(api),
          openRazorpay: async (paymentOptions) => RazorpayCheckout.open(paymentOptions),
        },
        opts,
        abort.signal,
      );
      // G2: persist pending order for recovery
      setPendingOrderId(order.id);
      void AsyncStorage.setItem(PENDING_ORDER_KEY, order.id);
      setCheckoutState({ phase: 'SUCCESS', orderId: order.id, error: null });
      setCart(await api.getCart().catch(() => null));
      logEvent('cart.checkout_success', { orderId: order.id, status: order.status, durationMs: Date.now() - startTime });
      return order;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const phase = abort?.signal.aborted || msg.includes('network') || msg.includes('timeout') || msg.includes('fetch') || msg.includes('abort')
        ? 'UNKNOWN'
        : 'FAILED';
      setCheckoutState({ phase, orderId: null, error: msg });
      logEvent('cart.checkout_fail', { error: msg, phase, durationMs: Date.now() - startTime });
      throw e;
    } finally {
      if (timeout) clearTimeout(timeout);
      checkoutAbortRef.current = null;
      checkoutRef.current = false;
    }
  }, [api, pendingOrderId, replayQueue, queueScope]);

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
