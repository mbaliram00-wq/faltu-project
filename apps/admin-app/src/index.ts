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
}

export interface AppInstance {
  config: AppConfig;
  api: WeroneApiClient;
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  /** Admin: list all orders, or filter by buyerId. */
  listOrders: (opts?: { buyerId?: string }) => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  /** Cancel when state machine allows (releases stock). */
  forceCancel: (orderId: string) => Promise<Order>;
  /** Walk payment-confirmed order through ops to DELIVERED (consumes stock). */
  advanceToDelivered: (orderId: string) => Promise<Order>;
  getPayment: (id: string) => ReturnType<WeroneApiClient['getPayment']>;
  getInventory: (storeId: string, productId: string) => ReturnType<WeroneApiClient['getInventory']>;
  listStoreInventory: (storeId: string) => ReturnType<WeroneApiClient['listStoreInventory']>;
  restock: (storeId: string, productId: string, quantity: number) => ReturnType<WeroneApiClient['restockInventory']>;
  listPayments: (opts?: { status?: string }) => ReturnType<WeroneApiClient['listPayments']>;
}

/** Next status on happy path to doorstep (admin ops). */
const NEXT_TOWARD_DELIVERED: Record<string, string> = {
  PAYMENT_CONFIRMED: 'STORE_ACCEPTED',
  STORE_ACCEPTED: 'PICKING',
  PICKING: 'PACKED',
  PACKED: 'ASSIGNED',
  ASSIGNED: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'DELIVERED',
};

/**
 * Admin App — web shell (Phase 2).
 * UI runtime (Expo/Vite) not bundled yet; domain + Stage 1 API wiring is live.
 */
export function createApp(options: CreateAppOptions = {}): AppInstance {
  const api = createApiClient({
    baseUrl: options.baseUrl ?? APP_CONFIG.defaultApiBaseUrl,
    getToken: options.getToken,
    fetchImpl: options.fetchImpl,
  });

  return {
    config: APP_CONFIG,
    api,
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
    async advanceToDelivered(orderId) {
      let order = await api.getOrder(orderId);
      let guard = 0;
      while (order.status !== 'DELIVERED' && guard++ < 12) {
        const next = NEXT_TOWARD_DELIVERED[String(order.status)];
        if (!next) {
          throw new Error(`Cannot advance order from status ${String(order.status)}`);
        }
        order = await api.transitionOrderStatus(orderId, next);
      }
      return order;
    },
    getPayment: (id) => api.getPayment(id),
    getInventory: (storeId, productId) => api.getInventory(storeId, productId),
    listStoreInventory: (storeId) => api.listStoreInventory(storeId),
    restock: (storeId, productId, quantity) => api.restockInventory(storeId, productId, quantity),
    listPayments: (opts) => api.listPayments(opts),
  };
}
