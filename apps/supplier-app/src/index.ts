import {
  createApiClient,
  type WeroneApiClient,
  type InventoryLevel,
  type StoreProduct,
} from '@faltu/api-client';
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
  getStore: (storeId?: string) => ReturnType<WeroneApiClient['getStore']>;
  listProducts: (opts?: { q?: string; category?: string; storeId?: string }) => Promise<StoreProduct[]>;
  getInventory: (productId: string, storeId?: string) => Promise<InventoryLevel>;
  listStoreInventory: (storeId?: string) => ReturnType<WeroneApiClient['listStoreInventory']>;
  restock: (productId: string, quantity: number, storeId?: string) => Promise<InventoryLevel>;
}

/**
 * Supplier App — supply / restock shell (Phase 3).
 * Stage 1: restock AVAILABLE for JWT storeId + product reads.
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
    getStore: (storeId) => api.getStore(requireStore(storeId)),
    listProducts: (opts) => api.listStoreProducts(requireStore(opts?.storeId), opts),
    getInventory: (productId, storeId) => api.getInventory(requireStore(storeId), productId),
    listStoreInventory: (storeId) => api.listStoreInventory(requireStore(storeId)),
    restock: (productId, quantity, storeId) =>
      api.restockInventory(requireStore(storeId), productId, quantity),
  };
}
