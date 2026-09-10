/**
 * HomeContext structural tests — verifies context exports and types.
 */
import { describe, it, expect } from 'vitest';
import type { HomeContextValue } from './HomeContext';

describe('HomeContext type exports', () => {
  it('HomeContextValue includes all required fields', () => {
    const ctx: HomeContextValue = {
      serviceMode: 'grocery',
      status: '',
      loading: false,
      refreshing: false,
      query: '',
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
      setServiceMode: () => {},
      setQuery: () => {},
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
    expect(ctx.serviceMode).toBe('grocery');
    expect(typeof ctx.load).toBe('function');
    expect(typeof ctx.handleAddToCart).toBe('function');
  });
});
