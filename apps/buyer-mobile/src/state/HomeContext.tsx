/**
 * HomeContext — extracted from HomeScreen (P2-01, G4 refined).
 * Owns UI state + callbacks; delegates catalog data to CatalogContext.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage, normalizeError } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { useLocation } from '../state/LocationContext';
import { runBuy } from '../domain/checkout';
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
  // Serviceability's city slug: the address picker only writes LocationContext,
  // so without this Home would keep the previous city's store/catalog forever.
  const { citySlug: locCitySlug, serviceable: locServiceable } = useLocation();
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState('');
  const [storeId, setStoreId] = useState('');
  const [citySlug, setCitySlug] = useState('gurgaon');
  const [cities, setCities] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [lastOrder, setLastOrder] = useState<any>(null);
  // Keep a just-confirmed order visible until the history read catches up.
  // Order creation and history indexing may complete on different requests.
  const pendingOrderRef = useRef<any>(null);
  const { cart, cartCount, cartItems, addToCart, setQty, adjustQty, removeFromCart, clearCart, reorder } = useCart();
  const [feed, setFeed] = useState<any>(null);
  const [popularIds, setPopularIds] = useState<string[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [selectedStore, setSelectedStore] = useState<any>(null);

  const api = useBuyerApi();
  const { loadProducts, loadStores } = useCatalog();

  const load = useCallback(async () => {
    setLoading(true);
    // Swallowed per-request failures below would otherwise render as the
    // "Nothing matched that" empty state while the backend is simply down.
    let networkDown = false;
    const track = (e: unknown) => {
      if (normalizeError(e).retryable) networkDown = true;
    };
    try {
      const me = await api.me().catch(() => null);
      const cityList = await api.listCities().catch((e) => { track(e); return []; });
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
      }
      await loadStores().catch((e) => { track(e); return []; });
      const orders = await api.loadOrders().catch((e) => { track(e); return null; });
      // A failed optional history read is not the same as a verified empty list.
      // Keep the last confirmed orders so Buy Again does not disappear offline.
      if (orders !== null) {
        const pending = pendingOrderRef.current;
        const pendingIncluded = pending && orders.some((order: any) => String(order.id) === String(pending.id));
        if (pendingIncluded) pendingOrderRef.current = null;
        const visibleOrders = pending && !pendingIncluded
          ? [pending, ...orders.filter((order: any) => String(order.id) !== String(pending.id))]
          : orders;
        setRecentOrders(visibleOrders);
        setLastOrder(visibleOrders[0] ?? null);
      }
      setStatus(serviceMode === 'grocery' && category ? `Showing ${category}` : '');
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setLoadFailed(networkDown);
      setLoading(false);
    }
  }, [api, citySlug, storeId, category, serviceMode, loadProducts, loadStores, locServiceable]);

  // Auth hydrates from SecureStore asynchronously — wait for it so cold start
  // fires exactly one load (mount-load + token-load used to double-fetch every
  // home endpoint). token still triggers reloads on sign-in/out.
  const { token, loading: authLoading } = useSecureAuth();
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
      if (!storeId) return;
      setLoading(true);
      try {
        const full = await runBuy(api.raw, storeId, productId);
        pendingOrderRef.current = full;
        setRecentOrders((current) => [full, ...current.filter((order: any) => String(order.id) !== String(full.id))]);
        setLastOrder(full);
        const orders = await api.loadOrders().catch(() => null);
        if (orders !== null) {
          const pendingIncluded = orders.some((order: any) => String(order.id) === String(full.id));
          if (pendingIncluded) pendingOrderRef.current = null;
          const visibleOrders = pendingIncluded
            ? orders
            : [full, ...orders.filter((order: any) => String(order.id) !== String(full.id))];
          setRecentOrders(visibleOrders);
          setLastOrder(visibleOrders.find((order: any) => String(order.id) === String(full.id)) ?? visibleOrders[0] ?? full);
        }
        toast('success', 'Order placed!');
        logEvent('order.placed', { orderId: full.id, productId, storeId });
      } catch (e) {
        toast('error', 'Order failed');
        setStatus(errorMessage(e));
        logEvent('order.failed', { productId, storeId, error: errorMessage(e) });
      } finally { setLoading(false); }
    },
    [api, storeId],
  );

  const addOrderItems = useCallback(
    async (productId: string) => {
      const open = recentOrders.find((o) => String(o.status) === 'PAYMENT_CONFIRMED');
      if (!open) return;
      setLoading(true);
      try {
        const o = await api.addOrderItems(String(open.id), [{ productId, quantity: 1 }]);
        pendingOrderRef.current = o;
        setRecentOrders((current) => [o, ...current.filter((order: any) => String(order.id) !== String(o.id))]);
        setLastOrder(o);
        const orders = await api.loadOrders().catch(() => null);
        if (orders !== null) {
          const pendingIncluded = orders.some((order: any) => String(order.id) === String(o.id));
          if (pendingIncluded) pendingOrderRef.current = null;
          const visibleOrders = pendingIncluded
            ? orders
            : [o, ...orders.filter((order: any) => String(order.id) !== String(o.id))];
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
      } catch (e) { setStatus(errorMessage(e)); }
      finally { setLoading(false); }
    },
    [api, recentOrders],
  );

  return (
    <HomeCtx.Provider
      value={{
        serviceMode, status, loading, refreshing, category, storeId, citySlug,
        cities, recentOrders, lastOrder, feed, popularIds, promos,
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
