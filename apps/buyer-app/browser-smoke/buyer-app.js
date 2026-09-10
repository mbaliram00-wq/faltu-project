import { createApiClient } from '@faltu/api-client';
import { APP_CONFIG } from './config.js';
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { etaRangeLabel } from './eta-range.js';
export { buildReorderCard, pickReorderSource } from './reorder-card.js';
export { CHECKOUT_SECTIONS } from './checkout-steps.js';
export { cartAddFeedback } from './cart-micro.js';
export { stepperState } from './cart-stepper.js';
export { canCancelOrder, canReturnOrder, canAddItemsToOrder, ADD_ITEMS_WINDOW_MS } from './order-actions.js';
export { searchScreen, SEARCH_DEBOUNCE_MS } from './search-screen.js';
export { addressBook } from './address-book.js';
export { authGate } from './auth-gate.js';
export { emptyState } from './empty-state.js';
export { trackingTimeline } from './tracking-timeline.js';
export { validateReturn, returnWindow } from './returns-screen.js';
export { appErrorView } from './app-error.js';
export { helpScreen, HELP_ITEMS } from './help-screen.js';
export { notifPrefs, toggleNotif, DEFAULT_NOTIF_PREFS, REQUIRED_CHANNELS } from './notif-prefs.js';
export { applyCoupon } from './coupons-screen.js';
export { maskCard, paymentMethods } from './payment-methods.js';
export { storePicker } from './store-picker.js';
export { COLOR, SPACING, RADIUS, TYPE, DURATION, ELEVATION } from './design-tokens.js';
export { liveRegion, fieldLabel, buttonAttrs } from './a11y-attrs.js';
export { loadingSkeleton } from './loading-skeleton.js';
export { textField, selectField, isFieldValid, invalidFields } from './form-field.js';
export { errorSummary } from './error-summary.js';
export { toast, isToastListValid } from './toast.js';
export { tapTarget, validateTapTarget, ICON_BUTTON_TARGET, PRIMARY_CTA_TARGET, MIN_TAP_PT } from './touch-target.js';
export { loading, ready, empty, error, isLoading, isReady, isEmpty, isError } from './screen-states.js';
export { dialog } from './dialog.js';
export { breadcrumb } from './breadcrumb.js';
export { contrastRatio, passesAA, relativeLuminance } from './contrast.js';
export { validateHeadings } from './heading-levels.js';
export { pageMeta } from './page-meta.js';
export { tabs } from './tabs.js';
export { theme } from './themes.js';
export { tokenForSeverity, textOnSurface, isAAPair, PALETTE_AA_PAIRS } from './semantic-colors.js';
export { focusRing, focusRingColor } from './focus-ring.js';
/**
 * Buyer App — mobile shell (Phase 1).
 * UI runtime (Expo/Vite) not bundled yet; domain + Stage 1 API wiring is live.
 */
export function createApp(options = {}) {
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
//# sourceMappingURL=index.js.map