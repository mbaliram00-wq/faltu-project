import { createApiClient, type FaltuApiClient, type Order, type Payment } from '@faltu/api-client';
import { APP_CONFIG, type AppConfig } from './config.js';
import type { ScreenId } from './screens.js';

export type { AppConfig, ScreenId };
export { APP_CONFIG } from './config.js';
export { SCREENS } from './screens.js';
export { etaRangeLabel } from './eta-range.js';
export type { EtaRange } from './eta-range.js';
export { buildReorderCard, pickReorderSource } from './reorder-card.js';
export type { ReorderCard, LastOrderInput } from './reorder-card.js';
export { CHECKOUT_SECTIONS } from './checkout-steps.js';
export type { CheckoutSection } from './checkout-steps.js';
export { cartAddFeedback } from './cart-micro.js';
export { stepperState } from './cart-stepper.js';
export type { StepperState, StepperProduct } from './cart-stepper.js';
export type { CartAddFeedback } from './cart-micro.js';
export { canCancelOrder, canReturnOrder, canAddItemsToOrder, ADD_ITEMS_WINDOW_MS } from './order-actions.js';

export { searchScreen, SEARCH_DEBOUNCE_MS } from './search-screen.js';
export type { SearchScreen, SearchSuggestion, SearchHit } from './search-screen.js';
export { addressBook } from './address-book.js';
export type { AddressBookScreen, SavedAddress } from './address-book.js';
export { authGate } from './auth-gate.js';
export type { AuthGateView, AuthGateState } from './auth-gate.js';
export { emptyState } from './empty-state.js';
export type { EmptyState, EmptyKind } from './empty-state.js';
export { trackingTimeline } from './tracking-timeline.js';
export type { TrackingTimeline, TrackingStep, TrackingStepId } from './tracking-timeline.js';
export { validateReturn, returnWindow } from './returns-screen.js';
export type { ReturnDraft, ReturnReason, ReturnValidation, ReturnWindow } from './returns-screen.js';
export { appErrorView } from './app-error.js';
export type { AppErrorView, ErrorSeverity } from './app-error.js';
export { helpScreen, HELP_ITEMS } from './help-screen.js';
export type { HelpScreen, HelpItem } from './help-screen.js';
export { notifPrefs, toggleNotif, DEFAULT_NOTIF_PREFS, REQUIRED_CHANNELS } from './notif-prefs.js';
export type { NotifPrefs, NotifPrefsView, NotifChannel } from './notif-prefs.js';
export { applyCoupon } from './coupons-screen.js';
export type { CouponInput, CouponResult } from './coupons-screen.js';
export { maskCard, paymentMethods } from './payment-methods.js';
export type { SavedMethod, PaymentMethodsView } from './payment-methods.js';
export { storePicker } from './store-picker.js';
export type { StoreCandidate, StorePickerResult } from './store-picker.js';

export { COLOR, SPACING, RADIUS, TYPE, DURATION, ELEVATION } from './design-tokens.js';
export type { ColorToken, SpacingToken, RadiusToken, TypeSize } from './design-tokens.js';
export { liveRegion, fieldLabel, buttonAttrs } from './a11y-attrs.js';
export type { LiveRegionAttrs, FieldLabelAttrs, ButtonAttrs } from './a11y-attrs.js';
export { loadingSkeleton } from './loading-skeleton.js';
export type { SkeletonConfig, SkeletonBlock, SkeletonBlockKind } from './loading-skeleton.js';
export { textField, selectField, isFieldValid, invalidFields } from './form-field.js';
export type { FormField, FormFieldOption, FieldKind, ValidateOn } from './form-field.js';
export { errorSummary } from './error-summary.js';
export type { ErrorSummary, ErrorSummaryItem } from './error-summary.js';
export { toast, isToastListValid } from './toast.js';
export type { Toast, ToastKind } from './toast.js';
export { tapTarget, validateTapTarget, ICON_BUTTON_TARGET, PRIMARY_CTA_TARGET, MIN_TAP_PT } from './touch-target.js';
export type { TapTarget, TapValidation } from './touch-target.js';
export { loading, ready, empty, error, isLoading, isReady, isEmpty, isError } from './screen-states.js';
export type { ScreenState, ScreenStateKind } from './screen-states.js';
export { dialog } from './dialog.js';
export type { DialogView, DialogAction } from './dialog.js';
export { breadcrumb } from './breadcrumb.js';
export type { Breadcrumb, BreadcrumbItem } from './breadcrumb.js';
export { contrastRatio, passesAA, relativeLuminance } from './contrast.js';
export { validateHeadings } from './heading-levels.js';
export type { Heading, HeadingLevel, HeadingReport } from './heading-levels.js';
export { pageMeta } from './page-meta.js';
export type { PageMeta } from './page-meta.js';
export { tabs } from './tabs.js';
export type { TabItem, Tab, TabList, TabPanel, TabsView, TabsKey, TabsOrientation, TabsActivation } from './tabs.js';
export { theme } from './themes.js';
export type { ThemeName, ThemeTokens } from './themes.js';
export { tokenForSeverity, textOnSurface, isAAPair, PALETTE_AA_PAIRS } from './semantic-colors.js';
export type { Severity, SemanticPair } from './semantic-colors.js';
export { focusRing, focusRingColor } from './focus-ring.js';
export type { FocusRingStyle, FocusRingOptions } from './focus-ring.js';

// 2026-grade features
export { parseSearchIntent, intentSummary } from './search-intent.js';
export type { SearchIntent, MealTime, DietTag } from './search-intent.js';
export { listGoals, findGoal, suggestBasket, basketTotal } from './basket-goal.js';
export type { BasketGoal, BasketItem, PricedItem, BasketTotal } from './basket-goal.js';
export { thresholdNudge } from './threshold-nudge.js';
export type { ThresholdOffer, NudgeView } from './threshold-nudge.js';
export { reorderSuggestions } from './reorder-suggestions.js';
export type { OrderRecord, ReorderSuggestion, ReorderKind, ReorderListOpts } from './reorder-suggestions.js';
export { perUnitPrice } from './per-unit-price.js';
export type { UnitPrice, BaseUnit } from './per-unit-price.js';
export { stockBadge } from './stock-badge.js';
export type { StockState, StockBadge } from './stock-badge.js';
export { frequentlyBoughtTogether } from './frequently-bought-together.js';
export type { FbtCandidate, FbtSuggestion, FbtOpts } from './frequently-bought-together.js';
export { substitutionCard, substitutionScore } from './substitution-card.js';
export type { OrderItem, SubstitutionCandidate, SubstitutionCard } from './substitution-card.js';
export { contextualChips } from './contextual-chips.js';
export type { ContextualChip } from './contextual-chips.js';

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
  api: FaltuApiClient;
  /** Smoke path against Stage 1 surface for this role */
  bootstrap: () => Promise<{ health: string; screenCount: number }>;
  listOrders: () => ReturnType<FaltuApiClient['listOrders']>;
  placeOrder: (input: Parameters<FaltuApiClient['createOrder']>[0]) => ReturnType<FaltuApiClient['createOrder']>;
  checkout: (orderId: string) => ReturnType<FaltuApiClient['createPaymentCheckout']>;
  confirmPayment: (paymentId: string, gatewayTxId: string) => ReturnType<FaltuApiClient['confirmPayment']>;
  getInventory: (storeId: string, productId: string) => ReturnType<FaltuApiClient['getInventory']>;
  listProducts: (
    storeId: string,
    opts?: { q?: string; category?: string },
  ) => ReturnType<FaltuApiClient['listStoreProducts']>;
  listStores: () => ReturnType<FaltuApiClient['listStores']>;
  getStore: (storeId: string) => ReturnType<FaltuApiClient['getStore']>;
  me: () => ReturnType<FaltuApiClient['me']>;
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
