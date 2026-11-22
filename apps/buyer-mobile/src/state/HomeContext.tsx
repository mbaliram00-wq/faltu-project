/**
 * HomeContext — extracted from HomeScreen (P2-01, G4 refined).
 * Owns UI state + callbacks; delegates catalog data to CatalogContext.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RazorpayCheckout from 'react-native-razorpay';
import {
  clearAddItemsRequestKey,
  getOrCreateAddItemsRequestKey,
  isTerminalAddItemsError,
} from '../domain/addItemsIdempotency.js';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage, normalizeError } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { buyerIdFromAccessToken } from '../utils/buyerIdentity';
import { useLocation } from '../state/LocationContext';
import { runBuy } from '../domain/checkout';
import { getOrCreateQuickBuyKey, clearQuickBuyKey } from '../domain/quickBuyIdempotency.js';
import type { ServiceMode } from '../components/ServiceSwitcher';
import { useService } from './ServiceContext';
import { toast } from '../components/ToastContainer';
import { logEvent } from '../observability/logger';
import type { PromoCode } from '@faltu/api-client';

export interface HomeContextValue {
  serviceMode: ServiceMode;
  status: string;
  loading: boolean;
  refreshing: boolean;
  /** Selected category rail value ('' = whole catalog). Home never carries a
   *  free-text query: a recent-search chip used to write one here, which
   *  silently filtered the shelf with no visible way back. */
  category: string;
  storeId: string;
  citySlug: string;
  cities: any[];
  recentOrders: any[];
  lastOrder: any;
  feed: any;
  /** Store-wide popularity ranking (GET /stores/:id/recommendations), ids in
   *  rank order. Own fetch with its own failure — a miss leaves this [] and
   *  the shelf below still renders (the one partial-failure seam Home has). */
  popularIds: string[];
  /** Live promo codes for the hero. Empty → hero falls back to static copy. */
  promos: PromoCode[];
  selectedProduct: any;
  selectedStore: any;
  cart: ReturnType<typeof useCart>['cart'];
  cartCount: number;
  cartItems: Record<string, number>;
  api: ReturnType<typeof useBuyerApi>;
  colors: ReturnType<typeof useTheme>['colors'];
  isDark: boolean;
  // setters
  setServiceMode: (m: ServiceMode) => void;
  setSelectedProduct: (p: any) => void;
  setSelectedStore: (s: any) => void;
  setLoading: (v: boolean) => void;
  setStatus: (s: string) => void;
  setCitySlug: (slug: string) => void;
  setStoreId: (id: string) => void;
  setCategory: (cat: string) => void;
  // callbacks
  onRefresh: () => void;
  /** True when the last load hit a network/timeout error (vs a genuine empty result). */
  loadFailed: boolean;
  handleAddToCart: (productId: string) => Promise<void>;
  handleSetQty: (productId: string, next: number) => Promise<void>;
  handleAdjustQty: (productId: string, delta: number) => Promise<void>;
  handleRemoveFromCart: (productId: string) => Promise<void>;
  handleClearCart: () => Promise<void>;
  handleReorder: (orderId?: string) => Promise<void>;
  buy: (productId: string) => Promise<void>;
  addOrderItems: (productId: string) => Promise<void>;
  load: () => Promise<void>;
}

const HomeCtx = createContext<HomeContextValue | null>(null);

export function useHome(): HomeContextValue {
  const ctx = useContext(HomeCtx);
  if (!ctx) throw new Error('useHome must be used inside HomeProvider');
  return ctx;
}

export function HomeProvider({ children }: { children: ReactNode }) {
  const { colors, isDark } = useTheme();
  const { mode: serviceMode, setMode: setServiceMode } = useService();
  const { token, loading: authLoading } = useSecureAuth();
  // Match CartProvider's stable buyer subject. If a token cannot be decoded,
  // scope its local history to that session rather than sharing it globally.
  const buyerId = buyerIdFromAccessToken(token);
  const buyerScope = token ? (buyerId ? `buyer:${buyerId}` : `session:${token}`) : null;
  // Serviceability's city slug: the address picker only writes LocationContext,
  // so without this Home would keep the previous city's store/catalog forever.
  const { citySlug: locCitySlug, serviceable: locServiceable, lat: locLat, lng: locLng } = useLocation();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState('');
  const [storeId, setStoreId] = useState('');
  const [citySlug, setCitySlug] = useState('gurgaon');
  const [cities, setCities] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [lastOrder, setLastOrder] = useState<any>(null);
  const [recentOrdersScope, setRecentOrdersScope] = useState<string | null>(null);
  // Pending history is buyer-owned. A token refresh for the same subject keeps
  // it; logout or a different subject drops it.
  const pendingOrderRef = useRef<{ scope: string; order: any } | null>(null);
  const activeBuyerScopeRef = useRef<string | null>(buyerScope);
  activeBuyerScopeRef.current = buyerScope;
  const orderHistoryRequestRef = useRef(0);
  const isCurrentBuyerScope = useCallback(
    (scope: string | null, requestId?: number) =>
      activeBuyerScopeRef.current === scope &&
      (requestId === undefined || orderHistoryRequestRef.current === requestId),
    [],
  );

  // Hide old-account state immediately during render, then physically clear it
  // and invalidate pending reads as soon as the auth subject changes.
  const previousBuyerScopeRef = useRef<string | null>(buyerScope);
  useEffect(() => {
    const changed = previousBuyerScopeRef.current !== buyerScope;
    previousBuyerScopeRef.current = buyerScope;
    if (changed) {
      orderHistoryRequestRef.current += 1;
      pendingOrderRef.current = null;
      setRecentOrders([]);
      setLastOrder(null);
    }
    setRecentOrdersScope(buyerScope);
  }, [buyerScope]);
  const visibleRecentOrders = recentOrdersScope === buyerScope ? recentOrders : [];
  const visibleLastOrder = recentOrdersScope === buyerScope ? lastOrder : null;
  const { cart, cartCount, cartItems, addToCart, setQty, adjustQty, removeFromCart, clearCart, reorder } = useCart();
  const [feed, setFeed] = useState<any>(null);
  const [popularIds, setPopularIds] = useState<string[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [selectedStore, setSelectedStore] = useState<any>(null);

  const api = useBuyerApi();
  const addItemsInFlight = useRef(new Set<string>());
  const quickBuyInFlight = useRef(new Set<string>());
  const { loadProducts, loadStores } = useCatalog();

  const load = useCallback(async () => {
    const requestScope = buyerScope;
    const requestId = ++orderHistoryRequestRef.current;
    const isCurrent = () => isCurrentBuyerScope(requestScope, requestId);
    setLoading(true);
    // Swallowed per-request failures below would otherwise render as the
    // "Nothing matched that" empty state while the backend is simply down.
    let networkDown = false;
    const track = (e: unknown) => {
      if (normalizeError(e).retryable) networkDown = true;
    };
    try {
      await api.me().catch(() => null);
      if (!isCurrent()) return;
      const cityList = await api.listCities().catch((e) => { track(e); return []; });
      if (!isCurrent()) return;
      setCities(cityList);
      const city = cityList.find((c: any) => c.slug === citySlug) ?? cityList[0] ?? null;
      if (city) setCitySlug(city.slug);
      // Never load a shelf for an address we cannot deliver to.
      if (locServiceable === false) {
        setStoreId('');
        setLoadFailed(false);
        return;
      }
      const sid = (city?.defaultStoreId as string | undefined) || storeId || '';
      setStoreId(sid);
      if (sid) {
        try {
          await loadProducts(sid, '', category);
        } catch (e) {
          track(e);
          throw e;
        }
        if (!isCurrent()) return;
      }
      await loadStores().catch((e) => { track(e); return []; });
      if (!isCurrent()) return;
      // A signed-out provider has no history scope and must not retain or
      // request any account's private order data.
      const orders = requestScope
        ? await api.loadOrders().catch((e) => { track(e); return null; })
        : null;
      if (!isCurrent()) return;
      // A failed optional history read is not the same as a verified empty list.
      // Keep only this buyer's last confirmed orders so Buy Again can recover offline.
      if (orders !== null) {
        const pendingRecord = pendingOrderRef.current;
        const pending = pendingRecord?.scope === requestScope ? pendingRecord.order : null;
        const pendingIncluded = pending && orders.some((order: any) => String(order.id) === String(pending.id));
        if (pendingIncluded && pendingRecord && pendingOrderRef.current === pendingRecord) {
          pendingOrderRef.current = null;
        }
        const visibleOrders = pending && !pendingIncluded
          ? [pending, ...orders.filter((order: any) => String(order.id) !== String(pending.id))]
          : orders;
        setRecentOrdersScope(requestScope);
        setRecentOrders(visibleOrders);
        setLastOrder(visibleOrders[0] ?? null);
      }
      setStatus(serviceMode === 'grocery' && category ? `Showing ${category}` : '');
    } catch (e) {
      if (isCurrent()) setStatus(errorMessage(e));
    } finally {
      // An older buyer's request must not mutate the active buyer's loading or
      // failure state after an account switch or a newer history request.
      if (isCurrent()) {
        setLoadFailed(networkDown);
        setLoading(false);
      }
    }
  }, [api, citySlug, storeId, category, serviceMode, loadProducts, loadStores, locServiceable, buyerScope, isCurrentBuyerScope]);

  // Auth hydrates from SecureStore asynchronously — wait for it so cold start
  // fires exactly one load (mount-load + token-load used to double-fetch every
  // home endpoint). token still triggers reloads on sign-in/out.
  const loadRef = useRef(load);
  loadRef.current = load;

  // Address → city: applied at most once per distinct city, so load()'s own
  // city correction (listCities fallback) can never ping-pong this into a
  // reload loop. A *changed* city is precisely the reload trigger: it re-derives
  // storeId, products, stock and prices for the new address.
  const locSeenRef = useRef('');
  useEffect(() => {
    if (authLoading || !locCitySlug) return;
    if (locSeenRef.current === locCitySlug) return;
    locSeenRef.current = locCitySlug;
    setCitySlug(locCitySlug);
  }, [authLoading, locCitySlug]);

  useEffect(() => {
    if (authLoading) return;
    void loadRef.current();
  }, [authLoading, token, citySlug]);

  useEffect(() => {
    // /feed/home requires auth. Without the gate a cold start fetches before
    // SecureStore hydration, 401s, and — because the failure leaves feed null —
    // the effect never re-runs: food home keeps no "For you" all session.
    if (authLoading) return;
    if (!token) { setFeed(null); return; }
    if (feed) return;
    void (async () => {
      try { setFeed(await api.getHomeFeed()); } catch { /* not available */ }
    })();
  }, [api, feed, token, authLoading]);

  // Store-wide popularity (real units-sold ranking, not a personalisation
  // claim). Keyed on the store so a category filter — which re-runs load() —
  // never refetches it. Grocery only: food home already has its own feed.
  // Failure leaves [] here and touches nothing else: one broken endpoint
  // costs the rail, not the shelf.
  const loadPopular = useCallback(async () => {
    if (serviceMode !== 'grocery' || !storeId) { setPopularIds([]); return; }
    try {
      const recs = await api.raw.listStoreRecommendations(storeId, { limit: 12 });
      setPopularIds((Array.isArray(recs) ? recs : []).map((r: unknown) => String((r as { id: unknown }).id)));
    } catch {
      setPopularIds([]);
    }
  }, [api, storeId, serviceMode]);

  useEffect(() => {
    if (authLoading) return;
    void loadPopular();
  }, [authLoading, loadPopular]);

  // Real promo codes for the hero. Deps are auth-only, so an empty result or
  // a failure settles instead of refetching into a loop; onRefresh revalidates.
  const loadPromos = useCallback(async () => {
    if (!token) { setPromos([]); return; }
    try {
      const r = await api.raw.listPromos({ limit: 3 });
      const items = Array.isArray(r) ? r : ((r as { items?: PromoCode[] }).items ?? []);
      setPromos(items);
    } catch {
      /* hero keeps its static copy — a missing promo wire is not an error */
    }
  }, [api, token]);

  useEffect(() => {
    if (authLoading) return;
    void loadPromos();
  }, [authLoading, loadPromos]);

  const onRefresh = useCallback(() => {
    // Drop the cached feed so pull-to-refresh revalidates it (effect above
    // refetches when feed goes null) instead of serving a stale rail forever.
    setFeed(null);
    void loadPromos();
    void loadPopular();
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load, loadPromos, loadPopular]);

  const handleAddToCart = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const cartStoreId = cart?.storeId;
      if (cartStoreId && cartStoreId !== storeId) {
        Alert.alert('Different store', 'Your cart has items from another store. Clear cart and add from this store?', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Clear & add',
            onPress: () => {
              void (async () => {
                await clearCart();
                await addToCart(storeId, productId);
                toast('success', 'Added to cart');
              })();
            },
          },
        ]);
        return;
      }
      try {
        await addToCart(storeId, productId);
        toast('success', 'Added to cart');
      } catch (e) {
        toast('error', 'Failed to add to cart');
        setStatus(errorMessage(e));
      }
    },
    [addToCart, storeId, cart, clearCart],
  );

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      try {
        await setQty(productId, Math.min(Math.max(next, 0), 99));
        toast('info', next === 0 ? 'Removed from cart' : `Qty → ${next}`);
      } catch (e) {
        toast('error', 'Failed to update quantity');
        setStatus(errorMessage(e));
      }
    },
    [setQty],
  );
  const handleAdjustQty = useCallback(
    async (productId: string, delta: number) => {
      try {
        await adjustQty(productId, delta);
      } catch (e) {
        toast('error', 'Failed to update quantity');
        setStatus(errorMessage(e));
      }
    },
    [adjustQty],
  );

  const handleRemoveFromCart = useCallback(
    async (productId: string) => {
      try { await removeFromCart(productId); toast('info', 'Removed from cart'); }
      catch (e) { toast('error', 'Failed to remove from cart'); setStatus(errorMessage(e)); }
    },
    [removeFromCart],
  );

  const handleClearCart = useCallback(async () => {
    try { await clearCart(); toast('info', 'Cart cleared'); }
    catch (e) { setStatus(errorMessage(e)); }
  }, [clearCart]);

  const handleReorder = useCallback(
    async (orderId?: string) => {
      setLoading(true);
      try { await reorder(orderId); toast('success', 'Reordered!'); }
      catch (e) { setStatus(errorMessage(e)); }
      finally { setLoading(false); }
    },
    [reorder],
  );

  const buy = useCallback(
    async (productId: string) => {
      const requestScope = buyerScope;
      if (!storeId || !requestScope || !buyerId) {
        setStatus('Sign in before placing an order');
        return;
      }
      if (locLat == null || locLng == null) {
        setStatus('Select a delivery location before buying.');
        return;
      }
      if (locServiceable !== true) {
        setStatus('Check delivery availability at this location before buying.');
        return;
      }
      const inFlightKey = `${requestScope}:${storeId}:${productId}`;
      if (quickBuyInFlight.current.has(inFlightKey)) return;
      quickBuyInFlight.current.add(inFlightKey);
      setLoading(true);
      try {
        // A fresh intentional purchase gets a new key; ambiguous failure or
        // process death replays the same persisted key and server order.
        const delivery = { lat: locLat, lng: locLng };
        const requestKey = await getOrCreateQuickBuyKey(AsyncStorage, buyerId, storeId, productId, delivery);
        const { order: full, paymentPending } = await runBuy(
          {
            ...api.raw,
            openRazorpay: (opts) => RazorpayCheckout.open(opts),
          },
          storeId,
          productId,
          requestKey,
          delivery,
        );
        // A real PSP callback is not proof that the order was paid. Keep the
        // retry identity until the server's payment confirmation is visible.
        if (!paymentPending) {
          try {
            await clearQuickBuyKey(AsyncStorage, buyerId, storeId, productId);
          } catch {
            // The confirmed order still exists; do not invent a new key.
            logEvent('order.quick_buy_key_clear_failed', { orderId: full.id });
          }
        }
        if (!isCurrentBuyerScope(requestScope)) return;
        const pendingRecord = { scope: requestScope, order: full };
        pendingOrderRef.current = pendingRecord;
        setRecentOrdersScope(requestScope);
        setRecentOrders((current) => [full, ...current.filter((order: any) => String(order.id) !== String(full.id))]);
        setLastOrder(full);
        const orders = await api.loadOrders().catch(() => null);
        if (!isCurrentBuyerScope(requestScope)) return;
        if (orders !== null) {
          const pendingIncluded = orders.some((order: any) => String(order.id) === String(full.id));
          if (pendingIncluded && pendingOrderRef.current === pendingRecord) pendingOrderRef.current = null;
          const visibleOrders = pendingIncluded
            ? orders
            : [full, ...orders.filter((order: any) => String(order.id) !== String(full.id))];
          setRecentOrdersScope(requestScope);
          setRecentOrders(visibleOrders);
          setLastOrder(visibleOrders.find((order: any) => String(order.id) === String(full.id)) ?? visibleOrders[0] ?? full);
        }
        if (paymentPending) {
          toast('info', 'Payment submitted. Check Orders for confirmation.');
          setStatus('Awaiting payment confirmation. Do not pay again until the order updates.');
          logEvent('order.payment_pending', { orderId: full.id, productId, storeId });
        } else {
          toast('success', 'Order placed!');
          logEvent('order.placed', { orderId: full.id, productId, storeId });
        }
      } catch (e) {
        if (!isCurrentBuyerScope(requestScope)) return;
        toast('error', 'Order failed');
        setStatus(errorMessage(e));
        logEvent('order.failed', { productId, storeId, error: errorMessage(e) });
      } finally {
        quickBuyInFlight.current.delete(inFlightKey);
        if (isCurrentBuyerScope(requestScope)) setLoading(false);
      }
    },
    [api, storeId, buyerScope, buyerId, locLat, locLng, locServiceable, isCurrentBuyerScope],
  );

  const addOrderItems = useCallback(
    async (productId: string) => {
      const requestScope = buyerScope;
      const open = visibleRecentOrders.find((order) =>
        ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED'].includes(String(order.status)),
      );
      if (!requestScope || !open) return;
      const orderId = String(open.id);
      const inFlightKey = `${requestScope}:${orderId}:${productId}:1`;
      if (addItemsInFlight.current.has(inFlightKey)) return;
      addItemsInFlight.current.add(inFlightKey);
      setLoading(true);
      try {
        // Persist before sending stock/payment-affecting work. Ambiguous
        // timeouts must replay the same server mutation, not create a new one.
        const idempotencyKey = await getOrCreateAddItemsRequestKey(
          AsyncStorage,
          orderId,
          productId,
          1,
        );
        // The buyer may sign out while SecureStore/AsyncStorage is resolving.
        // Never send an old buyer's order mutation using the next buyer's token.
        if (!isCurrentBuyerScope(requestScope)) return;
        const o = await api.addOrderItems(
          orderId,
          [{ productId, quantity: 1 }],
          { idempotencyKey },
        );
        // Server success is durable even if the user switched accounts while
        // the request was in flight, so clean up the exact request key first.
        await clearAddItemsRequestKey(AsyncStorage, orderId, productId, 1).catch(() => undefined);
        if (!isCurrentBuyerScope(requestScope)) return;

        const pendingRecord = { scope: requestScope, order: o };
        pendingOrderRef.current = pendingRecord;
        setRecentOrdersScope(requestScope);
        setRecentOrders((current) => [o, ...current.filter((order: any) => String(order.id) !== String(o.id))]);
        setLastOrder(o);

        const orders = await api.loadOrders().catch(() => null);
        if (!isCurrentBuyerScope(requestScope)) return;
        if (orders !== null) {
          const pendingIncluded = orders.some((order: any) => String(order.id) === String(o.id));
          if (pendingIncluded && pendingOrderRef.current === pendingRecord) pendingOrderRef.current = null;
          const visibleOrders = pendingIncluded
            ? orders
            : [o, ...orders.filter((order: any) => String(order.id) !== String(o.id))];
          setRecentOrdersScope(requestScope);
          setRecentOrders(visibleOrders);
          setLastOrder(visibleOrders.find((order: any) => String(order.id) === String(o.id)) ?? visibleOrders[0] ?? o);
        }
        const sec = Math.ceil(((o as any).addItemsWindowMsRemaining ?? 0) / 1000);
        toast('success', `Added to order · ${sec}s left`);
        setStatus(
          `Added +${o.addedPaisa ?? '?'}p · total ${o.totalPaisa}p` +
            (o.paymentAmountPaisa != null ? ` · pay ${o.paymentAmountPaisa}p` : '') +
            ` · ${sec}s left`,
        );
      } catch (e) {
        if (isTerminalAddItemsError(e)) {
          await clearAddItemsRequestKey(AsyncStorage, orderId, productId, 1).catch(() => undefined);
        }
        // Keep the key on timeout/network/recoverable saga failures. Retry the
        // same idempotent request when the buyer explicitly taps again.
        if (isCurrentBuyerScope(requestScope)) setStatus(errorMessage(e));
      } finally {
        addItemsInFlight.current.delete(inFlightKey);
        if (isCurrentBuyerScope(requestScope)) {
          setLoading(addItemsInFlight.current.size > 0);
        }
      }
    },
    [api, visibleRecentOrders, buyerScope, isCurrentBuyerScope],
  );

  return (
    <HomeCtx.Provider
      value={{
        serviceMode, status, loading, refreshing, category, storeId, citySlug,
        cities, recentOrders: visibleRecentOrders, lastOrder: visibleLastOrder, feed, popularIds, promos,
        selectedProduct, selectedStore,
        cart, cartCount, cartItems, api, colors, isDark, loadFailed,
        setServiceMode, setSelectedProduct, setSelectedStore, setLoading, setStatus,
        setCitySlug, setStoreId, setCategory,
        onRefresh, handleAddToCart, handleSetQty, handleAdjustQty, handleRemoveFromCart,
        handleClearCart, handleReorder, buy, addOrderItems, load,
      }}
    >
      {children}
    </HomeCtx.Provider>
  );
}
