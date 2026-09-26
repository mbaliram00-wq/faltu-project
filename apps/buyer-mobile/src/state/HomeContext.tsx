/**
 * HomeContext — extracted from HomeScreen (P2-01, G4 refined).
 * Owns UI state + callbacks; delegates catalog data to CatalogContext.
 */
import React, { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { runBuy } from '../domain/checkout';
import type { ServiceMode } from '../components/ServiceSwitcher';
import { useService } from './ServiceContext';
import { toast } from '../components/ToastContainer';
import { logEvent } from '../observability/logger';

export interface HomeContextValue {
  serviceMode: ServiceMode;
  status: string;
  loading: boolean;
  refreshing: boolean;
  query: string;
  category: string;
  storeId: string;
  citySlug: string;
  cities: any[];
  recentOrders: any[];
  lastOrder: any;
  favorites: any[];
  feed: any;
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
  setQuery: (q: string) => void;
  setSelectedProduct: (p: any) => void;
  setSelectedStore: (s: any) => void;
  setLoading: (v: boolean) => void;
  setStatus: (s: string) => void;
  setCitySlug: (slug: string) => void;
  setStoreId: (id: string) => void;
  setCategory: (cat: string) => void;
  // callbacks
  onRefresh: () => void;
  handleAddToCart: (productId: string) => Promise<void>;
  handleSetQty: (productId: string, next: number) => Promise<void>;
  handleRemoveFromCart: (productId: string) => Promise<void>;
  handleClearCart: () => Promise<void>;
  handleReorder: (orderId?: string) => Promise<void>;
  toggleFavorite: (productId: string) => Promise<void>;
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
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [storeId, setStoreId] = useState('');
  const [citySlug, setCitySlug] = useState('gurgaon');
  const [cities, setCities] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [lastOrder, setLastOrder] = useState<any>(null);
  const { cart, cartCount, cartItems, addToCart, setQty, removeFromCart, clearCart, reorder } = useCart();
  const [favorites, setFavorites] = useState<any[]>([]);
  const [feed, setFeed] = useState<any>(null);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [selectedStore, setSelectedStore] = useState<any>(null);

  const api = useBuyerApi();
  const { loadProducts, loadStores } = useCatalog();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me().catch(() => null);
      const cityList = await api.listCities().catch(() => []);
      setCities(cityList);
      const city = cityList.find((c: any) => c.slug === citySlug) ?? cityList[0] ?? null;
      if (city) setCitySlug(city.slug);
      const sid = (city?.defaultStoreId as string | undefined) || storeId || '';
      setStoreId(sid);
      if (sid) await loadProducts(sid, query, category);
      await loadStores().catch(() => []);
      const orders = await api.loadOrders().catch(() => []);
      setRecentOrders(orders);
      if (orders[0]) setLastOrder(orders[0]);
      const favs = await api.listFavorites(storeId || undefined).catch(() => ({ items: [] }));
      setFavorites(favs.items ?? []);
      setStatus(category ? `Showing ${category}` : '');
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [api, citySlug, storeId, query, category, loadProducts, loadStores]);

  useEffect(() => {
    void load();
    // ponytail: mount-only; load() writes storeId so cannot live in deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auth hydrates from SecureStore asynchronously — reload once the token
  // arrives so the first paint is not stuck in guest mode.
  const { token } = useSecureAuth();
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (token) void loadRef.current();
  }, [token]);

  useEffect(() => {
    if (!feed) {
      void (async () => {
        try { setFeed(await api.getHomeFeed()); } catch { /* not available */ }
      })();
    }
  }, [api, feed]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const handleAddToCart = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const cartStoreId = cart?.storeId;
      if (cartStoreId && cartStoreId !== storeId) {
        Alert.alert('Different store', 'Your cart has items from another store. Clear cart and add from this store?', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Clear & add',
            onPress: async () => { await clearCart(); await addToCart(storeId, productId); toast('success', 'Added to cart'); },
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

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const isFav = favorites.some((f) => f.productId === productId);
      try {
        const list = isFav ? await api.removeFavorite(productId) : await api.addFavorite(storeId, productId);
        setFavorites(list.items);
        toast(isFav ? 'info' : 'success', isFav ? 'Removed from favorites' : 'Saved to favorites');
      } catch (e) { setStatus(errorMessage(e)); }
    },
    [api, storeId, favorites],
  );

  const buy = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      setLoading(true);
      try {
        const full = await runBuy(api.raw, storeId, productId);
        setLastOrder(full);
        const orders = await api.loadOrders().catch(() => []);
        setRecentOrders(orders);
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
        setLastOrder(o);
        const orders = await api.loadOrders().catch(() => []);
        setRecentOrders(orders);
        const sec = Math.ceil(((o as any).addItemsWindowMsRemaining ?? 0) / 1000);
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
        serviceMode, status, loading, refreshing, query, category, storeId, citySlug,
        cities, recentOrders, lastOrder, favorites, feed, selectedProduct, selectedStore,
        cart, cartCount, cartItems, api, colors, isDark,
        setServiceMode, setQuery, setSelectedProduct, setSelectedStore, setLoading, setStatus,
        setCitySlug, setStoreId, setCategory,
        onRefresh, handleAddToCart, handleSetQty, handleRemoveFromCart,
        handleClearCart, handleReorder, toggleFavorite, buy, addOrderItems, load,
      }}
    >
      {children}
    </HomeCtx.Provider>
  );
}
