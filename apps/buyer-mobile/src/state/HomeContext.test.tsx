/**
 * HomeContext structural tests + feed/auth regressions.
 *
 * Feed gate regression: a cold-start fetch before SecureStore hydration 401s,
 * and because the failure leaves feed null the effect never re-ran — food home
 * kept no "For you" for the whole session. These tests pin the gate.
 * Status-mode regression: load()'s tail used to say "Showing <cat>" in food
 * mode too, where the category rail doesn't exist.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';

const mocks = vi.hoisted(() => {
  const api = {
    me: vi.fn(async () => null),
    listCities: vi.fn(async () => []),
    loadOrders: vi.fn(async () => []),
    listFavorites: vi.fn(async () => ({ items: [] })),
    getHomeFeed: vi.fn(async () => null),
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    raw: {},
  };
  return {
    api,
    token: '' as string,
    authLoading: false,
    mode: 'grocery' as 'grocery' | 'food',
    // LocationContext drives the address → city reload (D3).
    citySlug: null as string | null,
  };
});

// HomeContext imports { Alert } from react-native; RN's flow-typed entry can't
// be parsed by vite, and nothing RN renders in these tests (Probe returns null).
vi.mock('react-native', () => ({ Alert: { alert: vi.fn() } }));
vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
}));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => mocks.api,
  errorMessage: (e: unknown) => (e as Error)?.message ?? String(e),
  normalizeError: () => ({ retryable: false }),
}));
vi.mock('../state/SecureAuthProvider', () => ({
  useSecureAuth: () => ({ token: mocks.token, loading: mocks.authLoading, setToken: vi.fn(), clearToken: vi.fn() }),
}));
vi.mock('../state/CartProvider', () => ({
  useCart: () => ({
    cart: null, cartCount: 0, cartItems: {},
    addToCart: vi.fn(), setQty: vi.fn(), removeFromCart: vi.fn(), clearCart: vi.fn(), reorder: vi.fn(),
  }),
}));
vi.mock('../state/CatalogContext', () => ({
  useCatalog: () => ({ loadProducts: vi.fn(async () => {}), loadStores: vi.fn(async () => {}) }),
}));
vi.mock('./ServiceContext', () => ({
  useService: () => ({ mode: mocks.mode, setMode: vi.fn() }),
}));
vi.mock('./LocationContext', () => ({
  useLocation: () => ({ citySlug: mocks.citySlug }),
}));
vi.mock('../components/ToastContainer', () => ({ toast: vi.fn() }));
vi.mock('../observability/logger', () => ({ logEvent: vi.fn() }));

import { HomeProvider, useHome, type HomeContextValue } from './HomeContext';

let ctx: HomeContextValue;
function Probe() {
  ctx = useHome();
  return null;
}
const tree = () => <HomeProvider><Probe /></HomeProvider>;

beforeEach(() => {
  mocks.token = '';
  mocks.authLoading = false;
  mocks.mode = 'grocery';
  mocks.citySlug = null;
  mocks.api.getHomeFeed.mockClear();
  mocks.api.me.mockClear();
  mocks.api.listCities.mockClear();
});

describe('home feed auth gate', () => {
  it('never fetches the feed while signed out', async () => {
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(mocks.api.getHomeFeed).not.toHaveBeenCalled();
  });

  it('waits for auth hydration even with a token present', async () => {
    mocks.token = 'tok';
    mocks.authLoading = true;
    const view = render(tree());
    await act(async () => { await Promise.resolve(); });
    expect(mocks.api.getHomeFeed).not.toHaveBeenCalled();

    mocks.authLoading = false;
    view.rerender(tree());
    await waitFor(() => expect(mocks.api.getHomeFeed).toHaveBeenCalled());
  });

  it('fetches once hydrated and signed in', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(mocks.api.getHomeFeed).toHaveBeenCalled());
  });
});

describe('load() status tail', () => {
  it('grocery keeps "Showing <category>"', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    act(() => ctx.setCategory('Dairy'));
    await waitFor(() => expect(ctx.category).toBe('Dairy'));
    await act(async () => { await ctx.load(); });
    expect(ctx.status).toBe('Showing Dairy');
  });

  it('food mode clears the status instead (no category rail exists there)', async () => {
    mocks.token = 'tok';
    mocks.mode = 'grocery';
    const view = render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    act(() => ctx.setCategory('Dairy'));
    await waitFor(() => expect(ctx.category).toBe('Dairy'));

    mocks.mode = 'food';
    view.rerender(tree());
    await act(async () => { await ctx.load(); });
    expect(ctx.status).toBe('');
  });
});

describe('address → catalog reload', () => {
  it('ignores the first location sighting (already loaded)', async () => {
    mocks.token = 'tok';
    mocks.citySlug = 'gurgaon';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    await waitFor(() => expect(mocks.api.listCities).toHaveBeenCalled());
    expect(mocks.api.listCities).toHaveBeenCalledTimes(1);
  });

  it('reloads the feed when the address city actually changes', async () => {
    mocks.token = 'tok';
    mocks.citySlug = 'gurgaon';
    const view = render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(mocks.api.listCities).toHaveBeenCalledTimes(1);

    mocks.citySlug = 'bangalore';
    view.rerender(tree());
    await waitFor(() => expect(mocks.api.listCities).toHaveBeenCalledTimes(2));
    expect(ctx.citySlug).toBe('bangalore');
  });
});

describe('HomeContext type exports', () => {
  it('HomeContextValue includes all required fields', () => {
    const c: HomeContextValue = {
      serviceMode: 'grocery',
      status: '',
      loading: false,
      refreshing: false,
      category: '',
      storeId: '',
      citySlug: 'gurgaon',
      cities: [],
      recentOrders: [],
      lastOrder: null,
      favorites: [],
      feed: null,
      selectedProduct: null,
      selectedStore: null,
      cart: null,
      cartCount: 0,
      cartItems: {},
      api: {} as any,
      colors: {} as any,
      isDark: false,
      loadFailed: false,
      setServiceMode: () => {},
      setSelectedProduct: () => {},
      setSelectedStore: () => {},
      setLoading: () => {},
      setStatus: () => {},
      setCitySlug: () => {},
      setStoreId: () => {},
      setCategory: () => {},
      onRefresh: () => {},
      handleAddToCart: async () => {},
      handleSetQty: async () => {},
      handleRemoveFromCart: async () => {},
      handleClearCart: async () => {},
      handleReorder: async () => {},
      toggleFavorite: async () => {},
      buy: async () => {},
      addOrderItems: async () => {},
      load: async () => {},
    };
    expect(c.serviceMode).toBe('grocery');
    expect(typeof c.load).toBe('function');
    expect(typeof c.handleAddToCart).toBe('function');
  });
});
