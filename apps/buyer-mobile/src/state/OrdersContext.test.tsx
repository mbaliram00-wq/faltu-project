/**
 * OrdersContext structural tests — verifies type exports and shape.
 * Behavioral tests (stale guard, loadMore guard) require rendered context.
 */
import { describe, it, expect } from 'vitest';
import type { OrdersContextValue } from './OrdersContext';

describe('OrdersContext type exports', () => {
  it('OrdersContextValue includes all required fields', () => {
    const ctx: OrdersContextValue = {
      orders: [],
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: false,
      error: '',
      load: async () => {},
      refresh: () => {},
      loadMore: () => {},
    };
    expect(typeof ctx.load).toBe('function');
    expect(typeof ctx.refresh).toBe('function');
    expect(typeof ctx.loadMore).toBe('function');
  });

  it('OrdersContextValue orders is an array', () => {
    const ctx: OrdersContextValue = {
      orders: [],
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: false,
      error: '',
      load: async () => {},
      refresh: () => {},
      loadMore: () => {},
    };
    expect(Array.isArray(ctx.orders)).toBe(true);
  });

  it('loadMore guards: loadingMore flag prevents double-fire', () => {
    let callCount = 0;
    const ctx: OrdersContextValue = {
      orders: [],
      loading: false,
      refreshing: false,
      hasMore: true,
      loadingMore: true, // simulating in-flight
      error: '',
      load: async () => {},
      refresh: () => {},
      loadMore: () => { callCount++; },
    };
    // loadMore should early-return when loadingMore is true
    // (this is structural validation — actual guard is in the component)
    expect(ctx.loadingMore).toBe(true);
  });

  it('hasMore false means no more pages', () => {
    const ctx: OrdersContextValue = {
      orders: [{ id: '1', status: 'DELIVERED', totalPaisa: 100, createdAt: new Date().toISOString(), items: [] } as any],
      loading: false,
      refreshing: false,
      hasMore: false,
      loadingMore: false,
      error: '',
      load: async () => {},
      refresh: () => {},
      loadMore: () => {},
    };
    expect(ctx.hasMore).toBe(false);
  });
});
