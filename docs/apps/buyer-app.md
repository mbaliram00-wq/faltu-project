# Buyer App

**Last Updated:** 2026-09-18
**Status: Partial** — `apps/buyer-app` = TS domain (`parseSearchIntent`, cart helpers). **Live UI:** `apps/buyer-web` (React routes; vanilla actions) and `apps/buyer-mobile` (real Expo app, not a shell).

> **Live (2026-09), code wins:** Food \| Grocery switch. Guest browse Home/Search/Cart; checkout/orders/profile need JWT (`AUTH_DEV_LOGIN=1` locally). Search intent is regex, not an LLM. Paisa integers. Voice search (Mode A → query) is live — [buyer-voice.md](buyer-voice.md). Chatbot, Live Activities, TanStack Query, Firebase Auth, voice cart/checkout remain **target**, not shipped.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — consumer-facing, highest-traffic app in the ecosystem.

The buyer-facing mobile app for ordering food and essentials. Every order starts here.

**Build phases:** Phase 1 (MVP) — core order flow, cart, payment, tracking. Phase 2 adds personalisation, AI reorder,
WebSocket real-time. Phase 3 adds retail media placements, expiry badges, premium gourmet tab. Phase 5 adds AI Shopping
Assistant, subscription tier.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [AB_TESTING.md](../AB_TESTING.md) ·
[UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md) · [LOAD_TESTING.md](../LOAD_TESTING.md)

---

## Architecture

| Aspect                | Choice                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package               | `apps/buyer-app`                                                                                                                                                                                                          |
| Framework             | Expo / React Native                                                                                                                                                                                                       |
| Navigation            | Bottom tabs + native stack                                                                                                                                                                                                |
| State / Data Fetching | TanStack Query (`@faltu/api-client`) + Zustand — server-state cache + local/client state                                                                                                                                   |
| Real-time             | Firestore `onSnapshot` (Stage 1) → WebSocket (Stage 2)                                                                                                                                                                    |
| Auth                  | Firebase Auth (phone OTP) + `expo-secure-store`                                                                                                                                                                           |
| Crash Reporting       | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                                                                                                         |
| Analytics             | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                                                                                                  |
| Experiments           | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                                                                                                                                         |
| i18n                  | `src/i18n/{locale}.json` — 13 locales, ICU MessageFormat                                                                                                                                                                  |
| Theme                 | `useColorScheme()` + manual toggle — light/dark mode                                                                                                                                                                      |
| API Version           | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                                                                                                                              |
| Key Packages          | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `@faltu/firebase-config`, `@shopify/flash-list`, `expo-image`, `react-native-reanimated`, `expo-secure-store`, `expo-localization`, `@sentry/react-native` |

---

## Performance Budgets

| Metric                               | Target (p95) | Measurement                          |
| ------------------------------------ | ------------ | ------------------------------------ |
| Cold start (fresh install)           | < 2.0s       | Metro profiler + Sentry tracing      |
| Warm start (background → foreground) | < 600ms      | Metro profiler                       |
| Time to interactive (Home screen)    | < 3.0s       | Lighthouse (web) / PerfDog (native)  |
| Screen transition (tab switch)       | < 300ms      | `react-native-reanimated` profiler   |
| Image load (product thumbnail)       | < 1.0s on 4G | `expo-image` `onLoad` callback       |
| Search response (p99)                | < 200ms      | k6 + TanStack Query metrics          |
| Order creation (p99)                 | < 500ms      | Sentry span tracing                  |
| Firestore snapshot latency           | < 500ms      | Firestore monitoring                 |
| JS bundle size (iOS)                 | < 15MB       | Metro bundle analyzer                |
| JS bundle size (Android)             | < 10MB       | Metro bundle analyzer                |
| Memory (max, product browsing)       | < 200MB      | Xcode Instruments / Android Profiler |

---

## Key Screens

| Screen         | Route                 | LEE States                                                                                                                          | Analytics                                                          | A/B Experiment                                  |
| -------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- |
| Home           | `Home`                | `WSkeleton` cards for store grid, `WErrorState` on serviceability failure, `WEmptyState` for out-of-area                            | `screen:viewed` with `{source: launch/deep_link/push}`             | `exp_home_layout` — 3 vs 2 column grid          |
| Product List   | `Store/{storeId}`     | `WSkeleton` row for category bar + product grid, `WErrorState` inline on load failure, `WEmptyState` "No products in this category" | `catalog:store_viewed`, `catalog:category_filtered`                | `exp_product_card` — compact vs detailed cards  |
| Product Detail | `Product/{productId}` | `WSkeleton` card for image + details, `WErrorState` on product fetch failure                                                        | `catalog:product_viewed` with `{source, price, category}`          | `exp_pdp_layout` — image-first vs info-first    |
| Cart           | `Cart`                | `WSkeleton` for cart items, `WEmptyState` "Your cart is empty" with CTA, `WOfflineBanner`                                           | `cart:viewed`, `cart:item_added`, `cart:item_removed`              | `exp_cart_redesign` — simplified layout         |
| Checkout       | `Checkout`            | `WSkeleton` for address/payment forms, `WErrorState` on stock validation failure, `WOfflineBanner`                                  | `cart:checkout_started`, `order:placed`, `order:payment_initiated` | `exp_checkout_flow` — single-page vs multi-step |
| Order Tracking | `Order/{orderId}`     | `WSkeleton` for tracking timeline, `WErrorState` on order fetch failure, stale rider indicator                                      | `order:status_viewed` per transition                               | —                                               |
| Order History  | `Orders`              | `WSkeleton` row for order cards, `WEmptyState` "No orders yet" with CTA                                                             | `order:history_viewed`, `order:reordered`                          | —                                               |
| Profile        | `Profile`             | `WSkeleton` for settings list                                                                                                       | `profile:viewed`, `profile:address_added`                          | —                                               |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for the full buyer-app LEE matrix.

### Implementation Rules

1. **Skeleton first** — every list/data screen renders `WSkeleton` immediately on mount. Never a blank screen or
   spinner.
2. **Error boundary** — `AppErrorBoundary` wraps the root navigator. Unhandled render error → Sentry capture → fallback
   UI with "Go Home" button.
3. **Offline banner** — `WOfflineBanner` at top when `NetInfo` detects offline. Cached catalog remains visible. Cart
   operations queued to AsyncStorage.
4. **Retry pattern** — every `WErrorState` has a "Try Again" button. Auto-retry on network reconnect.
5. **Empty ≠ Error** — empty states use illustrations, never error icons.

---

## Crash Reporting

Configured per [CRASH_REPORTING.md](../CRASH_REPORTING.md):

```typescript
// src/providers/SentryProvider.ts
import * as Sentry from '@sentry/react-native';

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  beforeSend(event) {
    if (event.user) {
      delete event.user.email;
      delete event.user.phone;
      delete event.user.ip_address;
    }
    if (event.request?.data) delete event.request.data;
    return event;
  },
  tracesSampleRate: 0.2,
});

// After auth
Sentry.setUser({ id: pseudonymizedUserId });
```

### Manual Captures

| Scenario                              | Capture Point                    | Severity |
| ------------------------------------- | -------------------------------- | -------- |
| API call fails after 3 retries        | TanStack Query `onError` catch   | error    |
| Payment webhook verification fails    | Checkout flow catch              | error    |
| Deep link URL malformed               | DeepLinkHandler catch            | warning  |
| Firestore listener error              | `onSnapshot` error callback      | error    |
| Image load failure (non-network)      | `expo-image` `onError`           | warning  |
| Razorpay SDK returns unexpected error | Payment callback                 | error    |
| AsyncStorage read/write fails         | Offline queue catch              | warning  |
| Location permission denied            | Store selection flow             | info     |

### Release Health Targets

- Crash-free session rate: > 99.5%
- Crash-free user rate: > 99.0%
- New issues per release: < 5

---

## Analytics Instrumentation

Configured per [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md):

```typescript
// src/hooks/useAnalytics.ts
import { analytics } from '@faltu/analytics';

export function useAnalytics() {
  const trackScreen = (name: string, properties?: Record<string, unknown>) => {
    analytics.screen(name, properties);
  };

  const trackEvent = (name: string, properties?: Record<string, unknown>) => {
    analytics.track(name, properties);
  };

  return { trackScreen, trackEvent };
}
```

### Events Per Flow

**Browse → Product View → Add to Cart → Checkout → Payment → Order → Delivery**

| Step              | Event                     | Properties                                                 |
| ----------------- | ------------------------- | ---------------------------------------------------------- |
| Search            | `catalog:searched`        | `query`, `result_count`, `source` (search/voice/scan)      |
| Product view      | `catalog:product_viewed`  | `product_id`, `category`, `price`, `source`                |
| Add to cart       | `cart:item_added`         | `product_id`, `quantity`, `price`, `substitute`            |
| Remove from cart  | `cart:item_removed`       | `product_id`, `quantity`                                   |
| Checkout start    | `cart:checkout_started`   | `item_count`, `total_amount`, `delivery_fee`               |
| Order placed      | `order:placed`            | `order_id`, `total_amount`, `payment_method`, `promo_code` |
| Payment initiated | `order:payment_initiated` | `order_id`, `provider`                                     |
| Payment completed | `order:payment_completed` | `order_id`, `duration_seconds`, `success`                  |
| Payment failed    | `order:payment_failed`    | `order_id`, `failure_reason`                               |
| Order delivered   | `order:delivered`         | `order_id`, `total_duration_seconds`                       |

### Funnel Targets

| Step                  | Current | Target | Benchmark      |
| --------------------- | ------- | ------ | -------------- |
| Search → Product view | 65%     | 75%    | Zepto: 72%     |
| Product view → ATC    | 22%     | 30%    | Blinkit: 28%   |
| ATC → Checkout        | 45%     | 55%    | Instamart: 50% |
| Checkout → Payment    | 80%     | 88%    | Swiggy: 85%    |
| Payment success       | 92%     | 96%    | Industry: 94%  |

---

## A/B Testing

Configured per [AB_TESTING.md](../AB_TESTING.md):

```typescript
// src/hooks/useExperiment.ts
import { useExperiment } from '@faltu/experiments'

// In component:
function HomeScreen() {
  const { variant, config } = useExperiment('exp_home_layout')
  const columns = variant === 'treatment' ? 3 : 2

  return <StoreGrid columns={columns} />
}
```

### Active Experiments

| ID                   | Name                    | Variants                  | Primary Metric     | Status  |
| -------------------- | ----------------------- | ------------------------- | ------------------ | ------- |
| `exp_home_layout`    | Home screen grid layout | 2-col (control) vs 3-col  | ATC rate           | running |
| `exp_product_card`   | Product card design     | compact vs detailed       | product_view → ATC | running |
| `exp_pdp_layout`     | PDP layout              | image-first vs info-first | ATC rate           | planned |
| `exp_cart_redesign`  | Cart simplified layout  | current vs simplified     | checkout_started   | planned |
| `exp_checkout_flow`  | Checkout redesign       | multi-step vs single-page | payment_completed  | planned |
| `exp_retention_push` | Push notification copy  | control vs personalised   | app:launched       | running |

### Feature Flags

| Flag                 | Type       | Default | Description                                    |
| -------------------- | ---------- | ------- | ---------------------------------------------- |
| `PERSONALISATION_V2` | percentage | `0`     | Dual-Sequence ReRanker + Cart Contextual Model |
| `GOURMET_TAB`        | boolean    | `true`  | Show Gourmet tab in bottom nav                 |
| `RETAIL_ADS`         | percentage | `0`     | Show sponsored placements in search/cart       |
| `EXPIRY_BADGE`       | boolean    | `true`  | Show MFG/expiry date on PDP                    |
| `REAL_LENS`          | boolean    | `true`  | Show Real Lens live photos toggle              |
| `DARK_MODE`          | boolean    | `false` | Enable dark mode toggle (Stage 2)              |

---

## Deep Link Routing

### Registered Schemes

| Scheme                    | Source                                      | Purpose                              |
| ------------------------- | ------------------------------------------- | ------------------------------------ |
| `faltu://`                | Universal / custom                          | Standard deep links                  |
| `https://faltu.app`       | Universal links (iOS) / App Links (Android) | Browser-based navigation             |
| `https://faltu.page.link` | Firebase Dynamic Links                      | Campaign tracking, push notification |

### Route Map

| Deep Link                                       | Screen              | Example                                      |
| ----------------------------------------------- | ------------------- | -------------------------------------------- |
| `faltu://order/{orderId}`                       | Order Tracking      | `faltu://order/ord_123`                      |
| `faltu://product/{productId}?storeId={storeId}` | Product Detail      | `faltu://product/prod_456?storeId=store_789` |
| `faltu://store/{storeId}`                       | Product List        | `faltu://store/store_789`                    |
| `faltu://profile/orders`                        | Order History       | —                                            |
| `faltu://promo/{code}`                          | Checkout with promo | `faltu://promo/WELCOME50`                    |

### Validation Rules

1. Reject unregistered schemes (only `faltu://` + `https://faltu.app` + `https://faltu.page.link`)
2. Verify host against whitelist: `faltu.app`, `api.faltu.app`, `faltu.page.link`
3. Strip query params that don't match expected patterns (prevents injection)
4. Rate limit: max 5 deep link invocations per second per session
5. No auto-open for deep links containing tokens, passwords, or auth data

---

## Certificate Pinning

| Platform | Mechanism                                                       | Pins                                                                                   |
| -------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| iOS      | `TrustKit` via `SecTrustStore`                                  | SHA-256 SPKI of API Gateway leaf cert + GCP intermediate CA + backup from alternate CA |
| Android  | Network Security Config (`res/xml/network_security_config.xml`) | Same 3 SPKI pins                                                                       |

### Pin Strategy

- 3 pins: primary leaf, intermediate CA, backup CA (different hierarchy)
- Pins distributed via app update, not remote config
- Emergency override: `pinning_enabled: false` remote config + monitoring alert
- Pins validated weekly in 2 AM Drill

---

## API Version Negotiation

Configured per [API_VERSIONING.md](../API_VERSIONING.md):

```typescript
// @faltu/api-client interceptor
apiClient.defaults.headers['Accept-Version'] = '2026-07-01';

apiClient.interceptors.response.use(null, async (error) => {
  if (error.response?.status === 410) {
    // API version sunset — retry with latest
    const latestVersion = error.response.headers['faltu-latest-version'];
    Sentry.captureMessage('API version sunset', {
      extra: { appVersion, apiVersion: error.config.headers['Accept-Version'] },
    });
    return apiClient.request({
      ...error.config,
      headers: { ...error.config.headers, 'Accept-Version': latestVersion },
    });
  }
  return Promise.reject(error);
});
```

---

## Offline Resilience

### Offline Mode Strategy

| Feature             | Online                  | Offline                                                                 |
| ------------------- | ----------------------- | ----------------------------------------------------------------------- |
| Browse catalog      | Live data from API      | Cached catalog (last successful fetch) + "Last updated X min ago" badge |
| Search              | Typesense search        | Client-side filter over cached catalog                                  |
| Product detail      | Live from API           | Cached product detail                                                   |
| Cart operations     | TanStack Query + server sync | AsyncStorage queue → flush on reconnect                             |
| Checkout            | Full flow               | Blocked: "You need internet to place this order"                        |
| Order tracking      | Firestore onSnapshot    | Last known state from cache                                             |
| Profile / addresses | Live from API           | Cached profile data                                                     |

### Cart Offline Queue

```typescript
// src/services/offlineQueue.ts
const OFFLINE_QUEUE_KEY = 'cart_offline_actions';

interface OfflineAction {
  type: 'addItem' | 'removeItem' | 'updateQuantity';
  payload: Record<string, unknown>;
  timestamp: number;
}

export async function enqueueAction(action: OfflineAction) {
  const queue = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const actions: OfflineAction[] = queue ? JSON.parse(queue) : [];
  if (actions.length >= 50) return; // silent drop — queue full, oldest items are prioritized on flush
  actions.push(action);
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(actions));
}

export async function flushQueue() {
  const queue = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  if (!queue) return;
  const actions: OfflineAction[] = JSON.parse(queue);
  for (const action of actions) {
    try {
      await api.execute(action);
    } catch {
      /* skip — will be retried */
    }
  }
  await AsyncStorage.removeItem(OFFLINE_QUEUE_KEY);
}
```

---

## Data Flow: Order Placement (Instrumented)

```
Buyer App                          API Gateway         Backend             Sentry / Analytics
    │                                   │                  │                       │
    ├── useMutation: addToCart() ──────►│ (validate stock)  │                       │
    │   analytics.track('cart:item_added')                 │                       │
    │   Sentry.addBreadcrumb({ category: 'cart' })         │                       │
    │                                   │                  │                       │
    ├── useMutation: createOrder() ────►│ ──► Order Svc    │                       │
    │   analytics.track('order:placed') │                  │                       │
    │   Sentry.setContext('order', { orderId })            │                       │
    │                                   │                  │                       │
    ├── useMutation: initiatePayment() ─►│ ──► Payment Svc  │                       │
    │   analytics.track('order:payment_initiated')         │                       │
    │   timer = analytics.time('checkout_flow')            │                       │
    │                                   │                  │                       │
    ├── (open Razorpay checkout)        │                  │                       │
    │   WErrorState on timeout > 15s    │                  │                       │
    │   analytics.track('order:payment_completed/failed')  │                       │
    │   timer.stop()                    │                  │                       │
    │                                   │                  │                       │
    ├── Firestore onSnapshot ◄──────────│ ◄── Order status │                       │
    │   WSkeleton while snapshot loads  │                  │                       │
    │   WErrorState on snapshot error   │                  │                       │
    │   Sentry.captureException on error│                  │                       │
    │                                   │                  │                       │
    └── Live rider location ◄───────────│ ◄── Firestore    │                       │
        Stale indicator > 30s           │                  │                       │
        WOfflineBanner on disconnect    │                  │                       │
```

---

## Security

| Layer                | Implementation                                                     | Reference                                             |
| -------------------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| Auth                 | Firebase Auth phone OTP, `expo-secure-store` token persistence     | [SECURITY.md](../SECURITY.md#authentication)          |
| API auth             | JWT injected via @faltu/api-client interceptor, validated by API Gateway    | [SECURITY.md](../SECURITY.md#jwt-validation)          |
| Input validation     | Zod schemas on all API calls via TanStack Query + @faltu/api-client       | [SECURITY.md](../SECURITY.md#api-security)            |
| Certificate pinning  | TrustKit (iOS) + Network Security Config (Android)                 | [SECURITY.md](../SECURITY.md#certificate-pinning)     |
| Deep link validation | Scheme whitelist, host verification, rate limited                  | [SECURITY.md](../SECURITY.md#deep-link-validation)    |
| Payment security     | Razorpay SDK — no card data in app bundle                          | [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) |
| PII masking          | Phone/email/address stripped from Sentry + analytics events        | [SECURITY.md](../SECURITY.md#pii-handling-rules)      |
| Rate limiting        | 10 req/s per user, 429 with Retry-After                            | [SECURITY.md](../SECURITY.md#rate-limiting)           |
| Session management   | Token auto-refresh, force-logout on 401, max 3 concurrent sessions | [SECURITY.md](../SECURITY.md#authentication)          |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

| Requirement      | Implementation                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------- |
| Contrast ratio   | 4.5:1 text, 3:1 large text — audited per theme token                                      |
| Touch targets    | 44x44px minimum, 48x48px for close/dismiss                                                |
| Screen reader    | `accessibilityLabel` on all `expo-image`, `accessibilityRole` on all interactive elements |
| Focus management | Focus trap in modals, `accessibilityViewIsModal`                                          |
| Live regions     | `accessibilityLiveRegion="polite"` on order status updates                                |
| Navigation       | Back gesture (iOS) + back button (Android) on all non-root screens                        |
| Haptics          | Impact feedback on payment success/warning, selection on tab change                       |

---

## Internationalization

Configured per [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#internationalization):

| Aspect               | Implementation                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Translation files    | `src/i18n/{locale}.json` — ICU MessageFormat                                                                                                                                  |
| Locale detection     | `expo-localization` on first launch, manual override in Profile                                                                                                               |
| Supported locales    | English (en), Hindi (hi), Bengali (bn), Gujarati (gu), Kannada (kn), Malayalam (ml), Marathi (mr), Tamil (ta), Telugu (te), Punjabi (pa), Urdu (ur), Arabic (ar), Nepali (ne) |
| RTL layout           | Auto-enabled for Urdu, Arabic — `I18nManager.forceRTL()`                                                                                                                      |
| Missing key fallback | English value displayed with `[MISSING: key]` log in dev                                                                                                                      |

### Phase Plan

- **Phase 1 (launch):** English + Hindi
- **Phase 2 (month 3):** Tamil, Telugu, Kannada, Bengali, Marathi
- **Phase 3 (month 6):** Gujarati, Punjabi, Urdu, Malayalam
- **Phase 4 (month 9):** Arabic, Nepali

---

## Dark Mode

Configured per [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#dark-mode):

| Aspect          | Implementation                                  |
| --------------- | ----------------------------------------------- |
| Detection       | `useColorScheme()` from React Native Appearance |
| Manual override | Toggle in Profile → Settings → Theme            |
| Theme provider  | `ThemeProvider` wrapping root navigator         |
| Token mapping   | Light/dark variants for all palette tokens      |
| Image assets    | Dark-mode-aware images (logos, illustrations)   |
| Feature flag    | `DARK_MODE` — graduated rollout                 |

---

## Notifications

| Trigger            | Channel           | Display                              | Deep Link                 | Analytics                                        | Sentry Breadcrumb |
| ------------------ | ----------------- | ------------------------------------ | ------------------------- | ------------------------------------------------ | ----------------- |
| Order confirmed    | FCM push          | Status banner                        | —                         | `notification:received` {type: order_confirmed}  | ✓                 |
| Picker started     | FCM push          | "Preparing your order"               | —                         | `notification:received` {type: picking}          | ✓                 |
| Rider assigned     | FCM push          | Rider name + ETA                     | `faltu://order/{orderId}` | `notification:received` {type: rider_assigned}   | ✓                 |
| Out for delivery   | FCM push          | Live map deep link                   | `faltu://order/{orderId}` | `notification:received` {type: out_for_delivery} | ✓                 |
| Delivered          | FCM push          | Rate prompt                          | —                         | `notification:received` {type: delivered}        | ✓                 |
| SLA breach         | FCM push          | Apology + coupon                     | —                         | `notification:received` {type: sla_breach}       | ✓                 |
| Dynamic ETA change | FCM + in-app      | "Delivery now 25-35 min due to rain" | —                         | `notification:received` {type: eta_change}       | ✓                 |
| Substitution offer | FCM push          | "Item OOS — approve substitute?"     | `faltu://order/{orderId}` | `notification:received` {type: substitution}     | ✓                 |
| Promotional        | FCM push (weekly) | Gourmet drop, offers                 | `faltu://promo/{code}`    | `notification:received` {type: promotional}      | ✓                 |

### Notification Permission Flow

1. First cold start: request permission after onboarding complete (not immediately)
2. Decline: retry on 3rd order (contextual prompt: "Get order updates")
3. Permissions: alert + sound + badge (iOS), notification channel "Orders" (Android)
4. Settings: in-app toggle to opt out of promotional vs transactional

---

## App-Specific Patterns

### Store Selection

- On launch: location permission → nearest dark store / Partners
- Serviceability check via `GET /v1/serviceability/stores?lat=&lng=`
- Products always scoped to `storeId` — no global catalog (ENV: `EXPO_PUBLIC_DEMO_VENDOR_ID` for dev)
- LEE: `WSkeleton` while stores load, `WErrorState` on serviceability failure, `WEmptyState` "We don't deliver here yet"

### Premium / Gourmet Tab

Dedicated vertical for imported, artisanal, and high-margin products (Blinkit Gourmet / Zepto Select pattern):

- Separate tab in bottom nav: `Gourmet`
- Sourced from dedicated premium dark stores with temperature-controlled storage
- Products priced 20-30% above mass-market equivalents
- Higher AOV and margin contribution; targeted at top 20% of pincodes by income
- Partner onboarding: curated brands with quality certification

### Product Transparency (Regulatory)

- **MFG/Expiry Date** displayed on every packaged product PDP. FSSAI 2026 mandate.
- **Weight Verification Badge** on variable-weight items: "Weighed at store: 482g / Listed: 500g". Prevents underweight
  delivery complaints (Reddit: systematic issue across Blinkit, Zepto, Instamart).
- **Real Lens** — Zepto-inspired: timestamped real photos of fresh produce taken at dark store each morning. Toggle
  between standard image and live photo on PDP.

### Smart Lists

- **Pre-made Lists** — One-tap "Quick Add" for common essentials (morning essentials, movie night, party supplies).
  Reduces cart-building time.
- **Shared / Group Lists** — Roommates and family members collaboratively add items to a single cart in real time.
- **Voice Ordering** *(Phase 2.5 — accelerated)* — Two surfaces:
  - **Status 2026-10:** in-app voice **→ search** (Mode A) is live ([buyer-voice.md](buyer-voice.md)) with a
    fire-and-forget server seam `POST /ai/voice-intent`; the cart/checkout intents below remain target.
  - **Surface 1 (in-app mic):** Floating mic button on home + search bar. "Add 500g onions, a dozen eggs, 1L milk" → on-device Whisper STT → AI Gateway intent classification → Cart Service batch add. Supports Hinglish and code-switched utterances.
  - **Surface 2 (phone call):** Call Faltu number → "reorder my usual" or "I want milk and eggs" → AI identifies user by phone number → confirms → places order. Payment via UPI Reserve Pay (SMS link). No app or internet required.
  - Reuses the same AI Gateway + on-device Whisper + Plivo stack being built for the voice commerce foundation (`ai-integration-plan.md` §A.4).
  - See [`research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md`](../research/VOICE_SHOPPING_EXPLORATION_2026-07-19.md) for industry context and `ai-integration-plan.md` §A.4 for architecture.
- **Screenshot Upload** — Upload photo of handwritten list → AI OCR extracts items and populates cart.

### Subscription Tier *(Phase 5 — de-prioritised)*

- Monthly fee (₹49/99) for free delivery, priority SLA, exclusive access to premium products
- 5% cashback on every order (Z-Coins or equivalent in-app currency)
- Priority packing, delivery, and customer support
- Early access to offers and premium products
- Target: 2-3x order frequency vs non-members (industry benchmark)
- Industry pattern: Swiggy One, Zepto Pass, Blinkit subscription pilot
- Reduces per-order acquisition cost, increases order frequency
- Design as loyalty programme first, revenue stream second
- **De-prioritised:** Blinkit leads the market without a subscription model. Only build with cross-ecosystem bundling.
- A/B experiment: `exp_subscription_pricing` — ₹49 vs ₹99 vs ₹149 tiers

### Cart

- Cart state survives across devices (Redis + PostgreSQL via Cart Service)
- Stock validation on checkout — `INSUFFICIENT_STOCK` returns inline error
- TTL: 24h cart expiry
- Offline queue: mutations stored in AsyncStorage, flushed on reconnect
- LEE: `WSkeleton` on load, `WErrorState` on stock validation failure, `WEmptyState` for empty cart

### Payment

- Razorpay checkout SDK — card data NEVER touches the app (PCI compliance, ADR-009)
- Paisa → Rupee conversion at display layer only (`amount / 100`)
- Idempotent order creation (fingerprint: `userId + vendorId + totalAmount`)
- LEE: `WSkeleton` during Razorpay init, `WErrorState` on timeout/decline, `WOfflineBanner` on network loss
- Analytics: `order:payment_initiated`, `order:payment_completed`, `order:payment_failed`

### Live Tracking

- Rider location via Firestore `onSnapshot` on `riders/{riderId}`
- ETA via Logistics Service (never client-computed)
- Stale data indicator: "Last seen X ago" if `lastActive` > 30s
- Reconnect: exponential backoff + jitter (1s, 2s, 4s, max 30s)
- LEE: `WSkeleton` for timeline, `WErrorState` on Firestore error, stale indicator for rider location

### Dynamic ETA & Proactive Notifications

- ETA auto-updates based on real conditions: weather, traffic, picker delay, rider speed
- Pre-order advisory: "Heavy rain in your area — delivery may take 25-35 min instead of 10-15. Still want to order?"
- Substitution approval via push notification: "Milk out of stock. Mother Dairy same price — approve?"
- Industry pattern: Voice AI proactive calls (YuVerse.ai), WISMO ticket reduction

### In-Session Personalisation (Zepto Research)

Two ML models adapted from Zepto's production stack:

**Dual-Sequence ReRanker** (Jun 2026):

- Two separate transformer stacks: one for long-term user history, one for in-session behaviour
- Target-aware pooling: user vector rebuilt per candidate SKU (not one-size-fits-all)
- Cold-start fallback: SKU → Subcategory → Category → Global Average embedding chain
- P99 latency: single-digit ms (encode-once + `torch.expand()`)
- Feature injection: 2-hr sliding window trends, calendar context (hour/day/week embeddings)
- Position bias mitigation: ATC as primary positive signal, proximity-window hard negatives

**Cart Contextual Model** (Jun 2026):

- MLM adapted for carts: "cart is a sentence, product is a word"
- Custom masking: rare products masked more often; minimum 1 mask per cart
- **A/B results**: ATC +23.4%, AOV +70p, GP per order +10p
- Next phase: individual-level personalisation layered on cohort-level cart signal

**Integration**: Recommendations Service (`/v1/recommend`) consumes user history + session cart → returns ranked SKU
list. Gated behind feature flag `PERSONALISATION_V2` for graduated rollout (1% → 10% → 25% → 50% → 100%).

### Retail Media / Advertising *(Phase 3)* (Redseer Research)

Ad placements within buyer app generate 10-12% of platform revenue at scale (₹4,900 Cr FY26 projected for India QC,
Zepto ₹1,635.7 Cr at 151% YoY):

| Placement             | Format                               | CPC Benchmark | CPM Benchmark |
| --------------------- | ------------------------------------ | :-----------: | :-----------: |
| Search results        | Sponsored listing (1st/2nd position) |     ₹6-25     |   ₹200-800    |
| Category browse       | Banner carousel                      |     ₹4-18     |   ₹150-600    |
| Product detail        | Brand tile below fold                |     ₹8-20     |   ₹250-700    |
| Cart                  | Cross-sell sponsored widget          |     ₹5-15     |   ₹180-500    |
| Checkout confirmation | Post-order brand tile                |     ₹3-10     |   ₹100-300    |

- QC ad conversion: 3-8% vs 1.5-3% on Meta/Google — premium for purchase intent
- **True ROAS vs Platform ROAS**: Platform dashboards overstate returns 40-60% (compute on MRP, not net). Blinkit True
  ROAS 1.2-2x vs Platform 3.5-5x. Build advertiser analytics that report True ROAS to maintain trust.
- **Ad budget waste**: 25-40% wasted on zero-conversion keywords, poor dayparting. Provide dayparting recommendations
  and keyword-level performance by default.
- Implementation: Ad Server Service (`/v1/ads/placements`) with separate payment flow from order system
- Gated behind feature flag `RETAIL_ADS` — 10% → 25% → 50% → 100%
- Ad Platform (retail media) spec: removed with `apps/ad-platform` (2026-08-14)

### Customer Retention & Journey Orchestration

**Zepto Voyager Engine** pattern:

- No-code drag-and-drop journey builder for internal teams (Temporal-powered workflow orchestrator)
- 5M concurrent executions, 50+ concurrent journeys, sub-second latency
- Integrates CDP (Buyer segments), A/B platform, communication platform (PN/WhatsApp/Email/SMS)
- Journey types: onboarding, cart abandonment, post-purchase, reactivation, loyalty acceleration

**Retention Cohorts** (academic research, 47.35% Blinkit churn):

| Cohort                    | % of Base | Behaviour                                             |                       Retention Lever                       |
| ------------------------- | :-------: | ----------------------------------------------------- | :---------------------------------------------------------: |
| Price-sensitive New       |    18%    | 89% more likely to churn after first delayed delivery |      First-order discount, pre-delivery SLA guarantee       |
| Convenience Professionals |    31%    | Will pay 12% premium for pre-work delivery            |         Strict time-window adherence, priority slot         |
| Bulk-buying Families      |    24%    | Care more about assortment than speed                 | Subscription model (+68% retention), bundle recommendations |
| Trialists                 |    27%    | 92% trial rate for new categories                     |     Gamified engagement, discovery feed, "new arrivals"     |

### Quality Assurance & Returns

Industry pattern from Swiggy Instamart IVM/RQC (40K+ claims/day, 98.5% accuracy):

**Claim Flow**:

1. Customer reports issue in-app within 24h of delivery (select from: damaged, expired, wrong item, missing)
2. Upload photo of item/packaging → Image Validation Module (VLM) classifies claim type
3. Auto-approve for low-AOV items (≤₹300-500) with high confidence score
4. For return pickups: Reverse Quality Check (RQC) compares DE photo vs Buyer claim photo
   - Match → accept return; Not Match → nudge DE with specific instruction; Ambiguous → escalate
5. Refund: wallet (instant) or source (3 business days)

**10-Minute Return/Exchange** (Blinkit Oct 2024, Zepto Dec 2024):

- Available for: apparel, small electronics, accessories (re-saleable SKUs)
- Rider arrives within ~10 min to swap item or collect for refund
- Extended windows: 1/3/7 days for delayed defect reporting
- Not available for: grocery, perishables, personal care (refund-only)

**Reverse Logistics Costs**: ₹60-120/pickup. Auto-refund without return for items below ₹300.

### BNPL / Pay Later *(Phase 4)*

Buy Now Pay Later integration to increase AOV and conversion rate (Zepto Pay Later, Grab Cash Loan pattern):

- **BNPL at checkout**: offer 15-day/30-day payment plans for orders above ₹499
- **Provider integration**: LazyPay, Simpl, ZestMoney, or in-house wallet-backed deferred payment
- **Credit check**: soft pull on first BNPL use, cached for 30 days
- **Default risk**: dynamic BNPL limit based on payment history (starting at ₹1,000, growing with on-time repayments)
- **Late payment**: grace period of 3 days, then daily late fee (₹5/day, capped at ₹50)
- **Analytics**: `order:bnpl_selected`, `order:bnpl_repayment_made`, `order:bnpl_default`
- **LEE**: `WSkeleton` for BNPL eligibility check, `WErrorState` on credit check failure, BNPL badge on checkout option
- **Risk mitigation**: device fingerprinting, max 3 active BNPL orders, velocity check (5 BNPL attempts/hour)

**Industry context:** Zepto Pay Later drives 12% of orders (Sep 2024 launch). Grab Cash Loan is Grab's #2 fintech product
by revenue. BNPL increases AOV 20-30% and conversion 5-10% at checkout.

### Pricing Transparency & Compliance

- Display full fee breakdown at checkout: delivery fee (₹16-30), platform fee (₹6-30), handling (₹6-25), small order
  surcharge (₹20-40 below ₹199-299 MOV)
- Fee waiver threshold: ₹399+ for free delivery (industry standard)
- **Dark pattern prohibition**: No COD surcharges, no hidden handling fees, no automatic payment method switching (CCPA
  2026 guidelines)
- Compliance audit flag: All fee structures must pass regulatory review before deployment

---

## Testing

Configured per [TESTING_STRATEGY.md](../TESTING_STRATEGY.md):

### Unit Tests

| Target                            | Coverage | Tool        |
| --------------------------------- | -------- | ----------- |
| Utilities (formatting, math, geo) | > 90%    | Jest        |
| Validators (Zod schemas)          | > 90%    | Jest        |
| Custom hooks                      | > 85%    | Jest + RNTL |
| State machine transitions         | 100%     | Jest        |
| TanStack Query cache tag logic    | > 85%    | Jest        |

### Integration Tests

| Scenario                              | Infrastructure                      | Tool                          |
| ------------------------------------- | ----------------------------------- | ----------------------------- |
| TanStack Query → Mock API Gateway     | Testcontainers (PostgreSQL + Redis) | Jest + `@faltu/testing-utils` |
| Firestore onSnapshot → Order tracking | Firebase Emulator                   | Jest                          |
| Cart persistence across app restart   | AsyncStorage mock                   | Jest                          |
| Deep link → Navigation resolution     | React Navigation test utils         | Jest                          |

### PACT Contract Tests

The buyer app is a consumer of these service contracts (verified at PR time):

| Provider        | Endpoint                        | Contract                     |
| --------------- | ------------------------------- | ---------------------------- |

> **Stage 1 live HTTP (subset):** `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status`,
> `POST /payments/checkout`, `GET /payments/:id`, `POST /payments/:id/confirm`, `GET /inventory/:storeId/:productId`,
> `GET /health`, `GET /openapi.json`. Catalog/cart/search/serviceability rows below are **target** only.

| Catalog Service | `GET /v1/catalog/products`      | `buyer-catalog.json`         |
| Order Service   | `POST /v1/orders`               | `buyer-order.json`           |
| Payment Service | `POST /v1/payments/checkout`    | `buyer-payment.json`         |
| Serviceability  | `GET /v1/serviceability/stores` | `buyer-serviceability.json`  |
| Cart Service    | `POST /v1/cart/items`           | `buyer-cart.json`            |
| Recommendations | `GET /v1/recommend`             | `buyer-recommendations.json` |

### E2E Journeys

| #   | Journey                                                            | Tool                          |
| --- | ------------------------------------------------------------------ | ----------------------------- |
| 1   | Browse → Add to cart → Checkout → Payment → Order created          | Detox (iOS) / Maestro (cross) |
| 2   | Item out of stock → Substitute suggested → Approve → Delivered     | Detox                         |
| 3   | Payment fails → Retry with different method → Success              | Detox                         |
| 4   | Order delayed → Proactive notification → Coupon received           | Detox + mock FCM              |
| 5   | Deep link → Order tracking screen                                  | Maestro                       |
| 6   | Offline → Browse cached catalog → Add to cart → Flush on reconnect | Maestro + Airplane mode       |
| 7   | Search → Filter → Product view → Add to cart                       | Detox                         |
| 8   | Subscription sign-up → Checkout with benefit applied *(Phase 5)*   | Detox                         |
| 9   | Claim flow → Photo upload → Auto-approve → Refund                  | Detox                         |
| 10  | Dark mode toggle → Theme persists across restart                   | Maestro                       |

### Performance Tests

| Test                | Tool                          | Frequency              | Pass Condition                         |
| ------------------- | ----------------------------- | ---------------------- | -------------------------------------- |
| Cold start          | Metro profiler                | Every release          | < 2.0s p95                             |
| Screen transition   | Reanimated profiler           | Every PR on navigation | < 300ms                                |
| List scroll (60fps) | FPS monitor                   | Weekly                 | No frame drops in 1000-item list       |
| Image loading       | `expo-image` metrics          | Weekly                 | < 1.0s on 4G emulation                 |
| API call latency    | k6 smoke test (30s, 50 req/s) | Every PR on API change | p95 < baseline × 1.5                   |
| Memory              | Xcode Instruments             | Every release          | < 200MB during 10-min browsing session |

### Coverage Targets

| Metric                    | Target                     |
| ------------------------- | -------------------------- |
| Unit + component coverage | > 85%                      |
| Integration coverage      | > 70% of API contracts     |
| PACT contract coverage    | 100% of consumed endpoints |
| E2E journey pass rate     | 100% before release        |
| Flaky test rate           | < 1%                       |

---

## Build

```bash
# Development
pnpm eco dev buyer

# Type-check
pnpm eco typecheck buyer

# Lint
pnpm eco lint buyer

# Test
pnpm eco test buyer

# Production build (iOS) — includes Sentry source maps
pnpm eco build:ios --profile production
EAS_BUILD_PROFILE=production sentry-cli releases new buyer-app@1.2.3
sentry-cli releases set-commits buyer-app@1.2.3 --auto
eas build --platform ios --profile production
sentry-cli releases files buyer-app@1.2.3 upload-sourcemaps ./dist
sentry-cli releases finalize buyer-app@1.2.3

# Production build (Android) — Hermes source maps
pnpm eco build:android --profile production
npx react-native bundle --platform android --dev false --entry-file index.js \
  --bundle-output main.jsbundle --sourcemap-output main.jsbundle.map
sentry-cli releases files buyer-app@1.2.3 upload-sourcemaps --dist 456 --rewrite ./main.jsbundle ./main.jsbundle.map

# Submit
eas submit

# E2E
pnpm eco e2e
pnpm eco e2e --journey order-to-delivery  # specific journey
```

### CI/CD Gates

| Gate                   | When                   | Command                            | Blocking       | Timeout |
| ---------------------- | ---------------------- | ---------------------------------- | -------------- | ------- |
| Unit + Component tests | Every commit           | `pnpm eco test buyer`              | Yes            | 5 min   |
| Type check             | Every commit           | `pnpm eco typecheck buyer`         | Yes            | 3 min   |
| Lint                   | Every commit           | `pnpm eco lint buyer`              | Yes            | 2 min   |
| Integration tests      | Every PR               | `pnpm eco test:integration buyer`  | Yes            | 10 min  |
| PACT contracts         | Every PR on API change | `pnpm eco test:pact buyer`         | Yes            | 5 min   |
| E2E                    | Every release          | `pnpm eco e2e`                     | Yes            | 30 min  |
| Load smoke             | Every PR (hot path)    | `pnpm eco drill:smoke --app buyer` | Warning        | 5 min   |
| Bundle size            | Every release          | `npx react-native-bundle-analyzer` | Warning > 12MB | 2 min   |

### Environment Variants

| Environment | Sentry DSN     | API Version  | Firebase Project | Mock Mode |
| ----------- | -------------- | ------------ | ---------------- | --------- |
| Development | Disabled       | `2026-07-01` | `faltu-dev`      | `true`    |
| Staging     | Staging DSN    | `2026-07-01` | `faltu-staging`  | `false`   |
| Production  | Production DSN | `2026-07-01` | `faltu-prod`     | `false`   |

**Env vars:** See [ENV.md](../ENV.md) — all `EXPO_PUBLIC_*` vars apply.
