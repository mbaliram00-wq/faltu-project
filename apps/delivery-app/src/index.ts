import { createApiClient, type WeroneApiClient, type Order } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { THUMB_ZONE, MIN_TAP_TARGET, insideThumbZone, thumbZoneCss } from './thumb-zone.js';
export { urgencyBorder, URGENCY_WARNING, URGENCY_ERROR } from './urgency.js';
export type { Urgency } from './urgency.js';
export { dndReply, DND_SPEED_KMH } from './dnd.js';
export { arrivingSoonLabel, ARRIVING_SOON_METERS } from './arriving.js';

export interface CreateAppOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export interface AppInstance {
  config: AppConfig;
  api: WeroneApiClient;
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  /** Store-scoped when JWT role=rider + storeId. */
  listOrders: () => ReturnType<WeroneApiClient['listOrders']>;
  transitionOrder: (id: string, status: string) => ReturnType<WeroneApiClient['transitionOrderStatus']>;
  pickUp: (orderId: string) => Promise<Order>;
  startTransit: (orderId: string) => Promise<Order>;
  markDelivered: (orderId: string) => Promise<Order>;
  markFailedDelivery: (orderId: string) => Promise<Order>;
}

/**
 * Delivery App — rider shell (Phase 1).
 * UI runtime not bundled; Stage 1 API wiring for delivery transitions.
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
    listOrders: () => api.listOrders(),
    transitionOrder: (id, status) => api.transitionOrderStatus(id, status),
    pickUp: (orderId) => api.transitionOrderStatus(orderId, 'PICKED_UP'),
    startTransit: (orderId) => api.transitionOrderStatus(orderId, 'IN_TRANSIT'),
    markDelivered: (orderId) => api.transitionOrderStatus(orderId, 'DELIVERED'),
    markFailedDelivery: (orderId) => api.transitionOrderStatus(orderId, 'FAILED_DELIVERY'),
  };
}
