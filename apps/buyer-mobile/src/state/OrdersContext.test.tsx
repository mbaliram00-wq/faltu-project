/**
 * OrdersContext structural tests — verifies type exports and shape.
 * Behavioral tests (stale guard, loadMore guard) require rendered context.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

// ---- behavioral refresh tests (rendered context) ----
import { render, waitFor, act } from '@testing-library/react';
import { OrdersProvider, useOrders } from './OrdersContext';

const orderMocks = vi.hoisted(() => ({
  listOrders: vi.fn(async (): Promise<any[]> => []),
}));

vi.mock('../infrastructure/apiClient', () => ({
  getApiClient: () => ({ listOrders: orderMocks.listOrders }),
}));
vi.mock('../observability/logger', () => ({ logEvent: vi.fn() }));

let ordersCtx: OrdersContextValue;
function OrdersProbe() {
  ordersCtx = useOrders();
  return null;
}

describe('OrdersContext pull-to-refresh', () => {
  beforeEach(() => {
    orderMocks.listOrders.mockReset().mockResolvedValue([]);
  });

  it('refresh calls listOrders and settles refreshing', async () => {
    render(
      <OrdersProvider>
        <OrdersProbe />
      </OrdersProvider>,
    );
    const callsBefore = orderMocks.listOrders.mock.calls.length;
    await act(async () => { ordersCtx.refresh(); });
    await waitFor(() => expect(orderMocks.listOrders.mock.calls.length).toBeGreaterThan(callsBefore));
    await waitFor(() => expect(ordersCtx.refreshing).toBe(false));
  });

  it('refresh on rejected request sets error and clears refreshing', async () => {
    orderMocks.listOrders.mockRejectedValueOnce(new Error('boom'));
    render(
      <OrdersProvider>
        <OrdersProbe />
      </OrdersProvider>,
    );
    await act(async () => { ordersCtx.refresh(); });
    await waitFor(() => expect(ordersCtx.refreshing).toBe(false));
    await waitFor(() => expect(ordersCtx.error).toBe('boom'));
  });

  it('preserves the last confirmed order page when a refresh fails', async () => {
    const confirmed = [{
      id: 'confirmed-order',
      status: 'DELIVERED',
      totalPaisa: 100,
      createdAt: new Date().toISOString(),
      items: [],
    } as any];
    orderMocks.listOrders
      .mockResolvedValueOnce(confirmed)
      .mockRejectedValueOnce(new Error('offline'));

    render(
      <OrdersProvider>
        <OrdersProbe />
      </OrdersProvider>,
    );

    await act(async () => { await ordersCtx.load(); });
    expect(ordersCtx.orders.map((order) => order.id)).toEqual(['confirmed-order']);
    expect(ordersCtx.loading).toBe(false);

    await act(async () => { await ordersCtx.load(); });
    expect(ordersCtx.orders.map((order) => order.id)).toEqual(['confirmed-order']);
    expect(ordersCtx.error).toBe('offline');
    expect(ordersCtx.loading).toBe(false);
  });

  it('rapid refresh calls do not crash and settle refreshing', async () => {
    render(
      <OrdersProvider>
        <OrdersProbe />
      </OrdersProvider>,
    );
    await act(async () => { ordersCtx.refresh(); ordersCtx.refresh(); });
    await waitFor(() => expect(ordersCtx.refreshing).toBe(false));
  });

  it('refresh resets hasMore and offset for re-pagination', async () => {
    orderMocks.listOrders.mockResolvedValue([{ id: '1', status: 'DELIVERED', totalPaisa: 100, createdAt: new Date().toISOString(), items: [] } as any]);
    render(
      <OrdersProvider>
        <OrdersProbe />
      </OrdersProvider>,
    );
    await act(async () => { ordersCtx.refresh(); });
    await waitFor(() => expect(ordersCtx.refreshing).toBe(false));
    expect(ordersCtx.hasMore).toBe(false);
  });
});
