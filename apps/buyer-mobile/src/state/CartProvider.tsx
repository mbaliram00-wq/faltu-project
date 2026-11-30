import React, { createContext, useContext, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { getAlreadyPlacedCheckoutOrderId, isYoupiSandboxAvailable, type Cart, type Order } from '@faltu/api-client';
import { buyerIdFromAccessToken, cartCacheKeyForBuyer, pendingOrderKeyForBuyer, pendingIntentKeyForBuyer } from '../utils/buyerIdentity';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApiClient } from '../infrastructure/apiClient';
import { useAuth } from '../hooks/useAuth';
import { useBuyerId } from './SecureAuthProvider';
import { logEvent } from '../observability/logger';
import { enqueueCartOp, replayCartQueue, cartQueueLength, isRetryableCartError } from '../infrastructure/cartQueue';
import { PendingOnlinePaymentError, InvalidServerOrderTotalError, runCheckoutCart, type CartCheckoutOutcome } from '../domain/checkout';
import { matchesPendingCheckoutQuote } from '../utils/checkoutGate';
import type { CheckoutOptions } from '../domain/checkout';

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
  checkout: (opts: CheckoutOptions) => Promise<CartCheckoutOutcome>;
}

const CartCtx = createContext<CartContextValue | null>(null);

const IDLE: CheckoutState = { phase: 'IDLE', orderId: null, error: null };

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  // Do not replay an unrelated earlier order for a new checkout quote.
  const pendingQuoteIdRef = useRef<string | null>(null);
  const [checkoutState, setCheckoutState] = useState<CheckoutState>(IDLE);
  const [loadError, setLoadError] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(false);
  const { token } = useAuth();
  const secureBuyerId = useBuyerId();
  const buyerId = secureBuyerId ?? buyerIdFromAccessToken(token);
  const queueScope = buyerId ? `buyer:${buyerId}` : 'anonymous';
  const assertOfflineQueueOwner = useCallback(() => {
    if (!buyerId) throw new Error('Sign in to save cart changes while offline.');
  }, [buyerId]);

  const api = getApiClient();
  const isCurrentBuyer = useCallback(
    (expectedBuyerId: string | null = buyerId) =>
      buyerIdFromAccessToken(tokenRef.current) === expectedBuyerId,
    [buyerId],
  );

  // G7: AbortController for checkout — released on completion or unmount
  const checkoutAbortRef = useRef<AbortController | null>(null);

  // Offline cart queue replay. Queue records and replay leases are buyer-scoped.
  // Keep the active identity in a ref so an account switch stops an old replay
  // before it can submit the next queued operation with the new buyer's token.
  const tokenRef = useRef(token);
  tokenRef.current = token;
  // A token rotation (including A -> B -> A) retires old UI continuations.
  // Buyer-scoped persisted recovery data survives; this is not an auth policy.
  const cartSession = useMemo(() => ({}), [token]);
  const activeCartSession = useRef<object | null>(null);
  useLayoutEffect(() => {
    activeCartSession.current = cartSession;
    setLoading(false);
    // A retired checkout may still settle remotely. Do not leave the new
    // screen indefinitely in a submitting phase or claim the order failed.
    setCheckoutState(prev => prev.phase === 'CHECKING_OUT' || prev.phase === 'CONFIRMING'
      ? { ...prev, phase: 'UNKNOWN', error: 'Checkout session changed. Check Orders before retrying.' }
      : prev);
    return () => { activeCartSession.current = null; };
  }, [cartSession]);
  const isCurrentCartSession = useCallback(
    () => activeCartSession.current === cartSession && tokenRef.current === token,
    [cartSession, token],
  );
  const replayPromiseRef = useRef<{ scope: string; promise: Promise<void> } | null>(null);
  const replayQueueRef = useRef<(() => Promise<void>) | null>(null);
  const replayQueue = useCallback((): Promise<void> => {
    if (!buyerId) return Promise.resolve();

    const activeReplay = replayPromiseRef.current;
    if (activeReplay) {
      if (activeReplay.scope === queueScope) return activeReplay.promise;
      // A different buyer is waiting for the previous buyer's in-flight
      // request to settle. Once it does, invoke the newest callback/scope.
      return activeReplay.promise.then(() => replayQueueRef.current?.() ?? Promise.resolve());
    }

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
          if (isCurrentBuyer()) setCart(nextCart);
        },
        isRetryableCartError,
        async (_op, error) => {
          if (!isCurrentBuyer()) return;
          const msg = error instanceof Error ? error.message : String(error);
          setLoadError(msg);
          try {
            const authoritativeCart = await api.getCart();
            if (isCurrentBuyer()) setCart(authoritativeCart);
          } catch { /* keep last */ }
        },
        queueScope,
        () => buyerIdFromAccessToken(tokenRef.current) === buyerId,
      );
    })();

    const replayLease = { scope: queueScope, promise: run };
    replayPromiseRef.current = replayLease;
    const clearReplayLock = () => {
      if (replayPromiseRef.current === replayLease) replayPromiseRef.current = null;
    };
    void run.then(clearReplayLock, clearReplayLock);
    return run;
  }, [api, buyerId, queueScope, isCurrentBuyer]);
  replayQueueRef.current = replayQueue;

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
    if (!isCurrentCartSession()) return;
    const reqId = ++loadCartReqId.current;
    const current = () => reqId === loadCartReqId.current && isCurrentCartSession() && isCurrentBuyer();
    setLoading(true);
    try {
      const c = await api.getCart();
      if (current()) {
        setCart(c);
        setLoadError('');
        // P2-07: persist to cache after successful fetch
        if (buyerId) {
          try { await AsyncStorage.setItem(cartCacheKeyForBuyer(buyerId), JSON.stringify(c)); } catch { /* non-fatal */ }
        }
        if (current()) void replayQueue();
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!current()) return;
      logEvent('cart.load_error', { error: msg });
      // Keep whatever cart we already show: a failed refresh must not wipe it
      setLoadError(msg);
    } finally {
      if (current()) setLoading(false);
    }
  }, [api, buyerId, replayQueue, isCurrentBuyer, isCurrentCartSession]);

  // Cache and pending checkout recovery are namespaced by buyer subject.
  // While auth is still hydrating, render guest state rather than showing a
  // previous buyer's device-global cart cache.
  const hydratedScopeRef = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    const scope = buyerId ? `buyer:${buyerId}` : 'guest';

    const hydrate = async () => {
      if (hydratedScopeRef.current !== scope) {
        hydratedScopeRef.current = scope;
        setHydrated(false);
        if (buyerId) {
          try {
            const cached = await AsyncStorage.getItem(cartCacheKeyForBuyer(buyerId));
            if (live && buyerIdFromAccessToken(tokenRef.current) === buyerId && cached) {
              try { setCart(JSON.parse(cached) as Cart); } catch { /* corrupt cache — ignore */ }
            }
          } catch { /* cache unreadable — ignore */ }
        }
        if (live && (buyerIdFromAccessToken(tokenRef.current) ?? null) === buyerId) {
          setHydrated(true);
        }
      }
      if (live && token && buyerId) await loadCart();
    };

    void hydrate();

    if (!token || !buyerId) {
      return () => { live = false; };
    }

    const pendingKey = pendingOrderKeyForBuyer(buyerId);
    void Promise.all([AsyncStorage.getItem(pendingKey), AsyncStorage.getItem(pendingKey + ':quote')]).then(([orderId, quoteId]) => {
      if (!orderId || !live || buyerIdFromAccessToken(tokenRef.current) !== buyerId) return;
      pendingQuoteIdRef.current = quoteId;
      void api.getOrder(orderId).then((order) => {
        if (!live || buyerIdFromAccessToken(tokenRef.current) !== buyerId) return;
        if (order.status === 'PENDING_PAYMENT' ||
          (order.paymentMethod === 'PREPAID' && order.status === 'CREATED')) {
          setPendingOrderId(orderId);
          setCheckoutState({ phase: 'PAYMENT_PENDING', orderId, error: null });
        } else {
          pendingQuoteIdRef.current = null;
          void AsyncStorage.removeMany([pendingKey, pendingKey + ':quote']).catch(() => undefined);
        }
      }).catch(() => {
        if (live && buyerIdFromAccessToken(tokenRef.current) === buyerId) {
          // A failed status read cannot disprove a committed order. Keep the
          // buyer-scoped order and quote for same-quote recovery; never erase
          // durable identity merely because the network is unavailable.
          setPendingOrderId(orderId);
          setCheckoutState({ phase: 'UNKNOWN', orderId, error: 'Order status unavailable. Check Orders before retrying.' });
        }
      });
    }).catch(() => {
      // Unavailable local storage is not evidence that an order was unpaid.
      // Do not launch a payment or invent a recovery identity.
    });

    return () => { live = false; };
  }, [token, buyerId, loadCart, api]);

  // Recover a checkout interrupted before its order id was persisted. Replaying
  // the exact quote is safe: the server is idempotent by quoteId and returns
  // the committed order (or CHECKOUT_ALREADY_PLACED) instead of duplicating.
  useEffect(() => {
    if (!token || !buyerId) return;
    const buyer = buyerId;
    const liveRef = { current: true };
    const intentKey = pendingIntentKeyForBuyer(buyer);
    void (async () => {
      const [orderId, intentRaw] = await Promise.all([
        AsyncStorage.getItem(pendingOrderKeyForBuyer(buyer)),
        AsyncStorage.getItem(intentKey),
      ]);
      if (!liveRef.current || buyerIdFromAccessToken(tokenRef.current) !== buyer) return;
      if (orderId) return; // already covered by the primary recovery path
      if (!intentRaw) return;
      let intent: { quoteId?: string; options?: CheckoutOptions; createdAt?: number } | null = null;
      try { intent = JSON.parse(intentRaw); } catch { /* keep null */ }
      if (!intent?.quoteId || typeof intent.createdAt !== 'number') {
        await AsyncStorage.removeItem(intentKey).catch(() => undefined);
        return;
      }
      // Server quote validity is short; do not auto-place a stale intent.
      const INTENT_TTL_MS = 5 * 60 * 1000;
      if (Date.now() - intent.createdAt > INTENT_TTL_MS) {
        await AsyncStorage.removeItem(intentKey).catch(() => undefined);
        return;
      }
      if (buyerIdFromAccessToken(tokenRef.current) !== buyer) return;
      try {
        const { order } = await api.checkoutCart({ ...(intent.options ?? {}), quoteId: intent.quoteId });
        if (!liveRef.current || buyerIdFromAccessToken(tokenRef.current) !== buyer) return;
        const pendingKey = pendingOrderKeyForBuyer(buyer);
        await AsyncStorage.setMany({ [pendingKey]: order.id, [pendingKey + ':quote']: intent.quoteId }).catch(() => undefined);
        await AsyncStorage.removeItem(intentKey).catch(() => undefined);
        setPendingOrderId(order.id);
        pendingQuoteIdRef.current = intent.quoteId;
        const paymentPending = order.status === 'PENDING_PAYMENT' || (intent.options?.paymentMethod === 'PREPAID' && order.status === 'CREATED');
        setCheckoutState({ phase: paymentPending ? 'PAYMENT_PENDING' : 'SUCCESS', orderId: order.id, error: null });
      } catch (e) {
        if (!liveRef.current || buyerIdFromAccessToken(tokenRef.current) !== buyer) return;
        const adopted = getAlreadyPlacedCheckoutOrderId(e);
        if (adopted) {
          const pendingKey = pendingOrderKeyForBuyer(buyer);
          await AsyncStorage.setMany({ [pendingKey]: adopted, [pendingKey + ':quote']: intent.quoteId }).catch(() => undefined);
          await AsyncStorage.removeItem(intentKey).catch(() => undefined);
          setPendingOrderId(adopted);
          pendingQuoteIdRef.current = intent.quoteId;
          setCheckoutState({ phase: 'UNKNOWN', orderId: adopted, error: null });
          return;
        }
        const status = (e as { status?: number })?.status;
        if (typeof status === 'number' && status >= 400 && status < 500) {
          await AsyncStorage.removeItem(intentKey).catch(() => undefined);
          setCheckoutState({ phase: 'FAILED', orderId: null, error: e instanceof Error ? e.message : String(e) });
        }
        // Otherwise keep the intent for the next attempt.
      }
    })();
    return () => { liveRef.current = false; };
  }, [token, buyerId, api]);

  // Account switch: drop the previous buyer's cached cart (never show it to
  // the next signed-in account). Mirrors clearCachedOrders() on auth changes.
  const prevBuyerIdRef = useRef(buyerId);
  useEffect(() => {
    const previousBuyerId = prevBuyerIdRef.current;
    prevBuyerIdRef.current = buyerId;
    if (previousBuyerId !== buyerId) {
      checkoutAbortRef.current?.abort();
      setCart(null);
      setPendingOrderId(null);
      pendingQuoteIdRef.current = null;
      setCheckoutState(IDLE);
      setLoadError('');
      if (previousBuyerId) {
        const prevKey = pendingOrderKeyForBuyer(previousBuyerId);
        void AsyncStorage.removeMany([prevKey, prevKey + ':quote', prevKey + ':intent']).catch(() => undefined);
      }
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
    const requestBuyerId = buyerId;
    const queueOfflineAdd = async () => {
      assertOfflineQueueOwner();
      await enqueueCartOp({ type: 'add', storeId, productId, quantity: 1, customizations, idempotencyKey: mutationId }, queueScope);
      logEvent('cart.add_offline', { productId, storeId });
      // Optimistic local update mirrors the action queued for the next sync.
      if (isCurrentBuyer(requestBuyerId)) setCart((prev) => {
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
      if (!isCurrentBuyer(requestBuyerId)) throw new Error('Account changed while updating the cart. Retry in the active account.');
      // Never send a newer mutation ahead of older unsynced intent.
      if (await cartQueueLength(queueScope) > 0) {
        await queueOfflineAdd();
        return;
      }
      const nextCart = await api.addCartItem(storeId, productId, 1, customizations, mutationId);
      if (!isCurrentBuyer(requestBuyerId)) return;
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
  }, [api, replayQueue, queueScope, assertOfflineQueueOwner, isCurrentBuyer, buyerId]);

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
        if (!isCurrentBuyer(buyerId)) return;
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
        assertOfflineQueueOwner();
        const pending = qtyTarget.current[productId] ?? attempted;
        delete qtyTarget.current[productId];
        if (pending <= 0) await enqueueCartOp({ type: 'remove', productId }, queueScope);
        else await enqueueCartOp({ type: 'setQty', productId, quantity: pending }, queueScope);
        return;
      }
      if (!isCurrentBuyer(buyerId)) return;
      const msg = e instanceof Error ? e.message : String(e);
      logEvent('cart.qty_error', { productId, error: msg });
      // Drop any queued targets for this product — the mutation failed, so
      // retrying stale targets would just re-fail (e.g. stock cap).
      delete qtyTarget.current[productId];
      setLoadError(msg);
      // Restore a server-consistent quantity (failed update must not linger).
      try {
        const fresh = await api.getCart();
        if (isCurrentBuyer(buyerId)) setCart(fresh);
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
  }, [api, queueScope, assertOfflineQueueOwner, isCurrentBuyer, buyerId]);

  const setQty = useCallback(async (productId: string, next: number) => {
    const requestBuyerId = buyerId;
    await replayQueue();
    if (!isCurrentBuyer(requestBuyerId)) throw new Error('Account changed while updating the cart. Retry in the active account.');
    const target = Math.min(Math.max(next, 0), 99);
    if (await cartQueueLength(queueScope) > 0) {
      assertOfflineQueueOwner();
      if (target === 0) await enqueueCartOp({ type: 'remove', productId }, queueScope);
      else await enqueueCartOp({ type: 'setQty', productId, quantity: target }, queueScope);
      applyQtyLocal(productId, target);
      return;
    }
    qtyTarget.current[productId] = target;
    applyQtyLocal(productId, target);
    const running = qtyRunner.current[productId];
    if (running !== undefined) return running;
    const p = runQty(productId);
    qtyRunner.current[productId] = p;
    return p;
  }, [applyQtyLocal, runQty, replayQueue, queueScope, assertOfflineQueueOwner, buyerId, isCurrentBuyer]);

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
    const requestBuyerId = buyerId;
    if (removeFromCartRef.current) return;
    removeFromCartRef.current = true;
    try {
      await replayQueue();
      if (!isCurrentBuyer(requestBuyerId)) throw new Error('Account changed while updating the cart. Retry in the active account.');
      if (await cartQueueLength(queueScope) > 0) {
        assertOfflineQueueOwner();
        await enqueueCartOp({ type: 'remove', productId }, queueScope);
        setCart((prev) => prev
          ? { ...prev, items: prev.items.filter((i) => String(i.productId) !== productId) }
          : prev);
        return;
      }
      const c = await api.removeCartItem(productId);
      if (!isCurrentBuyer(requestBuyerId)) return;
      setCart(c);
      logEvent('cart.remove', { productId, cartCount: c.items.reduce((s: number, i: any) => s + i.quantity, 0) });
    } catch (e) {
      if (isRetryableCartError(e)) {
        assertOfflineQueueOwner();
        await enqueueCartOp({ type: 'remove', productId }, queueScope);
        if (isCurrentBuyer(requestBuyerId)) setCart((prev) => {
          if (!prev) return prev;
          return { ...prev, items: prev.items.filter((i) => String(i.productId) !== productId) };
        });
        return;
      }
      throw e;
    } finally {
      removeFromCartRef.current = false;
    }
  }, [api, replayQueue, queueScope, assertOfflineQueueOwner, buyerId, isCurrentBuyer]);

  const clearCart = useCallback(async () => {
    const requestBuyerId = buyerId;
    if (clearCartRef.current) return;
    clearCartRef.current = true;
    try {
      await replayQueue();
      if (!isCurrentBuyer(requestBuyerId)) throw new Error('Account changed while updating the cart. Retry in the active account.');
      if (await cartQueueLength(queueScope) > 0) {
        assertOfflineQueueOwner();
        await enqueueCartOp({ type: 'clear' }, queueScope);
        setCart((prev) => (prev ? { ...prev, items: [] } : prev));
        return;
      }
      const c = await api.clearCart();
      if (!isCurrentBuyer(requestBuyerId)) return;
      setCart(c);
      logEvent('cart.clear', {});
    } catch (e) {
      if (isRetryableCartError(e)) {
        assertOfflineQueueOwner();
        await enqueueCartOp({ type: 'clear' }, queueScope);
        if (isCurrentBuyer(requestBuyerId)) setCart((prev) => (prev ? { ...prev, items: [] } : prev));
        return;
      }
      throw e;
    } finally {
      clearCartRef.current = false;
    }
  }, [api, replayQueue, queueScope, assertOfflineQueueOwner, buyerId, isCurrentBuyer]);

  const reorder = useCallback(async (orderId?: string) => {
    const requestBuyerId = buyerId;
    await replayQueue();
    if (!isCurrentBuyer(requestBuyerId)) throw new Error('Account changed while reordering. Retry in the active account.');
    if (await cartQueueLength(queueScope) > 0) {
      throw new Error('Your cart still has offline changes syncing. Reconnect before reordering.');
    }
    const r = await api.reorderCart(orderId);
    if (isCurrentBuyer(requestBuyerId)) setCart(r.cart);
  }, [api, replayQueue, queueScope, buyerId, isCurrentBuyer]);

  const checkout = useCallback(async (opts: CheckoutOptions): Promise<CartCheckoutOutcome> => {
    if (!buyerId) throw new Error('Sign in before placing an order.');
    const current = () => isCurrentCartSession() && isCurrentBuyer(buyerId);
    const assertCurrent = () => {
      if (!current()) throw new Error('Checkout session changed. Check Orders in the original account.');
    };
    assertCurrent();
    if (checkoutRef.current) throw new Error('checkout already in flight');
    // Acquire the lock before awaiting queue replay so two rapid taps cannot
    // both pass the synchronization gate and create parallel orders.
    checkoutRef.current = true;
    let abort: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const startTime = Date.now();

    try {
      await replayQueue();
      assertCurrent();
      if (await cartQueueLength(queueScope) > 0) {
        throw new Error('Your cart still has offline changes syncing. Reconnect and retry checkout.');
      }

      // The queue length read also yields; recheck before any remote stage.
      assertCurrent();

      // A legacy/missing quote association is NOT evidence that a different
      // checkout request created this order. Require an exact quote match.
      if (pendingOrderId && matchesPendingCheckoutQuote(pendingQuoteIdRef.current, opts.quoteId)) {
        // A failed lookup is not proof that the committed order disappeared.
        // Keep the recovery pointer and never start another order for this quote.
        const existing = await api.getOrder(pendingOrderId);
        assertCurrent();
        if (existing) {
          const paymentPending = existing.status === 'PENDING_PAYMENT' ||
            (existing.paymentMethod === 'PREPAID' && existing.status === 'CREATED');
          setCheckoutState({ phase: paymentPending ? 'PAYMENT_PENDING' : 'SUCCESS', orderId: pendingOrderId, error: null });
          return { order: existing, paymentPending };
        }
        throw new Error('Existing order status is unavailable. Open Orders before retrying.');
      }

      abort = new AbortController();
      checkoutAbortRef.current = abort;
      // G7: 30s timeout — release ref if checkout hangs
      timeout = setTimeout(() => abort?.abort(), 30_000);
      setPendingOrderId(null);
      setCheckoutState({ phase: 'CHECKING_OUT', orderId: null, error: null });
      logEvent('cart.checkout_start', { tipPaisa: opts.tipPaisa, promoCode: opts.promoCode ?? null });

      // Recheck actual provider capability before prepaid order creation.
      // COD needs no capability request.
      const onlineSandboxEnabled = opts.paymentMethod === 'PREPAID' && __DEV__ &&
        isYoupiSandboxAvailable(await api.getPaymentMethods().catch(() => null));
      // Persist a buyer-scoped intent BEFORE dispatch so an interrupted request
      // can be reconciled instead of creating a duplicate order.
      const intentKey = pendingIntentKeyForBuyer(buyerId);
      try {
        await AsyncStorage.setItem(intentKey, JSON.stringify({
          quoteId: opts.quoteId,
          options: { ...opts, signal: undefined },
          createdAt: Date.now(),
        }));
      } catch (e) {
        throw new Error('Could not persist checkout intent. Retry when storage is available.', { cause: e });
      }
      assertCurrent();
      const { order, hostedCheckoutUrl } = await runCheckoutCart(
        {
          checkoutCart: async (o) => {
            // runCheckoutCart may retry this adapter after a transient failure.
            assertCurrent();
            const result = await api.checkoutCart(o);
            return { order: result.order as Order };
          },
          createPaymentCheckout: (orderId, options) => {
            assertCurrent();
            return api.createPaymentCheckout(orderId, options);
          },
          confirmPayment: (paymentId, gatewayTxId) => {
            assertCurrent();
            return api.confirmPayment(paymentId, gatewayTxId);
          },
          onlineSandboxEnabled,
        },
        opts,
        abort.signal,
      );
      // Account changes during remote payment I/O must not expose the old
      // buyer's order in the new buyer's context.
      assertCurrent();
      // Persist the order/quote identity before sending the buyer out to an
      // external payment page. A process death must never erase the recovery
      // pointer or trigger another cart checkout for the same quoted order.
      setPendingOrderId(order.id);
      pendingQuoteIdRef.current = opts.quoteId;
      const pendingKey = pendingOrderKeyForBuyer(buyerId);
      try {
        await AsyncStorage.setMany({ [pendingKey]: order.id, [pendingKey + ':quote']: opts.quoteId });
        await AsyncStorage.removeItem(intentKey).catch(() => undefined);
      } catch (error) {
        if (hostedCheckoutUrl) throw new PendingOnlinePaymentError(order.id, error);
        // A confirmed COD order is already durable server-side. Storage failure
        // must not turn its successful order into an ambiguous payment retry.
      }
      assertCurrent();
      setCheckoutState({ phase: hostedCheckoutUrl ? 'PAYMENT_PENDING' : 'SUCCESS', orderId: order.id, error: null });
      // Cart refresh must not delay the hosted UPI handoff on a slow network.
      void api.getCart().then((refreshedCart) => {
        if (current()) setCart(refreshedCart);
      }).catch(() => {
        // Preserve the prior fail-closed empty-cart behavior if reconciliation
        // fails rather than showing the old cart as ready for a second order.
        if (current()) setCart(null);
      });
      logEvent('cart.checkout_success', { orderId: order.id, status: order.status, durationMs: Date.now() - startTime });
      return { order, ...(hostedCheckoutUrl ? { hostedCheckoutUrl } : {}) };
    } catch (e) {
      if (!current()) {
        // Do not propagate an old buyer's order identity into a new session.
        throw new Error('Account changed while checkout was in progress. Check Orders in the original account.', { cause: e });
      }
      const existingOrderId = getAlreadyPlacedCheckoutOrderId(e);
      if (existingOrderId) {
        setCheckoutState({ phase: 'UNKNOWN', orderId: existingOrderId, error: null });
        setPendingOrderId(existingOrderId);
        pendingQuoteIdRef.current = opts.quoteId;
        const pendingKey = pendingOrderKeyForBuyer(buyerId);
        await AsyncStorage.setMany({ [pendingKey]: existingOrderId, [pendingKey + ':quote']: opts.quoteId })
          .catch(() => undefined);
        void AsyncStorage.removeItem(pendingIntentKeyForBuyer(buyerId)).catch(() => undefined);
        assertCurrent();
        void api.getCart().then((fresh) => {
          if (current()) setCart(fresh);
        }).catch(() => {
          if (current()) setCart(null);
        });
        throw e;
      }
      if (e instanceof PendingOnlinePaymentError) {
        setCheckoutState({ phase: 'UNKNOWN', orderId: e.orderId, error: e.message });
        // The order exists; do not manufacture a second order after a PSP error.
        setPendingOrderId(e.orderId);
        pendingQuoteIdRef.current = opts.quoteId;
        const pendingKey = pendingOrderKeyForBuyer(buyerId);
        void AsyncStorage.setMany({ [pendingKey]: e.orderId, [pendingKey + ':quote']: opts.quoteId })
          .catch(() => undefined); // storage may already be unavailable; route to Orders
        void AsyncStorage.removeItem(pendingIntentKeyForBuyer(buyerId)).catch(() => undefined);
        throw e;
      }
      if (e instanceof InvalidServerOrderTotalError) {
        // Reconcile against the known server order instead of asking the buyer
        // to retry the cart, which could create a duplicate order.
        const orderId = e.orderId;
        if (orderId) {
          setCheckoutState({ phase: 'UNKNOWN', orderId, error: e.message });
          setPendingOrderId(orderId);
          pendingQuoteIdRef.current = opts.quoteId;
          const pendingKey = pendingOrderKeyForBuyer(buyerId);
          void AsyncStorage.setMany({ [pendingKey]: orderId, [pendingKey + ':quote']: opts.quoteId })
            .catch(() => undefined);
          void AsyncStorage.removeItem(pendingIntentKeyForBuyer(buyerId)).catch(() => undefined);
        } else {
          setCheckoutState({ phase: 'FAILED', orderId: null, error: e.message });
        }
        void api.getCart().then((fresh) => { if (current()) setCart(fresh); })
          .catch(() => { if (current()) setCart(null); });
        throw e;
      }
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
  }, [api, pendingOrderId, replayQueue, queueScope, buyerId, isCurrentBuyer, isCurrentCartSession]);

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
