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
    loadOrders: vi.fn(async (): Promise<any[]> => []),
    listFavorites: vi.fn(async () => ({ items: [] })),
    getHomeFeed: vi.fn(async (): Promise<any> => null),
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    addOrderItems: vi.fn(async (
      _orderId: string,
      _items: { productId: string; quantity: number }[],
      _opts: { idempotencyKey: string },
    ) => ({
      id: 'order-1',
      status: 'PAYMENT_CONFIRMED',
      totalPaisa: 12000,
      addedPaisa: 6000,
      paymentAmountPaisa: 12000,
      addItemsWindowMsRemaining: 180000,
    })),
    raw: {
      listStoreRecommendations: vi.fn(
        async (_storeId: string, _opts?: unknown): Promise<any[]> => [],
      ),
      listPromos: vi.fn(async (_opts?: unknown): Promise<any[]> => []),
    },
  };
  return {
    api,
    storage: new Map<string, string>(),
    token: '' as string,
    authLoading: false,
    mode: 'grocery' as 'grocery' | 'food',
    // LocationContext drives the address → city reload (D3).
    citySlug: null as string | null,
    lat: null as number | null,
    lng: null as number | null,
    serviceable: null as boolean | null,
    serviceableStoreIds: null as string[] | null,
    loadProducts: vi.fn(async (..._args: string[]) => {}),
    loadStores: vi.fn(async () => {}),
  };
});

// HomeContext imports React Native APIs but does not render native UI in tests.
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mocks.storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { mocks.storage.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { mocks.storage.delete(key); }),
  },
}));
vi.mock('../i18n/LocaleProvider', async () => {
  const { t } = await vi.importActual<typeof import('../i18n/account')>('../i18n/account');
  return { useLocale: () => ({ locale: 'en', t: (key: string) => t('en', key) }) };
});

vi.mock('react-native', () => ({ Alert: { alert: vi.fn() } }));
vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
}));
vi.mock('../hooks/useBuyerApi', async () => ({
  useBuyerApi: () => mocks.api,
  ...await import('../errors/normalizeError'),
}));
vi.mock('../state/SecureAuthProvider', () => ({
  useSecureAuth: () => ({ token: mocks.token, loading: mocks.authLoading, setToken: vi.fn(), clearToken: vi.fn() }),
  useBuyerId: () => mocks.token === BUYER_B_TOKEN ? 'buyer-b' : mocks.token ? 'buyer-a' : null,
}));
vi.mock('../state/CartProvider', () => ({
  useCart: () => ({
    cart: null, cartCount: 0, cartItems: {},
    addToCart: vi.fn(), setQty: vi.fn(), removeFromCart: vi.fn(), clearCart: vi.fn(), reorder: vi.fn(),
  }),
}));
vi.mock('../state/CatalogContext', () => ({
  useCatalog: () => ({ loadProducts: mocks.loadProducts, loadStores: mocks.loadStores }),
}));
vi.mock('./ServiceContext', () => ({
  useService: () => ({ mode: mocks.mode, setMode: vi.fn() }),
}));
vi.mock('./LocationContext', () => ({
  useLocation: () => ({ citySlug: mocks.citySlug, lat: mocks.lat, lng: mocks.lng, serviceable: mocks.serviceable, serviceableStoreIds: mocks.serviceableStoreIds }),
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

// Auth supplies the verified account independently of its opaque token.
const BUYER_A_TOKEN = 'opaque-session-a';
const BUYER_B_TOKEN = 'opaque-session-b';

beforeEach(() => {
  mocks.token = '';
  mocks.authLoading = false;
  mocks.mode = 'grocery';
  mocks.citySlug = null;
  mocks.lat = null;
  mocks.lng = null;
  mocks.serviceable = null;
  mocks.serviceableStoreIds = null;
  mocks.loadProducts.mockClear();
  mocks.loadStores.mockClear();
  mocks.storage.clear();
  mocks.api.addOrderItems.mockReset();
  mocks.api.addOrderItems.mockResolvedValue({
    id: 'order-1',
    status: 'PAYMENT_CONFIRMED',
    totalPaisa: 12000,
    addedPaisa: 6000,
    paymentAmountPaisa: 12000,
    addItemsWindowMsRemaining: 180000,
  } as never);
  mocks.api.getHomeFeed.mockReset().mockResolvedValue(null);
  mocks.api.me.mockClear();
  mocks.api.loadOrders.mockReset().mockResolvedValue([]);
  mocks.api.listCities.mockReset().mockResolvedValue([]);
  mocks.api.raw.listStoreRecommendations.mockReset().mockResolvedValue([]);
  mocks.api.raw.listPromos.mockReset().mockResolvedValue([]);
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

describe('home optional read isolation', () => {
  it('does not publish a delayed feed for a previous buyer', async () => {
    let resolveOld!: (value: unknown) => void;
    mocks.token = BUYER_A_TOKEN;
    mocks.api.getHomeFeed.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
    const view = render(tree());
    await waitFor(() => expect(mocks.api.getHomeFeed).toHaveBeenCalledTimes(1));

    const current = { sections: [{ items: [{ id: 'current' }] }] };
    mocks.api.getHomeFeed.mockResolvedValueOnce(current);
    mocks.token = BUYER_B_TOKEN;
    view.rerender(tree());
    expect(ctx.feed).toBeNull();
    await waitFor(() => expect(ctx.feed).toEqual(current));
    await act(async () => resolveOld({ sections: [{ items: [{ id: 'old' }] }] }));
    expect(ctx.feed).toEqual(current);
  });

  it('retries an empty feed on pull-to-refresh without looping', async () => {
    mocks.token = BUYER_A_TOKEN;
    render(tree());
    await waitFor(() => expect(mocks.api.getHomeFeed).toHaveBeenCalledTimes(1));
    await act(async () => { ctx.onRefresh(); });
    await waitFor(() => expect(mocks.api.getHomeFeed).toHaveBeenCalledTimes(2));
    expect(ctx.feed).toBeNull();
  });

  it('hides a previous buyer promo and ignores a late previous-buyer response', async () => {
    let resolveOld!: (value: any[]) => void;
    mocks.token = BUYER_A_TOKEN;
    mocks.api.raw.listPromos.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
    const view = render(tree());
    await waitFor(() => expect(mocks.api.raw.listPromos).toHaveBeenCalledTimes(1));
    mocks.api.raw.listPromos.mockResolvedValueOnce([{ code: 'CURRENT' }]);
    mocks.token = BUYER_B_TOKEN;
    view.rerender(tree());
    expect(ctx.promos).toEqual([]);
    await waitFor(() => expect(ctx.promos[0]?.code).toBe('CURRENT'));
    await act(async () => resolveOld([{ code: 'OLD' }]));
    expect(ctx.promos[0]?.code).toBe('CURRENT');
    mocks.token = '';
    view.rerender(tree());
    expect(ctx.promos).toEqual([]);
  });

  it('ignores a late previous-store popularity result and filters foreign rows', async () => {
    let resolveOld!: (value: any[]) => void;
    mocks.token = BUYER_A_TOKEN;
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    mocks.api.raw.listStoreRecommendations.mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }));
    act(() => ctx.setStoreId('old'));
    await waitFor(() => expect(mocks.api.raw.listStoreRecommendations).toHaveBeenCalledWith('old', { limit: 12 }));
    mocks.api.raw.listStoreRecommendations.mockResolvedValueOnce([
      { id: 'current', storeId: 'current' }, { id: 'foreign', storeId: 'old' },
    ]);
    act(() => ctx.setStoreId('current'));
    expect(ctx.popularIds).toEqual([]);
    await waitFor(() => expect(ctx.popularIds).toEqual(['current']));
    await act(async () => resolveOld([{ id: 'old', storeId: 'old' }]));
    expect(ctx.popularIds).toEqual(['current']);
  });
});

describe('recent order recovery', () => {
  it('clears buyer A history and pending orders before buyer B history is shown', async () => {
    mocks.token = BUYER_A_TOKEN;
    const buyerAOrder = { id: 'order-1', status: 'PAYMENT_CONFIRMED', totalPaisa: 6000 };
    mocks.api.loadOrders.mockResolvedValueOnce([buyerAOrder]);
    const view = render(tree());
    await waitFor(() => expect(ctx.recentOrders).toEqual([buyerAOrder]));
    // Supported order mutation, not a mocked direct prepaid purchase.
    await act(async () => { await ctx.addOrderItems('product-1'); });
    expect(ctx.recentOrders[0].id).toBe('order-1');
    expect(ctx.recentOrders[0].totalPaisa).toBe(12000);

    const buyerBOrders = [{ id: 'buyer-b-order', status: 'DELIVERED' }] as any;
    mocks.api.loadOrders.mockResolvedValueOnce(buyerBOrders);
    // Explicit sign-out must clear the prior buyer before the next login.
    mocks.token = '';
    view.rerender(tree());
    expect(ctx.recentOrders).toEqual([]);
    expect(ctx.lastOrder).toBeNull();

    mocks.token = BUYER_B_TOKEN;
    view.rerender(tree());

    await waitFor(() => expect(ctx.recentOrders).toEqual(buyerBOrders));
    expect(ctx.lastOrder).toEqual(buyerBOrders[0]);
    expect(ctx.recentOrders.some((order: any) => order.id === 'order-1')).toBe(false);
  });

  it('does not retain buyer A history when buyer B history read fails', async () => {
    mocks.token = BUYER_A_TOKEN;
    const buyerAOrders = [{ id: 'buyer-a-order', status: 'DELIVERED' }] as any;
    mocks.api.loadOrders.mockResolvedValueOnce(buyerAOrders);
    const view = render(tree());
    await waitFor(() => expect(ctx.recentOrders).toEqual(buyerAOrders));

    mocks.api.loadOrders.mockRejectedValueOnce(new Error('network unavailable'));
    // Explicit sign-out must clear the prior buyer before the next login.
    mocks.token = '';
    view.rerender(tree());
    expect(ctx.recentOrders).toEqual([]);
    expect(ctx.lastOrder).toBeNull();

    mocks.token = BUYER_B_TOKEN;
    view.rerender(tree());

    await waitFor(() => expect(mocks.api.loadOrders).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.recentOrders).toEqual([]);
    expect(ctx.lastOrder).toBeNull();
  });

  it('ignores a delayed buyer A history response after buyer B signs in', async () => {
    let resolveBuyerA!: (orders: any[]) => void;
    mocks.token = BUYER_A_TOKEN;
    mocks.api.loadOrders.mockReturnValueOnce(new Promise((resolve) => { resolveBuyerA = resolve; }));
    const view = render(tree());
    await waitFor(() => expect(mocks.api.loadOrders).toHaveBeenCalledTimes(1));

    const buyerBOrders = [{ id: 'buyer-b-order', status: 'DELIVERED' }] as any;
    mocks.api.loadOrders.mockResolvedValueOnce(buyerBOrders);
    // Explicit sign-out must clear the prior buyer before the next login.
    mocks.token = '';
    view.rerender(tree());
    expect(ctx.recentOrders).toEqual([]);
    expect(ctx.lastOrder).toBeNull();

    mocks.token = BUYER_B_TOKEN;
    view.rerender(tree());
    await waitFor(() => expect(ctx.recentOrders).toEqual(buyerBOrders));

    await act(async () => { resolveBuyerA([{ id: 'buyer-a-late-order', status: 'DELIVERED' }]); });
    expect(ctx.recentOrders).toEqual(buyerBOrders);
    expect(ctx.lastOrder).toEqual(buyerBOrders[0]);
  });
  it('keeps the last confirmed orders when a later history read fails', async () => {
    mocks.token = 'tok';
    const saved = [{ id: 'order-123', status: 'DELIVERED' }] as any;
    mocks.api.loadOrders.mockResolvedValueOnce(saved);
    render(tree());
    await waitFor(() => expect(ctx.recentOrders).toEqual(saved));
    expect(ctx.lastOrder).toEqual(saved[0]);

    mocks.api.loadOrders.mockRejectedValueOnce(new Error('network unavailable'));
    await act(async () => { await ctx.load(); });

    expect(ctx.recentOrders).toEqual(saved);
    expect(ctx.lastOrder).toEqual(saved[0]);
  });

  it('accepts a confirmed empty history as an empty list', async () => {
    mocks.token = 'tok';
    mocks.api.loadOrders.mockResolvedValueOnce([]);
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.recentOrders).toEqual([]);
  });
});

describe('direct checkout safety and eventually consistent history', () => {
  it('refuses the retired direct purchase without recording an order or retry key', async () => {
    mocks.token = BUYER_A_TOKEN;
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    act(() => ctx.setStoreId('store-1'));
    await act(async () => { await ctx.buy('product-1'); });
    expect(ctx.status).toContain('Direct prepaid purchase is unavailable');
    expect(ctx.recentOrders).toEqual([]);
    expect(ctx.lastOrder).toBeNull();
    expect(mocks.api.addOrderItems).not.toHaveBeenCalled();
    expect(mocks.storage.size).toBe(0);
  });

  it('keeps a confirmed add-items response visible until history includes it', async () => {
    mocks.token = BUYER_A_TOKEN;
    mocks.api.loadOrders.mockResolvedValueOnce([
      { id: 'order-1', status: 'PAYMENT_CONFIRMED', totalPaisa: 6000 },
    ]);
    render(tree());
    await waitFor(() => expect(ctx.recentOrders).toHaveLength(1));

    await act(async () => { await ctx.addOrderItems('product-1'); });
    expect(ctx.lastOrder.id).toBe('order-1');
    expect(ctx.recentOrders[0].totalPaisa).toBe(12000);

    // An empty read must not erase the confirmed mutation.
    await act(async () => { await ctx.load(); });
    expect(ctx.lastOrder.id).toBe('order-1');
    expect(ctx.recentOrders[0].totalPaisa).toBe(12000);

    mocks.api.loadOrders.mockResolvedValueOnce([
      { id: 'order-1', status: 'STORE_ACCEPTED', totalPaisa: 12000 },
    ]);
    await act(async () => { await ctx.load(); });
    expect(ctx.recentOrders[0].status).toBe('STORE_ACCEPTED');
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
  it('does not choose Gurgaon or the first returned city when no location is selected', async () => {
    mocks.api.listCities.mockResolvedValue([
      { slug: 'gurgaon', defaultStoreId: 'demo-store' },
      { slug: 'motihari', defaultStoreId: 'bihar-store' },
    ] as never);
    render(tree());
    await waitFor(() => expect(mocks.loadStores).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.citySlug).toBe('');
    expect(ctx.storeId).toBe('');
    expect(mocks.loadProducts).not.toHaveBeenCalled();
  });

  it('uses the confirmed Bihar city without substituting another returned city', async () => {
    mocks.citySlug = 'motihari';
    mocks.lat = 26.65;
    mocks.lng = 84.92;
    mocks.serviceable = true;
    mocks.serviceableStoreIds = ['bihar-store'];
    mocks.api.listCities.mockResolvedValue([
      { slug: 'gurgaon', defaultStoreId: 'demo-store' },
      { slug: 'motihari', defaultStoreId: 'bihar-store' },
    ] as never);
    render(tree());
    await waitFor(() => expect(ctx.storeId).toBe('bihar-store'));
    expect(mocks.loadProducts).toHaveBeenCalledWith('bihar-store', '', '');
    expect(mocks.loadProducts).not.toHaveBeenCalledWith('demo-store', '', '');
  });

  it('does not fall back to another city or a prior outlet for a confirmed pin', async () => {
    mocks.citySlug = 'motihari';
    mocks.lat = 26.65;
    mocks.lng = 84.92;
    mocks.serviceable = true;
    mocks.api.listCities.mockResolvedValue([{ slug: 'other', defaultStoreId: 'wrong-store' }] as never);
    render(tree());
    await waitFor(() => expect(mocks.api.listCities).toHaveBeenCalled());
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.storeId).toBe('');
    expect(mocks.loadProducts).not.toHaveBeenCalled();
  });

  it('reloads for a changed pin in the same city and hides the old outlet while unconfirmed', async () => {
    mocks.citySlug = 'motihari';
    mocks.lat = 26.65;
    mocks.lng = 84.92;
    mocks.serviceable = true;
    mocks.api.listCities.mockResolvedValue([{ slug: 'motihari', defaultStoreId: 'store-a' }] as never);
    const view = render(tree());
    await waitFor(() => expect(ctx.storeId).toBe('store-a'));
    await waitFor(() => expect(ctx.loading).toBe(false));
    mocks.lat = 26.66;
    mocks.serviceable = null;
    view.rerender(tree());
    expect(ctx.storeId).toBe('');
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(mocks.loadProducts).toHaveBeenCalledTimes(1);
    mocks.serviceable = true;
    view.rerender(tree());
    await waitFor(() => expect(mocks.loadProducts).toHaveBeenCalledTimes(2));
    expect(ctx.storeId).toBe('store-a');
  });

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

describe('store popularity + live promos', () => {
  it('queries popularity once per store, not per category change', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));

    act(() => ctx.setStoreId('store-1'));
    await waitFor(() =>
      expect(mocks.api.raw.listStoreRecommendations).toHaveBeenCalledWith('store-1', { limit: 12 }),
    );

    act(() => ctx.setCategory('Dairy'));
    await waitFor(() => expect(ctx.category).toBe('Dairy'));
    expect(mocks.api.raw.listStoreRecommendations).toHaveBeenCalledTimes(1);
  });

  it('a failed popularity call leaves the rest of the home intact', async () => {
    mocks.api.raw.listStoreRecommendations.mockRejectedValueOnce(new Error('boom'));
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));

    act(() => ctx.setStoreId('store-1'));
    await waitFor(() => expect(mocks.api.raw.listStoreRecommendations).toHaveBeenCalled());

    expect(ctx.popularIds).toEqual([]);
    expect(ctx.loadFailed).toBe(false);
    expect(ctx.status).toBe('');
  });

  it('never queries store popularity in food mode', async () => {
    mocks.token = 'tok';
    mocks.mode = 'food';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    act(() => ctx.setStoreId('store-1'));
    await waitFor(() => expect(ctx.storeId).toBe('store-1'));
    expect(mocks.api.raw.listStoreRecommendations).not.toHaveBeenCalled();
    expect(ctx.popularIds).toEqual([]);
  });

  it('fetches promos exactly once — an empty result must not loop', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(mocks.api.raw.listPromos).toHaveBeenCalled());
    expect(mocks.api.raw.listPromos).toHaveBeenCalledTimes(1);

    await act(async () => { await Promise.resolve(); });
    expect(mocks.api.raw.listPromos).toHaveBeenCalledTimes(1);
    expect(ctx.promos).toEqual([]);
  });

  it('never fetches promos while signed out', async () => {
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(mocks.api.raw.listPromos).not.toHaveBeenCalled();
    expect(ctx.promos).toEqual([]);
  });

  it('stores the promo records the hero quotes verbatim', async () => {
    mocks.token = 'tok';
    mocks.api.raw.listPromos.mockResolvedValueOnce([
      { code: 'FRESH50', description: '₹50 off your first order', kind: 'fixed_discount', discountPaisa: 5000, minSubtotalPaisa: 0, enabled: true },
    ]);
    render(tree());
    await waitFor(() => expect(ctx.promos).toHaveLength(1));
    expect(ctx.promos[0].code).toBe('FRESH50');
  });
});

describe('pull-to-refresh', () => {
  it('keeps the sign-in state available when a signed-out Home starts offline', async () => {
    mocks.loadStores.mockRejectedValueOnce(new Error('fetch failed: java.io.IOException: unexpected end of stream'));
    render(tree());
    await waitFor(() => expect(mocks.loadStores).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ctx.loading).toBe(false));
    expect(ctx.loadFailed).toBe(false);
    expect(mocks.api.loadOrders).not.toHaveBeenCalled();
  });

  it('shows a dropped Expo read, keeps the last order and clears the error after recovery', async () => {
    mocks.token = BUYER_A_TOKEN;
    const orders = [{ id: 'last-confirmed', status: 'DELIVERED' }];
    mocks.api.loadOrders.mockResolvedValueOnce(orders);
    render(tree());
    await waitFor(() => expect(ctx.recentOrders).toEqual(orders));

    const interrupted = new Error('fetch failed: java.io.IOException: unexpected end of stream on localhost');
    mocks.loadStores.mockRejectedValueOnce(interrupted);
    mocks.api.loadOrders.mockRejectedValueOnce(interrupted);
    await act(async () => { ctx.onRefresh(); });
    expect(ctx.loadFailed).toBe(true);
    expect(ctx.refreshing).toBe(false);
    expect(ctx.loading).toBe(false);
    expect(ctx.recentOrders).toEqual(orders);

    await act(async () => { ctx.onRefresh(); });
    expect(ctx.loadFailed).toBe(false);
    expect(ctx.refreshing).toBe(false);
    expect(ctx.recentOrders).toEqual([]);
  });

  it.each([
    ['interrupted stream', new Error('fetch failed: unexpected end of stream'), true],
    ['connection failure', new Error('fetch failed: Failed to connect to localhost'), true],
    ['connection reset', new Error('fetch failed: Connection reset by peer'), true],
    ['refused connection', new Error('fetch failed: Connection refused'), true],
    ['HTTP 503', new Error('HTTP 503 Service Unavailable'), true],
    ['cancellation', Object.assign(new Error('Network request aborted'), { name: 'AbortError' }), false],
    ['API rejection', Object.assign(new Error('fetch failed: unexpected end of stream'), { code: 'FORBIDDEN', retryable: false }), false],
    ['permanent response', Object.assign(new Error('fetch failed: Connection reset by network'), { status: 403 }), false],
    ['temporary response', Object.assign(new Error('Service Unavailable'), { status: 503 }), true],
  ])('classifies a store read after %s', async (_, error, expected) => {
    mocks.token = BUYER_A_TOKEN;
    render(tree());
    await waitFor(() => expect(mocks.loadStores).toHaveBeenCalledTimes(1));
    mocks.loadStores.mockRejectedValueOnce(error);
    await act(async () => { ctx.onRefresh(); });
    expect(mocks.loadStores).toHaveBeenCalledTimes(2);
    expect(ctx.loadFailed).toBe(expected);
    expect(ctx.refreshing).toBe(false);
  });

  it('onRefresh re-runs load and settles refreshing', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    const callsBefore = mocks.api.listCities.mock.calls.length;
    await act(async () => { ctx.onRefresh(); });
    await waitFor(() => expect(mocks.api.listCities.mock.calls.length).toBeGreaterThan(callsBefore));
    await waitFor(() => expect(ctx.refreshing).toBe(false));
  });

  it('keeps the latest refresh busy until its own city read settles', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(mocks.api.listCities).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ctx.loading).toBe(false));
    let finishOld!: (rows: never[]) => void;
    let finishNew!: (rows: never[]) => void;
    mocks.api.listCities
      .mockImplementationOnce(() => new Promise<never[]>((resolve) => { finishOld = resolve; }))
      .mockImplementationOnce(() => new Promise<never[]>((resolve) => { finishNew = resolve; }));
    act(() => ctx.onRefresh());
    await waitFor(() => expect(finishOld).toBeDefined());
    act(() => ctx.onRefresh());
    await waitFor(() => expect(finishNew).toBeDefined());
    await act(async () => { finishOld([]); });
    expect(ctx.refreshing).toBe(true);
    await act(async () => { finishNew([]); });
    await waitFor(() => expect(ctx.refreshing).toBe(false));
  });

  it('rapid refresh calls do not leave refreshing stuck', async () => {
    mocks.token = 'tok';
    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    await act(async () => { ctx.onRefresh(); ctx.onRefresh(); });
    await waitFor(() => expect(ctx.refreshing).toBe(false));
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
      feed: null,
      popularIds: [],
      promos: [],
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
      handleAdjustQty: async () => {},
      handleRemoveFromCart: async () => {},
      handleClearCart: async () => {},
      handleReorder: async () => {},
      buy: async () => {},
      addOrderItems: async () => {},
      load: async () => {},
    };
    expect(c.serviceMode).toBe('grocery');
    expect(typeof c.load).toBe('function');
    expect(typeof c.handleAddToCart).toBe('function');
  });
});


describe('post-checkout add-items retries', () => {
  it('reuses the persisted key after a timeout and rotates it after success', async () => {
    mocks.token = 'tok';
    mocks.api.loadOrders.mockResolvedValue([
      { id: 'order-1', status: 'PAYMENT_CONFIRMED' },
    ] as never);
    mocks.api.addOrderItems
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValue({
        id: 'order-1',
        status: 'PAYMENT_CONFIRMED',
        totalPaisa: 12000,
        addedPaisa: 6000,
        paymentAmountPaisa: 12000,
        addItemsWindowMsRemaining: 180000,
      } as never);

    render(tree());
    await waitFor(() => expect(ctx.loading).toBe(false));
    await waitFor(() => expect(ctx.recentOrders).toHaveLength(1));

    await act(async () => { await ctx.addOrderItems('product-1'); });
    expect(mocks.api.addOrderItems).toHaveBeenCalledTimes(1);
    const firstKey = mocks.api.addOrderItems.mock.calls[0]?.[2]?.idempotencyKey;
    expect(firstKey).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(mocks.storage.size).toBe(1);

    await act(async () => { await ctx.addOrderItems('product-1'); });
    expect(mocks.api.addOrderItems).toHaveBeenCalledTimes(2);
    expect(mocks.api.addOrderItems.mock.calls[1]?.[2]?.idempotencyKey).toBe(firstKey);
    expect(mocks.storage.size).toBe(0);

    await act(async () => { await ctx.addOrderItems('product-1'); });
    expect(mocks.api.addOrderItems).toHaveBeenCalledTimes(3);
    expect(mocks.api.addOrderItems.mock.calls[2]?.[2]?.idempotencyKey).not.toBe(firstKey);
  });
});
