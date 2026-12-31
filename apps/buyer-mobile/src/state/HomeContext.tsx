/**
 * HomeContext — extracted from HomeScreen (P2-01, G4 refined).
 * Owns UI state + callbacks; delegates catalog data to CatalogContext.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearAddItemsRequestKey,
  getOrCreateAddItemsRequestKey,
  isTerminalAddItemsError,
} from '../domain/addItemsIdempotency';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { formatPaisa } from '../components/PriceText';
import { useBuyerApi, errorMessage, normalizeError } from '../hooks/useBuyerApi';
import { isTransientStatus } from '../infrastructure/retryingFetch';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { useBuyerId } from './SecureAuthProvider';
import { useLocation } from '../state/LocationContext';
import { runBuy } from '../domain/checkout';
import type { ServiceMode } from '../components/ServiceSwitcher';
import { useService } from './ServiceContext';
import { toast } from '../components/ToastContainer';
import { logEvent } from '../observability/logger';
import type { PromoCode } from '@faltu/api-client';

function isRetryableHomeRead(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return false;
  if (!(error instanceof Error) || 'code' in error) return normalizeError(error).retryable;
  if ('status' in error && typeof error.status === 'number') return isTransientStatus(error.status);
  // Android may wrap the transport reason in a Java exception after Expo's prefix.
  const interrupted = /^fetch failed:/i.test(error.message) &&
    /\b(?:unexpected end of stream|failed to connect|connection (?:reset|refused))\b/i.test(error.message);
  return interrupted || normalizeError(error).retryable;
}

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
  const { t } = useLocale();
  const { mode: serviceMode, setMode: setServiceMode } = useService();
  const { token, loading: authLoading } = useSecureAuth();
  const buyerId = useBuyerId();
  const buyerScope = token && buyerId ? `buyer:${buyerId}` : null;
  // Serviceability's city slug: the address picker only writes LocationContext,
  // so without this Home would keep the previous city's store/catalog forever.
  const { citySlug: locCitySlug, serviceable: locServiceable, lat, lng, serviceableStoreIds } = useLocation();
  const hasPin = lat != null && lng != null;
  const pinUnconfirmed = hasPin && (locServiceable !== true || !locCitySlug);
  const eligibilityKey = JSON.stringify(serviceableStoreIds == null ? null : [...serviceableStoreIds].map(String).sort());
  const locationScope = useMemo(() => ({}), [lat, lng, locCitySlug, locServiceable, eligibilityKey]);
  const loadScope = useMemo(() => ({}), [locationScope, token, authLoading]);
  const activeLoadScope = useRef<object | null>(null);
  useLayoutEffect(() => {
    activeLoadScope.current = loadScope;
    return () => { activeLoadScope.current = null; };
  }, [loadScope]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const refreshOwner = useRef<object | null>(null);
  const [refreshScope, setRefreshScope] = useState<object | null>(null);
  const refreshing = refreshScope === loadScope;
  const [category, setCategory] = useState('');
  const [storeSelection, setStoreSelection] = useState<{ scope: object; id: string } | null>(null);
  const storeId = !pinUnconfirmed && locServiceable !== false && storeSelection?.scope === loadScope ? storeSelection.id : '';
  const setStoreId = useCallback((id: string) => {
    if (activeLoadScope.current === loadScope) setStoreSelection({ scope: loadScope, id });
  }, [loadScope]);
  const [browseCitySlug, setCitySlug] = useState('');
  const citySlug = locCitySlug ?? browseCitySlug;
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
  const [optionalRefresh, setOptionalRefresh] = useState(0);
  const accountReadScope = useMemo(() => ({}), [token, authLoading, optionalRefresh]);
  const feedReadScope = useMemo(() => ({}), [accountReadScope, locationScope]);
  const popularReadScope = useMemo(() => ({}), [accountReadScope, locationScope, storeId, serviceMode, locServiceable]);
  const [feedResult, setFeed] = useState<{ scope: object; value: any } | null>(null);
  const [popularResult, setPopularIds] = useState<{ scope: object; value: string[] } | null>(null);
  const [promoResult, setPromos] = useState<{ scope: object; value: PromoCode[] } | null>(null);
  const feed = !authLoading && token && !pinUnconfirmed && locServiceable !== false && feedResult?.scope === feedReadScope ? feedResult.value : null;
  const promos = !authLoading && token && promoResult?.scope === accountReadScope ? promoResult.value : [];
  const popularIds = !authLoading && token && serviceMode === 'grocery' && storeId && locServiceable !== false &&
    popularResult?.scope === popularReadScope ? popularResult.value : [];
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [selectedStore, setSelectedStore] = useState<any>(null);

  const api = useBuyerApi();
  const addItemsInFlight = useRef(new Set<string>());
  const { loadProducts, loadStores } = useCatalog();

  const load = useCallback(async () => {
    if (activeLoadScope.current !== loadScope) return;
    const requestScope = buyerScope;
    const requestId = ++orderHistoryRequestRef.current;
    const isCurrent = () => activeLoadScope.current === loadScope && isCurrentBuyerScope(requestScope, requestId);
    setLoading(true);
    // Swallowed per-request failures below would otherwise render as the
    // "Nothing matched that" empty state while the backend is simply down.
    let networkDown = false;
    const track = (e: unknown) => {
      // Guests already see the global network warning and need the sign-in card.
      if (token && isRetryableHomeRead(e)) networkDown = true;
    };
    try {
      await api.me().catch(() => null);
      if (!isCurrent()) return;
      const cityList = await api.listCities().catch((e) => { track(e); return []; });
      if (!isCurrent()) return;
      setCities(cityList);
      // Only an explicitly selected or location-confirmed city may drive
      // inventory. The city directory is not a default-city selection policy.
      const city = citySlug ? cityList.find((c: any) => c.slug === citySlug) ?? null : null;
      if (locServiceable === false || pinUnconfirmed) {
        setStoreId('');
        setStatus('');
        return;
      }
      const candidate = String(city?.defaultStoreId ?? '');
      const eligible = serviceableStoreIds == null || serviceableStoreIds.map(String).includes(candidate);
      const sid = eligible ? candidate : '';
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
      setStatus(serviceMode === 'grocery' && category ? t('home.showingCategory').replace('{category}', category) : '');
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
  }, [api, token, citySlug, storeId, category, serviceMode, loadProducts, loadStores, locServiceable, locCitySlug, hasPin, pinUnconfirmed, serviceableStoreIds, loadScope, setStoreId, buyerScope, isCurrentBuyerScope, t]);

  // Auth hydrates from SecureStore asynchronously — wait for it so cold start
  // fires exactly one load (mount-load + token-load used to double-fetch every
  // home endpoint). token still triggers reloads on sign-in/out.
  const loadRef = useRef(load);
  loadRef.current = load;

  // A new pin or serviceability result starts a fresh load even in the same city.
  // Derived citySlug uses the confirmed location directly, avoiding a second
  // state-sync reload for that address.
  useEffect(() => {
    if (authLoading) return;
    void loadRef.current();
  }, [authLoading, token, citySlug, locationScope]);

  // Optional rails are independently scoped and may fail without hiding the
  // catalog. Neither a null response nor a failed request triggers a loop.
  useEffect(() => {
    setFeed(null);
    if (authLoading || !token || pinUnconfirmed || locServiceable === false) return;
    let active = true;
    void api.getHomeFeed()
      .then((value) => { if (active) setFeed({ scope: feedReadScope, value }); })
      .catch(() => { /* optional feed */ });
    return () => { active = false; };
  }, [api, token, authLoading, feedReadScope, pinUnconfirmed, locServiceable]);

  useEffect(() => {
    setPopularIds(null);
    if (authLoading || !token || serviceMode !== 'grocery' || !storeId || locServiceable === false) return;
    let active = true;
    void api.raw.listStoreRecommendations(storeId, { limit: 12 })
      .then((rows) => {
        if (active) setPopularIds({
          scope: popularReadScope,
          value: (Array.isArray(rows) ? rows : [])
            .filter((row) => String(row.storeId) === storeId)
            .map((row) => String(row.id)),
        });
      })
      .catch(() => { /* optional popularity rail */ });
    return () => { active = false; };
  }, [api, token, authLoading, serviceMode, storeId, locServiceable, popularReadScope]);

  useEffect(() => {
    setPromos(null);
    if (authLoading || !token) return;
    let active = true;
    void api.raw.listPromos({ limit: 3 })
      .then((r) => {
        const items = Array.isArray(r) ? r : ((r as { items?: PromoCode[] }).items ?? []);
        if (active) setPromos({ scope: accountReadScope, value: items });
      })
      .catch(() => { /* optional promo rail */ });
    return () => { active = false; };
  }, [api, token, authLoading, accountReadScope]);

  const onRefresh = useCallback(() => {
    if (activeLoadScope.current !== loadScope) return;
    const owner = {};
    refreshOwner.current = owner;
    // Explicit generation also refreshes a previously null/failed feed.
    setOptionalRefresh((generation) => generation + 1);
    setRefreshScope(loadScope);
    void load().finally(() => {
      if (refreshOwner.current !== owner) return;
      refreshOwner.current = null;
      if (activeLoadScope.current === loadScope) setRefreshScope(null);
    });
  }, [load, loadScope]);

  const handleAddToCart = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const cartStoreId = cart?.storeId;
      if (cartStoreId && cartStoreId !== storeId) {
        Alert.alert(t('cart.differentStoreTitle'), t('cart.differentStoreBody'), [
          { text: t('cart.cancel'), style: 'cancel' },
          {
            text: t('cart.clearAndAdd'),
            onPress: () => {
              void (async () => {
                await clearCart();
                await addToCart(storeId, productId);
                toast('success', t('cart.added'));
              })();
            },
          },
        ]);
        return;
      }
      try {
        await addToCart(storeId, productId);
        toast('success', t('cart.added'));
      } catch (e) {
        toast('error', t('cart.addFailed'));
        setStatus(errorMessage(e));
      }
    },
    [addToCart, storeId, cart, clearCart, t],
  );

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      try {
        await setQty(productId, Math.min(Math.max(next, 0), 99));
        toast('info', next === 0 ? t('cart.removed') : t('cart.quantity').replace('{count}', String(next)));
      } catch (e) {
        toast('error', t('cart.qtyUpdateFailed'));
        setStatus(errorMessage(e));
      }
    },
    [setQty, t],
  );
  const handleAdjustQty = useCallback(
    async (productId: string, delta: number) => {
      try {
        await adjustQty(productId, delta);
      } catch (e) {
        toast('error', t('cart.qtyUpdateFailed'));
        setStatus(errorMessage(e));
      }
    },
    [adjustQty, t],
  );

  const handleRemoveFromCart = useCallback(
    async (productId: string) => {
      try { await removeFromCart(productId); toast('info', t('cart.removed')); }
      catch (e) { toast('error', t('cart.removeFailed')); setStatus(errorMessage(e)); }
    },
    [removeFromCart, t],
  );

  const handleClearCart = useCallback(async () => {
    try { await clearCart(); toast('info', t('cart.clearSuccess')); }
    catch (e) { setStatus(errorMessage(e)); }
  }, [clearCart, t]);

  const handleReorder = useCallback(
    async (orderId?: string) => {
      setLoading(true);
      try { await reorder(orderId); toast('success', t('cart.reordered')); }
      catch (e) { setStatus(errorMessage(e)); }
      finally { setLoading(false); }
    },
    [reorder, t],
  );

  // Direct prepaid quick-buy is deliberately disabled by the checkout domain.
  // Retain the context interface for older callers, without opening a PSP,
  // writing a retry key, or manufacturing a successful order in history.
  const buy = useCallback(
    async (productId: string) => {
      try {
        await runBuy(api.raw, storeId, productId);
      } catch (e) {
        if (!isCurrentBuyerScope(buyerScope)) return;
        setStatus(errorMessage(e));
        toast('info', t('cart.payMethodHint'));
      }
    },
    [api, storeId, buyerScope, isCurrentBuyerScope, t],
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
        toast('success', t('cart.addedToOrder').replace('{seconds}', String(sec)));
        const addedLabel = o.addedPaisa != null ? formatPaisa(o.addedPaisa) : null;
        const totalLabel = formatPaisa(o.totalPaisa);
        const secondsLabel = String(sec);
        if (o.paymentAmountPaisa != null) {
          const payLabel = formatPaisa(o.paymentAmountPaisa);
          setStatus(
            addedLabel != null
              ? t('home.orderUpdatedPay')
                  .replace('{added}', addedLabel)
                  .replace('{total}', totalLabel)
                  .replace('{pay}', payLabel)
                  .replace('{seconds}', secondsLabel)
              : t('home.orderUpdatedPayUnknown')
                  .replace('{total}', totalLabel)
                  .replace('{pay}', payLabel)
                  .replace('{seconds}', secondsLabel),
          );
        } else {
          setStatus(
            addedLabel != null
              ? t('home.orderUpdated')
                  .replace('{added}', addedLabel)
                  .replace('{total}', totalLabel)
                  .replace('{seconds}', secondsLabel)
              : t('home.orderUpdatedUnknown')
                  .replace('{total}', totalLabel)
                  .replace('{seconds}', secondsLabel),
          );
        }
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
    [api, visibleRecentOrders, buyerScope, isCurrentBuyerScope, t],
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
