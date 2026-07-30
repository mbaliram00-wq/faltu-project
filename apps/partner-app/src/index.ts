import { createApiClient, type WeroneApiClient, type InventoryLevel, type Order } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';

export interface CreateAppOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
  fetchImpl?: typeof fetch;
  /** Default store for partner ops (JWT storeId should match). */
  storeId?: string;
}

export interface AppInstance {
  config: AppConfig;
  api: WeroneApiClient;
  storeId?: string;
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  listOrders: () => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  /** PAYMENT_CONFIRMED → STORE_ACCEPTED */
  acceptOrder: (orderId: string) => Promise<Order>;
  getInventory: (storeId: string, productId: string) => ReturnType<WeroneApiClient['getInventory']>;
  listStoreInventory: (storeId?: string) => Promise<InventoryLevel[]>;
  restock: (productId: string, quantity: number, storeId?: string) => Promise<InventoryLevel>;
}

/**
 * Partner App — dark-store shell (Phase 2).
 * UI runtime not bundled; Stage 1 API wiring for store inventory + order accept.
 */
export function createApp(options: CreateAppOptions = {}): AppInstance {
  const api = createApiClient({
    baseUrl: options.baseUrl ?? APP_CONFIG.defaultApiBaseUrl,
    getToken: options.getToken,
    fetchImpl: options.fetchImpl,
  });
  const defaultStore = options.storeId;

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
    listOrders: () => api.listOrders(),
    transitionOrder: (id, status) => api.transitionOrderStatus(id, status),
    acceptOrder: (orderId) => api.transitionOrderStatus(orderId, 'STORE_ACCEPTED'),
    getInventory: (storeId, productId) => api.getInventory(storeId, productId),
    listStoreInventory: (storeId) => {
      const sid = storeId ?? defaultStore;
      if (!sid) throw new Error('storeId required');
      return api.listStoreInventory(sid);
    },
    restock: (productId, quantity, storeId) => {
      const sid = storeId ?? defaultStore;
      if (!sid) throw new Error('storeId required');
      return api.restockInventory(sid, productId, quantity);
    },
  };
}
