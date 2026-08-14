import { createApiClient, type WeroneApiClient, type Order } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { createShortPickFlow } from './short-pick.js';
export type { ShortPickFlow, ShortPickEvent, ShortPickPhase } from './short-pick.js';
export { scanConfirm, CANNOT_CONFIRM_REASON } from './scan-confirm.js';
export type { ScanConfirmInput, ScanConfirmResult } from './scan-confirm.js';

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
  listOrders: () => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  startPicking: (orderId: string) => Promise<Order>;
  markPacked: (orderId: string) => Promise<Order>;
  getInventory: (storeId: string, productId: string) => ReturnType<WeroneApiClient['getInventory']>;
  listStoreInventory: (storeId?: string) => ReturnType<WeroneApiClient['listStoreInventory']>;
  listProducts: (storeId?: string) => ReturnType<WeroneApiClient['listStoreProducts']>;
}

/**
 * Picker Packer App — dark-store floor shell (Phase 1).
 * UI runtime not bundled; pick/pack transitions + inventory/product reads.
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
    startPicking: (orderId) => api.transitionOrderStatus(orderId, 'PICKING'),
    markPacked: (orderId) => api.transitionOrderStatus(orderId, 'PACKED'),
    getInventory: (storeId, productId) => api.getInventory(storeId, productId),
    listStoreInventory: (storeId) => {
      const sid = storeId ?? defaultStore;
      if (!sid) throw new Error('storeId required');
      return api.listStoreInventory(sid);
    },
    listProducts: (storeId) => {
      const sid = storeId ?? defaultStore;
      if (!sid) throw new Error('storeId required');
      return api.listStoreProducts(sid);
    },
  };
}
