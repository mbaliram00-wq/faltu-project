/**
 * useBuyerApi — all Stage 1 API calls extracted from the original App.tsx.
 * Shares the ApiClient singleton from infrastructure/apiClient.ts.
 *
 * **Status:** Implemented (P0)
 */
import { useMemo } from 'react';
import { getApiClient } from '../infrastructure/apiClient';
import type {
  AuthUser,
  Store,
  StoreProduct,
  Order,
  Notification,
  Cart,
  CatalogCategoryFacet,
  CatalogGlobalSearchResult,
  CityConfig,
  OrderTimeline,
  FavoriteLine,
  CheckoutQuote,
} from '@faltu/api-client';

export { normalizeError, errorMessage } from '../errors/normalizeError';

export function useBuyerApi() {
  const api = getApiClient();

  return useMemo(() => ({
    // inbox
    loadInbox: (): Promise<Notification[]> => api.listNotifications({ limit: 20 }),
    markRead: (id: string) => api.markNotificationRead(id),
    deleteNotification: (id: string) => api.deleteNotification(id),
    markAllRead: async (notifications: Notification[]): Promise<void> => {
      for (const n of notifications.filter((n) => !n.read)) {
        await api.markNotificationRead(String(n.id));
      }
    },
    // cart
    loadCart: async (): Promise<Cart | null> => {
      try { return await api.getCart(); } catch { return null; }
    },
    addToCart: (storeId: string, productId: string): Promise<Cart> =>
      api.addCartItem(storeId, productId, 1),
    setQty: (productId: string, next: number): Promise<Cart> =>
      api.setCartItemQuantity(productId, Math.min(Math.max(next, 0), 99)),
    removeFromCart: (productId: string): Promise<Cart> => api.removeCartItem(productId),
    clearCart: (): Promise<Cart> => api.clearCart(),
    quoteCartCheckout: (opts: {
      citySlug?: string;
      lat?: number;
      lng?: number;
      tipPaisa?: number;
      promoCode?: string;
      deliveryNote?: string;
      deliveryNoteCode?: string;
      cookingInstructions?: string;
      noCutlery?: boolean;
      paymentMethod?: 'PREPAID' | 'COD';
    }): Promise<CheckoutQuote> => api.quoteCartCheckout(opts),
    // orders
    loadOrders: (opts?: { limit?: number; offset?: number }): Promise<Order[]> =>
      api.listOrders(opts) as Promise<Order[]>,
    track: (orderId: string): Promise<OrderTimeline> => api.getOrderTimeline(orderId),
    cancelOrder: (orderId: string): Promise<Order> => api.cancelOrder(orderId),
    reorder: (orderId?: string): Promise<{ cart: Cart; sourceOrderId: string }> =>
      api.reorderCart(orderId),
    reorderBest: () => api.reorderBest() as any,
    rateOrder: (orderId: string, stars: number, comment?: string) =>
      api.rateOrder(orderId, { stars, ...(comment ? { comment } : {}) }),
    addTip: (orderId: string, amountPaisa: number) =>
      api.addOrderTip(orderId, amountPaisa),
    getPaymentByOrder: (orderId: string) => api.getPaymentByOrder(orderId),
    listReturnRequests: (orderId: string) =>
      api.listReturnRequests({ limit: 50 }).then((r) => r.find((x) => x.orderId === orderId) ?? null),
    requestReturn: (orderId: string, reasonCode: string, opts?: { orderItemIds?: string[]; description?: string }) =>
      api.createReturnRequest({
        orderId,
        reasonCode,
        ...(opts?.description ? { description: opts.description } : {}),
        ...(opts?.orderItemIds?.length ? { orderItemIds: opts.orderItemIds } : {}),
      }),
    addOrderItems: (
      orderId: string,
      items: { productId: string; quantity: number }[],
      opts: { idempotencyKey: string },
    ) => api.addOrderItems(orderId, items, opts),
    getDispatchAssignment: (orderId: string) => api.getDispatchAssignment(orderId),
    getDispatchLocation: (riderId: string) => api.getDispatchLocation(riderId),
    // catalog
    searchCatalog: async (
      storeId: string,
      opts: { q?: string; category?: string; limit?: number; offset?: number } = {},
    ): Promise<{ products: StoreProduct[]; categories?: CatalogCategoryFacet[]; backend?: string }> => {
      const result = await api.searchCatalog(storeId, {
        ...(opts.q?.trim() ? { q: opts.q.trim() } : {}),
        ...(opts.category ? { category: opts.category } : {}),
        ...(opts.limit ? { limit: opts.limit } : {}),
        ...(opts.offset ? { offset: opts.offset } : {}),
      });
      return { products: result.products, categories: result.categories, backend: (result as any).backend };
    },
    searchGlobal: (opts?: {
      q?: string;
      mode?: 'food' | 'grocery';
      category?: string;
      brand?: string;
      inStock?: boolean;
      sort?: string;
      minPricePaisa?: number;
      maxPricePaisa?: number;
      limit?: number;
      offset?: number;
    }): Promise<CatalogGlobalSearchResult> => api.searchGlobal(opts),
    // stores / cities
    listStores: (): Promise<Store[]> => api.listStores(),
    getStore: (storeId: string) => api.getStore(storeId),
    listCities: (): Promise<CityConfig[]> => api.listCities().catch(() => [] as CityConfig[]),
    // favorites
    listFavorites: (storeId?: string): Promise<{ items: FavoriteLine[] }> =>
      api.listFavorites(storeId ? { storeId } : undefined),
    addFavorite: (storeId: string, productId: string): Promise<{ items: FavoriteLine[] }> =>
      api.addFavorite(storeId, productId),
    removeFavorite: (productId: string): Promise<{ items: FavoriteLine[] }> =>
      api.removeFavorite(productId),
    favsToCart: (): Promise<{ cart: Cart; added: number }> => api.favoritesToCart(),
    // address
    listDeliveryPins: (): Promise<{ items: any[] }> => api.listDeliveryPins(),
    setDeliveryPin: (lat: number, lng: number, label?: string) =>
      api.setDeliveryPin({ lat, lng, ...(label ? { label } : {}) }),
    addDeliveryPin: (lat: number, lng: number, label: string) =>
      api.addDeliveryPin({ lat, lng, label }),
    removeDeliveryPin: (id: string): Promise<{ items: any[] }> => api.removeDeliveryPin(id),
    useDeliveryPin: (id: string) => api.useDeliveryPin(id),
    // auth / profile
    me: (): Promise<AuthUser> => api.me(),
    updateMe: (input: { name?: string; email?: string }): Promise<AuthUser> => api.updateMe(input),
    listCredentials: () => api.listCredentials(),
    deleteCredential: (credentialId: string): Promise<void> => api.deleteCredential(credentialId),
    listSessions: () => api.listSessions(),
    revokeSession: (sessionId: string): Promise<void> => api.revokeSession(sessionId),
    deleteAccount: (): Promise<{ ok: boolean }> => api.deleteAccount(),
    loginHistory: () => api.loginHistory(),
    // home feed
    getHomeFeed: async () => {
      try { return await api.getHomeFeed(); } catch { return null; }
    },
    // payments
    createPaymentCheckout: (orderId: string, opts?: { idempotencyKey?: string; provider?: string }) =>
      api.createPaymentCheckout(orderId, opts ?? {}),
    confirmPayment: (paymentId: string, gatewayTxId: string) =>
      api.confirmPayment(paymentId, gatewayTxId),
    getOrderById: (orderId: string) => api.getOrder(orderId),
    raw: api,
  }), [api]);
}
