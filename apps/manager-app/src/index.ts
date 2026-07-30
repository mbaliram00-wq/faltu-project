import { createApiClient, type WeroneApiClient, type Order } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';

export interface CreateAppOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
  fetchImpl?: typeof fetch;
  storeId?: string;
}

export interface AppInstance {
  config: AppConfig;
  api: WeroneApiClient;
  storeId?: string;
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  listOrders: (opts?: { status?: string }) => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  forceCancel: (orderId: string) => Promise<Order>;
  getOrderEvents: (orderId: string) => ReturnType<WeroneApiClient['getOrderEvents']>;
  getInventory: (storeId: string, productId: string) => ReturnType<WeroneApiClient['getInventory']>;
  listStoreInventory: (storeId?: string) => ReturnType<WeroneApiClient['listStoreInventory']>;
  restock: (productId: string, quantity: number, storeId?: string) => ReturnType<WeroneApiClient['restockInventory']>;
  getStore: (storeId?: string) => ReturnType<WeroneApiClient['getStore']>;
  listProducts: (storeId?: string) => ReturnType<WeroneApiClient['listStoreProducts']>;
}

/**
 * Manager App — dark-store manager shell (Phase 2).
 * Store-scoped ops: cancel, inventory restock, order status filters.
 */
export function createApp(options: CreateAppOptions = {}): AppInstance {
  const api = createApiClient({
    baseUrl: options.baseUrl ?? APP_CONFIG.defaultApiBaseUrl,
    getToken: options.getToken,
    fetchImpl: options.fetchImpl,
  });
  const defaultStore = options.storeId;

  function requireStore(storeId?: string): string {
    const sid = storeId ?? defaultStore;
    if (!sid) throw new Error('storeId required');
    return sid;
  }

  return {
    config: APP_CONFIG,
    api,
    storeId: defaultStore,
    async bootstrap() {
      const health = await api.health();
      return {
        health: String(health.status ?? 'unknown'),
        screenCount: APP_CONFIG.screens.length,
      };
    },
    listOrders: (opts) => api.listOrders(opts),
    transitionOrder: (id, status) => api.transitionOrderStatus(id, status),
    forceCancel: (orderId) => api.transitionOrderStatus(orderId, 'CANCELLED'),
    getOrderEvents: (orderId) => api.getOrderEvents(orderId),
    getInventory: (storeId, productId) => api.getInventory(storeId, productId),
    listStoreInventory: (storeId) => api.listStoreInventory(requireStore(storeId)),
    restock: (productId, quantity, storeId) =>
      api.restockInventory(requireStore(storeId), productId, quantity),
    getStore: (storeId) => api.getStore(requireStore(storeId)),
    listProducts: (storeId) => api.listStoreProducts(requireStore(storeId)),
  };
}
