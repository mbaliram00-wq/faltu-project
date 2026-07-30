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
  listOpenOrders: () => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  acceptOrder: (orderId: string) => Promise<Order>;
  startPrep: (orderId: string) => Promise<Order>;
  markReady: (orderId: string) => Promise<Order>;
  getOrderEvents: (orderId: string) => ReturnType<WeroneApiClient['getOrderEvents']>;
  listProducts: (storeId?: string) => ReturnType<WeroneApiClient['listStoreProducts']>;
}

/**
 * Kitchen App — restaurant / prep shell (Phase 2).
 * UI runtime not bundled; accept + prep transitions for JWT storeId.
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
    listOrders: (opts) => api.listOrders(opts),
    listOpenOrders: () => api.listOrders({ status: 'PAYMENT_CONFIRMED' }),
    transitionOrder: (id, status) => api.transitionOrderStatus(id, status),
    acceptOrder: (orderId) => api.transitionOrderStatus(orderId, 'STORE_ACCEPTED'),
    startPrep: (orderId) => api.transitionOrderStatus(orderId, 'PICKING'),
    markReady: (orderId) => api.transitionOrderStatus(orderId, 'PACKED'),
    getOrderEvents: (orderId) => api.getOrderEvents(orderId),
    listProducts: (storeId) => {
      const sid = storeId ?? defaultStore;
      if (!sid) throw new Error('storeId required');
      return api.listStoreProducts(sid);
    },
  };
}
