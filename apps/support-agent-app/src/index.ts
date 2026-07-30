import { createApiClient, type WeroneApiClient, type Order, type Payment } from '@faltu/api-client';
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
  listOrders: (opts?: { buyerId?: string; status?: string }) => ReturnType<WeroneApiClient['listOrders']>;
  getOrder: (id: string) => ReturnType<WeroneApiClient['getOrder']>;
  getOrderEvents: (id: string) => ReturnType<WeroneApiClient['getOrderEvents']>;
  cancelOrder: (orderId: string) => Promise<Order>;
  getPayment: (id: string) => ReturnType<WeroneApiClient['getPayment']>;
  getPaymentByOrder: (orderId: string) => ReturnType<WeroneApiClient['getPaymentByOrder']>;
  listPayments: (opts?: { status?: string }) => ReturnType<WeroneApiClient['listPayments']>;
  refundPayment: (paymentId: string) => Promise<Payment>;
  getRefundAdvice: (paymentId: string, reason?: string) => ReturnType<WeroneApiClient['getRefundAdvice']>;
  /** Cancel order (if allowed) then ledger-refund payment for order. */
  cancelAndRefund: (orderId: string) => Promise<{ order: Order; payment: Payment | null }>;
}

/**
 * Support Agent App — CS tools shell (Phase 2).
 * Lookup, cancel, ledger refund (no PSP). UI runtime not bundled.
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
    getOrder: (id) => api.getOrder(id),
    getOrderEvents: (id) => api.getOrderEvents(id),
    cancelOrder: (orderId) => api.transitionOrderStatus(orderId, 'CANCELLED'),
    getPayment: (id) => api.getPayment(id),
    getPaymentByOrder: (orderId) => api.getPaymentByOrder(orderId),
    listPayments: (opts) => api.listPayments(opts),
    refundPayment: (paymentId) => api.refundPayment(paymentId),
    getRefundAdvice: (paymentId, reason) => api.getRefundAdvice(paymentId, reason),
    async cancelAndRefund(orderId) {
      let order: Order;
      try {
        order = await api.transitionOrderStatus(orderId, 'CANCELLED');
      } catch {
        order = await api.getOrder(orderId);
      }
      let payment: Payment | null = null;
      try {
        const found = await api.getPaymentByOrder(orderId);
        if (found.status === 'CONFIRMED' || found.status === 'REFUNDED') {
          payment = await api.refundPayment(found.id);
        } else {
          payment = found;
        }
      } catch {
        payment = null;
      }
      order = await api.getOrder(orderId);
      return { order, payment };
    },
  };
}
