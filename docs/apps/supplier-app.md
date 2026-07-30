# Supplier App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/supplier-web`; Expo shell in `apps/supplier-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — B2B supply chain operations.

The Supplier-facing app for B2B supply chain operations — inventory management, order fulfillment, pricing, and
settlements. Part of Phase 3 growth alongside private labels and retail media.

**Industry benchmark:** Zomato Hyperpure ₹1,840 Cr/qtr (+93% YoY), 62% of revenue from non-restaurant B2B (Blinkit
sellers).

**Build phases:** Phase 3 (Growth) — core inventory, orders, pricing, settlements. Phase 5 adds auto-replenishment ML,
delivery schedule builder, settlement dispute portal.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [AB_TESTING.md](../AB_TESTING.md) ·
[UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

## Architecture

| Aspect          | Choice                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package         | `apps/supplier-app`                                                                                                                                         |
| Framework       | Expo / React Native                                                                                                                                         |
| Navigation      | Bottom tabs + native stack                                                                                                                                  |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                                                              |
| Real-time       | WebSocket for incoming order notifications, Firestore for status updates                                                                                    |
| Auth            | Firebase Auth (phone OTP) + `expo-secure-store`                                                                                                             |
| Crash Reporting | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                                           |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                                     |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                                                                           |
| i18n            | `src/i18n/{locale}.json` — English + Hindi (Phase 3 launch)                                                                                                 |
| API Version     | `Accept-Version: 2026-10-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                                                                |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `@shopify/flash-list`, `expo-image`, `expo-secure-store`, `react-native-reanimated`, `@sentry/react-native` |

---

## Performance Budgets

| Metric                          | Target (p95) | Measurement                |
| ------------------------------- | ------------ | -------------------------- |
| Cold start                      | < 2.5s       | Metro profiler             |
| Order queue load (50 orders)    | < 1.0s       | FlashList mount time       |
| Inventory snapshot load         | < 1.5s       | TanStack Query timing      |
| Stock update save               | < 500ms      | B2B Service mutation       |
| Replenishment order creation    | < 1.0s       | B2B Service mutation       |
| Settlement report load (30 day) | < 2.0s       | Payout Service query       |
| JS bundle size                  | < 10MB       | Metro analyzer             |

---

## Key Screens

| Screen            | Route                 | LEE States                                                                                                           | Analytics                                                |
| ----------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Dashboard         | `Dashboard`           | `WSkeleton` for KPIs, `WErrorState` on network failure, `WEmptyState` if no orders today                             | `supplier:dashboard_viewed`                                       |
| Inventory         | `Inventory`           | `WSkeleton` for product list, `WErrorState` on fetch failure, `WEmptyState` "No products listed"                     | `supplier:inventory_viewed`, `inventory:stock_updated`            |
| Orders            | `Orders`              | `WSkeleton` for order cards, `WErrorState` on fetch failure, `WEmptyState` "No orders yet"                          | `supplier:orders_viewed`, `orders:fulfilled`, `orders:cancelled`  |
| Order Detail      | `Order/{orderId}`     | `WSkeleton` for timeline, `WErrorState` on fetch failure                                                             | `supplier:order_detail_viewed`                                    |
| Pricing           | `Pricing`             | `WSkeleton` for price list, `WErrorState` on update failure                                                          | `supplier:pricing_viewed`, `pricing:bulk_updated`                 |
| Settlements       | `Settlements`         | `WSkeleton` for payout history, `WEmptyState` "No settlements"                                                       | `supplier:settlements_viewed`, `settlement:dispute_raised`        |
| Profile           | `Profile`             | `WSkeleton` for settings                                                                                             | `supplier:profile_viewed`, `profile:delivery_windows_updated`     |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for the full supplier-app LEE matrix.

### Implementation Rules

1. **Skeleton first** — every list/data screen renders `WSkeleton` immediately on mount. Never a blank screen or spinner.
2. **Error boundary** — `AppErrorBoundary` wraps the root navigator. Inline `WErrorState` on fetch failures with "Try Again" button.
3. **Offline banner** — `WOfflineBanner` at top when `NetInfo` detects offline. Cached inventory remains visible.
4. **Retry pattern** — every `WErrorState` has a "Try Again" button. Auto-retry on network reconnect.
5. **Empty ≠ Error** — empty states use illustrations with CTAs (e.g. "Start adding products"), never error icons.

---

---

## Crash Reporting

Configured per [CRASH_REPORTING.md](../CRASH_REPORTING.md):

```typescript
// src/providers/SentryProvider.ts
import * as Sentry from '@sentry/react-native';

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  tracesSampleRate: 0.2,
  beforeSend(event) {
    if (event.user) {
      delete event.user.email;
      delete event.user.phone;
    }
    return event;
  },
});

Sentry.setTag('app_type', 'supplier');
```

### Release Health Targets

- Crash-free session rate: > 99.0%
- New issues per release: < 3

---

## Analytics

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

### Events Per Screen

| Event                                  | Properties                                                      |
| -------------------------------------- | --------------------------------------------------------------- |
| `supplier:dashboard_viewed`            | `order_count`, `revenue_today`, `stock_alerts`                  |
| `supplier:inventory_viewed`            | `total_skus`, `low_stock_count`                                 |
| `supplier:inventory_stock_updated`     | `sku_id`, `new_quantity`, `batch`                               |
| `supplier:orders_viewed`               | `status`, `date_range`                                          |
| `supplier:order_detail_viewed`         | `order_id`, `status`                                            |
| `supplier:orders_fulfilled`            | `order_id`, `sku_count`                                         |
| `supplier:orders_cancelled`            | `order_id`, `reason`                                            |
| `supplier:pricing_viewed`              | `sku_count`                                                     |
| `supplier:pricing_bulk_updated`        | `sku_count`, `new_prices`                                       |
| `supplier:settlements_viewed`          | `period`                                                        |
| `supplier:settlement_dispute_raised`   | `settlement_id`, `amount`                                       |
| `supplier:profile_viewed`              | —                                                               |
| `supplier:profile_delivery_windows_updated` | `windows`                                                  |

---

## App-Specific Patterns

### Inventory Management

- Real-time stock levels via B2B Supply Chain Service (`/v1/b2b/inventory`)
- Batch stock update: select multiple SKUs → set quantity → confirm
- Low stock alerts: push notification when SKU drops below threshold
- Replenishment auto-generation when stock < min (gated by `B2B_AUTO_REPLENISH`)

### Order Fulfillment

- Incoming orders from dark stores and restaurant kitchens
- Accept/decline with SLA timer (auto-decline after 15 min)
- Packing confirmation → handoff to shared dispatch network
- Order history with filtering by date, status, buyer

### Pricing & MOQ

- Per-SKU base pricing with MOQ tiers (₹100 @ 50 units, ₹90 @ 200 units)
- Bulk price editor: upload CSV or inline edit
- Delivery fee configuration per pincode cluster
- Price change history and approval workflow

### Settlements

- Weekly payout aggregation (shared Payout Service infrastructure)
- Settlement report: net amount + deduction breakdown
- Dispute resolution: raise ticket for mismatch within 7 days
- GST-compliant invoice auto-generation per settlement cycle

### Delivery Schedule

- Configure delivery windows (morning 6-10am, afternoon 12-4pm, evening 6-10pm)
- Route-optimized dispatch via shared Logistics Service
- Shared rider network with QC — different queue, same dispatch infrastructure
- Real-time tracking of inbound delivery vehicles

---

## Data Flow

```
Supplier App                    API Gateway         B2B Supply Chain Svc     Shared Infrastructure
    │                               │                      │                        │
    ├── PATCH /v1/b2b/inventory ───►├─────────────────────►│                        │
    │   (batch stock update)        │                      │ Validate + persist     │
    │   ◄── 200 OK ────────────────┤◄─────────────────────┤                        │
    │                               │                      │                        │
    ├── GET /v1/b2b/orders ────────►├─────────────────────►│                        │
    │   (incoming orders)           │                      │ Query PostgreSQL        │
    │   ◄── order list ────────────┤◄─────────────────────┤                        │
    │                               │                      │                        │
    ├── POST /v1/b2b/orders/ ──────►├─────────────────────►│                        │
    │       {id}/accept             │                      │ Publish to Redpanda     │
    │                               │                      │    ├──► Dispatch Svc    │
    │                               │                      │    └──► Notification    │
    │   ◄── 200 OK ────────────────┤◄─────────────────────┤                        │
```

---

## Security

| Layer                | Implementation                                                 | Reference                                          |
| -------------------- | -------------------------------------------------------------- | -------------------------------------------------- |
| Auth                 | Firebase Auth phone OTP, `expo-secure-store`                   | [SECURITY.md](../SECURITY.md#authentication)       |
| API auth             | JWT injected via @faltu/api-client interceptor                 | [SECURITY.md](../SECURITY.md#jwt-validation)       |
| Input validation     | Zod schemas on all API calls                                   | [SECURITY.md](../SECURITY.md#api-security)         |
| Rate limiting        | 10 req/s per supplier, 429 with Retry-After                    | [SECURITY.md](../SECURITY.md#rate-limiting)        |
| PII masking          | Phone/email stripped from Sentry + analytics                   | [SECURITY.md](../SECURITY.md#pii-handling-rules)   |
| Session management   | Token auto-refresh, force-logout on 401                        | [SECURITY.md](../SECURITY.md#authentication)       |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 for all inventory data tables
- Touch targets 44x44px minimum
- Screen reader: `accessibilityLabel` on all action buttons, order cards, KPI badges
- Colour-coded stock status (in-stock/low/out) have text labels (not colour-only)
- Form validation errors surfaced via `role="alert"` live regions (Web views)

---

## Notifications

| Trigger                        | Channel            | Display                                    | Analytics                       |
| ------------------------------ | ------------------ | ------------------------------------------ | ------------------------------- |
| New order received             | FCM                | "New order #123 — 45 items to fulfil"      | `supplier:order_received`       |
| Stock level low                | FCM + in-app       | "SKU-789 below threshold — reorder now"    | `supplier:stock_low_alert`      |
| Payment settled                | FCM + SMS          | "₹12,450 settled for last week — view"     | `supplier:settlement_received`  |
| Order deadline approaching     | In-app             | "Order #123 due in 30 min"                 | `supplier:deadline_reminder`    |
| Price change (FMCG supplier)   | FCM                | "5 SKUs updated — new rates effective EOD" | `supplier:price_change`         |
| Subscription renewal notice    | FCM + email        | "Your plan renews in 7 days"               | `supplier:renewal_reminder`     |

---

## Testing

Configured per [TESTING_STRATEGY.md](../TESTING_STRATEGY.md):

### Unit Tests

| Target                            | Coverage | Tool |
| --------------------------------- | -------- | ---- |
| Utilities (pricing, stock math)   | > 90%    | Jest |
| Custom hooks                      | > 85%    | Jest + RNTL |
| TanStack Query cache tag logic    | > 85%    | Jest |

### Integration Tests

| Scenario                              | Infrastructure                      | Tool                          |
| ------------------------------------- | ----------------------------------- | ----------------------------- |
| TanStack Query → Mock B2B Service     | Testcontainers (PostgreSQL + Redis) | Jest + `@faltu/testing-utils` |
| WebSocket → Order notification        | Mock WebSocket server               | Jest                          |
| Expo Secure Store → Auth persistence  | Jest mock                           | Jest                          |

### PACT Contract Tests

The supplier app is a consumer of these service contracts (verified at PR time):

| Provider               | Endpoint                        | Contract                     |
| ---------------------- | ------------------------------- | ---------------------------- |
| B2B Supply Chain Svc   | `GET /v1/b2b/inventory`         | `supplier-inventory.json`    |
| B2B Supply Chain Svc   | `GET /v1/b2b/catalog/search`    | `supplier-catalog.json`      |
| B2B Supply Chain Svc   | `POST /v1/b2b/inventory/batch`  | `supplier-inventory-batch.json` |
| Payout Service         | `GET /v1/payouts/settlements`   | `supplier-settlements.json`  |

### E2E Journeys

| #  | Journey                                                | Tool        |
|----| ------------------------------------------------------ | ----------- |
| 1  | Login → Dashboard → View inventory                     | Maestro     |
| 2  | Update stock → Confirm change reflected                 | Maestro     |
| 3  | Receive order → Accept → Mark packed                    | Detox       |
| 4  | View settlement → Raise dispute                        | Maestro     |
| 5  | Bulk price update → Verify on order creation            | Detox       |
| 6  | Search catalog → Filter by category → View product      | Maestro     |
| 7  | Receive low stock push → Tap → Replenish stock          | Maestro     |
| 8  | Configure delivery windows → Verify schedule saved      | Detox       |

### Coverage Targets

| Metric                    | Target |
| ------------------------- | ------ |
| Unit + component coverage | > 85%  |
| Integration coverage      | > 70% of API contracts |
| PACT contract coverage    | 100% of consumed endpoints |
| E2E journey pass rate     | 100%   |

---

### A/B Testing

No active experiments in current scope. Experiments may be added post-launch using the [AB_TESTING.md](../AB_TESTING.md) framework (SPRT statistical engine + `useExperiment()` hook).

## Build

```bash
# Development
pnpm eco dev supplier

# Type-check
pnpm eco typecheck supplier

# Lint
pnpm eco lint supplier

# Test
pnpm eco test supplier

# Production build
pnpm eco build:ios --profile production
pnpm eco build:android --profile production
```

### CI/CD Gates

| Gate                   | When                   | Command                             | Blocking | Timeout |
| ---------------------- | ---------------------- | ----------------------------------- | -------- | ------- |
| Unit + Component tests | Every commit           | `pnpm eco test supplier`            | Yes      | 5 min   |
| Type check             | Every commit           | `pnpm eco typecheck supplier`       | Yes      | 3 min   |
| Lint                   | Every commit           | `pnpm eco lint supplier`            | Yes      | 2 min   |
| E2E                    | Every release          | `pnpm eco e2e --app supplier`       | Yes      | 20 min  |
| Bundle size            | Every release          | `npx react-native-bundle-analyzer`  | Warning  | 2 min   |

---

### Environment Variants

| Environment | API Version  | Firebase Project | Mock Mode |
| ----------- | ------------ | ---------------- | --------- |
| Development | `2026-10-01` | `faltu-dev`      | `true`    |
| Staging     | `2026-10-01` | `faltu-staging`  | `false`   |
| Production  | `2026-10-01` | `faltu-prod`     | `false`   |
