import { createApiClient, type WeroneApiClient, type Order, type Payment } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { etaRangeLabel } from './eta-range.js';
export type { EtaRange } from './eta-range.js';
export { buildReorderCard } from './reorder-card.js';
export type { ReorderCard, LastOrderInput } from './reorder-card.js';
export { CHECKOUT_SECTIONS } from './checkout-steps.js';
export type { CheckoutSection } from './checkout-steps.js';
export { cartAddFeedback } from './cart-micro.js';
export type { CartAddFeedback } from './cart-micro.js';

export interface CreateAppOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export interface PlaceAndPayInput {
  storeId: string;
  items: { productId: string; quantity: number }[];
  /** Simulated gateway id; defaults to `sim_<uuid>` */
  gatewayTxId?: string;
  provider?: string;
}

export interface PlaceAndPayResult {
  order: Order;
  payment: Payment;
}

export interface AppInstance {
  config: AppConfig;
  api: WeroneApiClient;
  /** Smoke path against Stage 1 surface for this role */
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  listOrders: () => ReturnType<WeroneApiClient['listOrders']>;
  placeOrder: (input: Parameters<WeroneApiClient['createOrder']>[0]) => ReturnType<WeroneApiClient['createOrder']>;
  checkout: (orderId: string) => ReturnType<WeroneApiClient['createPaymentCheckout']>;
  confirmPayment: (paymentId: string, gatewayTxId: string) => ReturnType<WeroneApiClient['confirmPayment']>;
  getInventory: (storeId: string, productId: string) => ReturnType<WeroneApiClient['getInventory']>;
  listProducts: (
    storeId: string,
    opts?: { q?: string; category?: string },
  ) => ReturnType<WeroneApiClient['listStoreProducts']>;
  listStores: () => ReturnType<WeroneApiClient['listStores']>;
  getStore: (storeId: string) => ReturnType<WeroneApiClient['getStore']>;
  me: () => ReturnType<WeroneApiClient['me']>;
  /** Create order → checkout (amount from order) → confirm payment. */
  placeAndPay: (input: PlaceAndPayInput) => Promise<PlaceAndPayResult>;
}

/**
 * Buyer App — mobile shell (Phase 1).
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
    listOrders: () => api.listOrders(),
    placeOrder: (input) => api.createOrder(input),
    checkout: (orderId) => api.createPaymentCheckout(orderId),
    confirmPayment: (paymentId, gatewayTxId) => api.confirmPayment(paymentId, gatewayTxId),
    getInventory: (storeId, productId) => api.getInventory(storeId, productId),
    listProducts: (storeId, opts) => api.listStoreProducts(storeId, opts),
    listStores: () => api.listStores(),
    getStore: (storeId) => api.getStore(storeId),
    me: () => api.me(),
    async placeAndPay(input) {
      const order = await api.createOrder({ storeId: input.storeId, items: input.items });
      const payment = await api.createPaymentCheckout(order.id, {
        ...(input.provider ? { provider: input.provider } : {}),
      });
      const gatewayTxId = input.gatewayTxId ?? `sim_${crypto.randomUUID()}`;
      const confirmed = await api.confirmPayment(payment.id, gatewayTxId);
      return { order, payment: confirmed };
    },
  };
}
