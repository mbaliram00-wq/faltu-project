# Partner App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/partner-web`; Expo shell in `apps/partner-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — multi-role partner operations.

The Partner-facing app for catalog/menu management, order acceptance, sales tracking, and settlement monitoring.
Serves all partner types: restaurant, dark_store, qcom_dark_store, and kirana facilities.
Kitchen staff workflow has been split into a dedicated [kitchen-app](kitchen-app.md) (KDS with station routing and
multi-aggregator queue).

**Build phases:** Phase 2 (Foundation) — core catalog, order acceptance, sales dashboard. Phase 3 adds private label
catalog management, retail media campaign participation, B2B kirana partnership tools. Phase 5 adds AI menu optimizer,
agent-facing API (MCP/CLI).

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [AB_TESTING.md](../AB_TESTING.md) ·
[UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

## Architecture

| Aspect          | Choice                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Package         | `apps/partner-app`                                                                                                                              |
| Framework       | Expo / React Native                                                                                                                             |
| Navigation      | Bottom tabs + native stack + store selector                                                                                                     |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                                                  |
| Real-time       | Firestore `onSnapshot` for incoming orders                                                                                                      |
| Auth            | Firebase Auth (phone OTP) + `expo-secure-store`                                                                                                 |
| Crash Reporting | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                               |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                        |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                                                               |
| i18n            | `src/i18n/{locale}.json` — 13 locales                                                                                                           |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                                                    |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `@shopify/flash-list`, `expo-image`, `expo-secure-store`, `@sentry/react-native` |

---

## Performance Budgets

| Metric                          | Target (p95) | Measurement                |
| ------------------------------- | ------------ | -------------------------- |
| Cold start                      | < 2.5s       | Metro profiler             |
| Order queue load (50 orders)    | < 1.0s       | FlashList mount time       |
| Menu CRUD save                  | < 500ms      | TanStack Query timing      |
| Sales report load (30 days)     | < 2.0s       | Analytics Service query    |
| Settlement history load         | < 1.5s       | Payout Service query       |
| OnSnapshot → order card visible | < 500ms      | Firestore listener latency |
| JS bundle size                  | < 12MB       | Metro analyzer             |

---

## Key Screens

| Screen         | Route         | LEE States                                                                                                                | Analytics                                                                     |
| -------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Dashboard      | `Dashboard`   | `WSkeleton` for KPI cards + chart, `WErrorState` on load failure, `WEmptyState` "No sales data yet"                       | `partner:dashboard_viewed`                                                    |
| Orders         | `Orders`      | `WSkeleton` row for order cards, `WErrorState` on order fetch failure, `WEmptyState` "No orders today"                    | `partner:orders_viewed`, `partner:order_accepted`, `partner:order_rejected`   |
| Menu / Catalog | `Menu`        | `WSkeleton` card for product list, `WErrorState` on update failure, `WEmptyState` "No products yet — add your first item" | `partner:menu_viewed`, `partner:menu_item_added`, `partner:menu_item_updated` |
| Sales Report   | `Sales`       | `WSkeleton` for chart + table, `WErrorState` on report failure, `WEmptyState` "No sales in this period"                   | `partner:sales_viewed`                                                        |
| Settlements    | `Settlements` | `WSkeleton` for transaction list, `WErrorState` on settlement fetch failure, `WEmptyState` "No settlements yet"           | `partner:settlements_viewed`                                                  |
| Profile        | `Profile`     | `WSkeleton` for settings list                                                                                             | `partner:profile_viewed`                                                      |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for partner-app LEE matrix.

### Critical LEE Rules

1. **Orders screen is revenue-critical** — if orders fail to load, partner cannot accept. Show skeleton immediately,
   then `WErrorState` with retry + "Call support" fallback.
2. **Menu save must show inline feedback** — `WToast` on success, inline `WErrorState` on failure with field-level
   errors.
3. **Settlement data is financial** — `WSkeleton` while loading. Never show stale cached data without "Last synced X min
   ago" indicator.
4. **Offline banner** — `WOfflineBanner` persistent at top. Menu editing allowed offline (queued), order acceptance
   blocked.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedPartnerId, storeId: selectedStoreId });
```

### Manual Captures

| Scenario                                 | Capture Point               | Severity |
| ---------------------------------------- | --------------------------- | -------- |
| Order accept PATCH fails after 3 retries | `onError` catch              | error    |
| Menu bulk upload CSV parse failure       | File upload handler         | warning  |
| Settlement calculation mismatch          | Payout reconciliation       | error    |
| Firestore listener disconnected          | `onSnapshot` error callback | error    |
| Promo campaign save fails                | Campaign builder catch      | warning  |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
// src/hooks/usePartnerAnalytics.ts
import { analytics } from '@faltu/analytics';

export function usePartnerAnalytics() {
  return {
    trackOrderAction: (action: 'accepted' | 'rejected' | 'timeout', orderId: string) =>
      analytics.track(`partner:order_${action}`, { order_id: orderId }),
    trackMenuAction: (action: 'viewed' | 'item_added' | 'item_updated' | 'bulk_upload') =>
      analytics.track(`partner:menu_${action}`),
    trackSalesView: (period: 'daily' | 'weekly' | 'monthly') => analytics.track('partner:sales_viewed', { period }),
    trackCampaignAction: (action: 'created' | 'published' | 'paused', campaignId?: string) =>
      analytics.track(`partner:campaign_${action}`, { campaign_id: campaignId }),
  };
}
```

### Events

| Event                            | Properties                                   | Purpose              |
| -------------------------------- | -------------------------------------------- | -------------------- |
| `partner:dashboard_viewed`       | `store_count`, `period`                      | Dashboard engagement |
| `partner:order_accepted`         | `order_id`, `response_time_seconds`          | Acceptance tracking  |
| `partner:order_rejected`         | `order_id`, `reason`                         | Rejection analysis   |
| `partner:order_timeout`          | `order_id`                                   | SLA breach tracking  |
| `partner:menu_viewed`            | `item_count`, `category_count`               | Menu engagement      |
| `partner:menu_item_added`        | `category`, `price`, `has_image`             | Catalog growth       |
| `partner:menu_item_updated`      | `item_id`, `field_changed`                   | Menu maintenance     |
| `partner:menu_bulk_upload`       | `item_count`, `success_count`, `error_count` | Bulk ops reliability |
| `partner:sales_viewed`           | `period`, `revenue`, `order_count`           | Sales engagement     |
| `partner:settlements_viewed`     | `pending_count`, `total_amount`              | Settlement tracking  |
| `partner:campaign_created`       | `type`, `budget`, `duration_days`            | Promo adoption       |
| `partner:campaign_published`     | `campaign_id`                                | Campaign launch      |
| `partner:readiness_score_viewed` | `score`                                      | Readiness engagement |

---

## Data Flow: Order Acceptance

```
Restaurant Partner App
    │
    ├── Firestore onSnapshot (orders for storeId)
    │   New order arrives → notification + sound
    │   WSkeleton while snapshot loads
    │   Sentry.addBreadcrumb({ category: 'orders', message: 'new_order_received' })
    │
    ├── Accept: PATCH /v1/orders/{id}/status
    │   Body: { nextStatus: "STORE_ACCEPTED", actorRole: "partner" }
    │   90s SLA timer starts server-side
    │   analytics.track('partner:order_accepted', { order_id, response_time })
    │   WToast on success / WErrorState on failure
    │
    ├── Preparing: PATCH /v1/orders/{id}/status
    │   Body: { nextStatus: "PICKING" }
    │
    └── Ready: PATCH /v1/orders/{id}/status
        Body: { nextStatus: "PACKED" }
        analytics.track('partner:order_ready', { order_id, prep_duration })
```

---

## Menu Management

### Master-Local Pattern

Products use a Master-Local pattern (see [DATA_MODEL.md](../DATA_MODEL.md)):

| Action                  | Effect                                  | Analytics                                         |
| ----------------------- | --------------------------------------- | ------------------------------------------------- |
| Edit local price        | Affects this store only                 | `partner:menu_item_updated` {field: price}        |
| Edit local availability | Affects this store only                 | `partner:menu_item_updated` {field: availability} |
| Edit master name/image  | Propagates to all stores (sync-enabled) | `partner:menu_item_updated` {field: master}       |
| Add new product         | Creates local Product + MasterProduct   | `partner:menu_item_added`                         |

### Bulk Operations

- CSV upload for menu updates — validation errors returned per-row (field-level)
- Bulk price adjustment (% increase/decrease) — preview before apply
- Scheduled availability (lunch menu, dinner menu) — timezone-aware
- LEE: `WSkeleton` for CSV preview table, `WErrorState` per-row on parse failure, `WToast` on success

---

## Order Management

| State               | Partner Action   | SLA               | LEE                                            |
| ------------------- | ---------------- | ----------------- | ---------------------------------------------- |
| `PAYMENT_CONFIRMED` | Accept or reject | 90s auto-escalate | `WSkeleton` on load, neon red countdown at 30s |
| `STORE_ACCEPTED`    | Start preparing  | —                 | Status badge update                            |
| `PICKING`           | Mark ready       | < 4 min target    | `WToast` on ready                              |
| `PACKED`            | Wait for rider   | —                 | Rider ETA card                                 |
| `IN_TRANSIT`        | Monitor delivery | —                 | Live rider location on map                     |
| `DELIVERED`         | Order complete   | —                 | Confirmation banner                            |

---

## App-Specific Patterns

### Multi-Store Support

- Partners with multiple stores switch via store selector in header
- Each store has independent menu, orders, and sales data
- `ownerId` scopes all queries to owned stores
- Consolidated analytics across all owned stores
- LEE: `WSkeleton` while switching stores, `WErrorState` on store load failure

### Expiry Date Management

- Display MFG/expiry date for all packaged products in partner's catalog
- Partner can update batch/lot information per SKU
- Bulk expiry upload: CSV with SKU + batch + expiry date columns
- Regulatory compliance: FSSAI 2026 mandate
- Auto-alert: "5 SKUs expiring within 7 days — consider markdown"

### Real-Time Stock Sync Audit

- Show discrepancy between system stock and physical stock per SKU
- Flag when partner hasn't updated stock in >4h
- "Your store has 12 SKUs with stale stock data (last updated 6h ago)"
- Auto-reconciliation suggestion: "System shows 10 units of Milk but physical count was 8 — adjust to 8?"
- LEE: `WSkeleton` for audit table, `WErrorState` on sync failure

### Premium Catalog Tier

- Onboard partners into premium/gourmet program
- Dedicated catalog section for imported, artisanal, and high-margin products
- Separate dark store placement with temperature-controlled storage
- Higher commission rate but higher AOV (20-30% premium pricing)
- Blinkit Gourmet / Zepto Select pattern

### AI Menu Optimizer

- Suggest price adjustments based on demand patterns and competitor pricing
- Recommend new item additions: "Customers who buy Pasta also buy Garlic Bread — consider adding"
- Identify underperforming items: "Item X has < 5 orders/week — consider delisting or discounting"
- Gated behind feature flag `AI_MENU_OPTIMIZER`

### Promo Campaign Builder

- Self-serve campaign creation: "20% off on beverages, 3-7 PM, Store A only"
- Auto-calculate campaign cost and expected ROI
- Campaign performance dashboard: redemption rate, incremental revenue
- Scheduled promotions: recurring (every Friday evening) or one-time
- A/B experiment: `exp_promo_placement` — banner vs popup vs push
- LEE: `WSkeleton` for campaign preview, `WErrorState` on save failure

### Private Label Partnership

- Co-create own-brand products with WerOne (revenue share model)
- White-label packaging, dedicated catalog placement, higher margins
- Production via WerOne's partner network or partner's own facility
- Blinkit/Zepto private label pattern (see [research](../research/RESEARCH_FINDINGS_2026-07-17.md))

### B2B Quick Commerce Model

Enterprise-facing QC for office pantries, hotels, cafes, and institutions:

- B2B ordering portal: bulk quantities, scheduled recurring delivery (daily/weekly)
- Dedicated B2B pricing tier: volume discounts, net-30 payment terms
- Inventory pooling: reserve stock for B2B orders (separate from B2C)
- Route optimisation: B2B deliveries batched on off-peak routes (10 AM - 2 PM slot)
- Invoice generation: GST-compliant invoices auto-created per delivery
- Industry benchmark: Udaan/BigBasket B2B unit economics (Round 6 research)

**Features**:

- "Save as template" for recurring corporate orders
- Budget tracking per department/cost centre
- Approval workflow: employee orders → manager approves → dispatch
- Integration with corporate procurement systems (SAP, Zoho, Tally)
- Zomato B2B / Swiggy B2B pattern: 2-3% of total GMV from institutional orders

### B2B Kirana Partnership Platform

- Onboard local Kirana Nodes as delivery nodes for instant fulfillment
- Kirana stock becomes available on WerOne's platform (inventory-as-a-service)
- Revenue split on orders fulfilled from kirana inventory
- Reddit-validated pain point: Kirana Nodes losing business to QC platforms
- See: [research](../research/RESEARCH_FINDINGS_2026-07-17.md#2-reddit--user-pain-points--feature-requests)

### Retail Media Benchmarks & Monetisation

Industry-retail media ad benchmarks from Round 5 research:

| Metric                  | WerOne Target | Zepto | Instamart | Blinkit |
| ----------------------- | ------------- | ----- | --------- | ------- |
| Ad revenue as % of NRV  | 8-10%         | 7.9%  | 6.2%      | 8.1%    |
| CPC (rupees)            | ₹3-5          | ₹4.2  | ₹3.8      | ₹4.5    |
| Ad click-through rate   | 3-5%          | 4.1%  | 3.5%      | 4.8%    |
| Sponsored search uplift | 15-25%        | 18%   | 14%       | 22%     |

**Ad Formats**:

- Sponsored products in search results (top 3 positions)
- Category page banners (brand takeover slots)
- Checkout upsell: "Add ₹50 more for free delivery — sponsored by Brand X"
- In-cart promotion: "Brand Y offers ₹20 off on this item"

**Self-Serve Ad Console**:

- Campaign builder: budget, duration, target category, target pincode
- Auto-budget recommendation: "To reach 10K impressions in Sector 29, budget ₹5K/week"
- Performance dashboard: impressions, clicks, CPC, attributed sales
- Experiment creator: test 2 product images → pick winner by CTR
- Pay-per-click or pay-per-impression model
- Zepto generates 7.9% of NRV from advertising (see
  [research](../research/RESEARCH_FINDINGS_2026-07-17.md#7-industry-reports--market-context))
- See [Ad Platform](./ad-platform.md) for the self-serve campaign builder.

### Smart Substitution Engine

- When an item is out of stock, AI suggests closest match (size, brand, price tier)
- Partner configures substitution rules per category (upsell, equivalent, or none)
- Customer receives 1-tap approval notification via buyer app
- Onecart/Zepto clone pattern (see
  [research](../research/RESEARCH_FINDINGS_2026-07-17.md#1-github--open-source-landscape))

### Agent-Facing API for AI Ordering

- Expose menu and ordering capabilities via MCP/CLI interface
- Allow AI agents (Gopuff Go, DoorDash CLI pattern) to place orders programmatically
- Rate-limited, authenticated, with user confirmation gates
- See: [research](../research/RESEARCH_FINDINGS_2026-07-17.md#3-xtwitter--industry-trends--announcements)

### Q-Commerce Readiness Score

Composite score measuring how well the partner is set up for instant delivery:

- Pick time (avg time to prepare order): 30%
- Stock accuracy (physical vs system): 25%
- SLA compliance (orders accepted within 90s): 25%
- Catalog completeness (photos, prices, availability): 20%
- Score out of 100 with green/yellow/red status
- Recommendations for improvement per sub-score
- LEE: `WSkeleton` while score loads, `WErrorState` on computation failure

### Settlements

- Weekly payout cycle (configurable via `PAYOUT_SCHEDULE_HOUR`/`MINUTE`)
- Per-order breakdown: item total, platform fee, net payout
- Batch settlement view with downloadable CSV
- Aggregator payout reconciliation: "Your Swiggy sales this week: ₹12,400 — deposited: ₹12,050"
- LEE: `WSkeleton` for transaction list, `WEmptyState` "No settlements yet"

---

## Security

| Layer               | Implementation                                             | Reference                                               |
| ------------------- | ---------------------------------------------------------- | ------------------------------------------------------- |
| Auth                | Firebase Auth phone OTP, `expo-secure-store`               | [SECURITY.md](../SECURITY.md#authentication)            |
| RBAC                | `partner` role — scoped to `ownerId`                       | [SECURITY.md](../SECURITY.md#authorization)             |
| Data isolation      | All queries require `storeId` — cross-store access blocked | [SECURITY.md](../SECURITY.md#hyperlocal-data-isolation) |
| Certificate pinning | TrustKit (iOS) + Network Security Config (Android)         | [SECURITY.md](../SECURITY.md#certificate-pinning)       |
| Input validation    | Zod schemas on menu/order PATCH endpoints                  | [SECURITY.md](../SECURITY.md#api-security)              |
| Rate limiting       | 30 req/s per partner, 5 req/s for bulk operations          | [SECURITY.md](../SECURITY.md#rate-limiting)             |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 — critical for outdoor readability (partners often use phones in bright kitchens)
- Touch targets 48x48px — kitchen staff members may have wet/greasy fingers
- Order acceptance button must be large, high-contrast, with haptic confirmation
- Menu editing forms: clear field labels, error announcements via screen reader

---

## Notifications

| Trigger                   | Channel              | Display                                      | Analytics                |
| ------------------------- | -------------------- | -------------------------------------------- | ------------------------ |
| New order                 | FCM + in-app + sound | Order card with 90s timer                    | `partner:order_accepted` |
| SLA warning               | FCM + in-app         | "Accept within 30s" neon red alert           | —                        |
| New review                | FCM                  | Rating notification                          | —                        |
| Settlement available      | FCM                  | Payout summary                               | —                        |
| Low stock alert           | FCM                  | Replenishment suggestion                     | —                        |
| Expiry warning            | FCM                  | "5 SKUs expiring in 7 days"                  | —                        |
| Stock sync alert          | FCM                  | "Stock data stale for 6h — update now"       | —                        |
| Premium tier invite       | FCM                  | "You're invited to Gourmet program"          | —                        |
| Private label opportunity | FCM                  | "New co-brand product opportunity available" | —                        |
| B2B kirana order          | FCM                  | "Fulfill within 15 min"                      | —                        |
| Ad campaign milestone     | FCM                  | "10K impressions reached"                    | —                        |
| AI agent order            | FCM                  | "Review & confirm"                           | —                        |
| Campaign report           | FCM                  | "45 redemptions, ₹3.2K revenue"              | —                        |
| Readiness score drop      | FCM                  | "Your score dropped to 72"                   | —                        |

### Permission Flow

1. First login: request notification permission with explanation ("Get instant order alerts")
2. Accepting orders requires notifications enabled — prompt if denied
3. Sound can be disabled in settings, visual alerts remain

---

## Testing

### Unit Tests

| Target                                      | Coverage | Tool |
| ------------------------------------------- | -------- | ---- |
| Menu CRUD validation (Zod schemas)          | > 90%    | Jest |
| Order state machine (accept/reject/timeout) | 100%     | Jest |
| Settlement calculation                      | > 90%    | Jest |
| Readiness score computation                 | > 90%    | Jest |
| Bulk CSV parsing (valid + error rows)       | > 90%    | Jest |

### Integration Tests

| Scenario                                                | Infrastructure    | Tool |
| ------------------------------------------------------- | ----------------- | ---- |
| Firestore order onSnapshot → Accept PATCH               | Firebase Emulator | Jest |
| Menu CRUD → Catalog Service → PostgreSQL                | Testcontainers    | Jest |
| Campaign creation → Budget validation → Analytics event | Mock services     | Jest |
| Bulk CSV upload → Parse → Validate → Save               | File system mock  | Jest |

### PACT Contract Tests

| Provider          | Endpoint                       | Contract                      |
| ----------------- | ------------------------------ | ----------------------------- |
| Order Service     | `PATCH /v1/orders/{id}/status` | `partner-order.json`          |
| Catalog Service   | `GET /v1/catalog/products`     | `partner-catalog.json`        |
| Catalog Service   | `POST /v1/catalog/products`    | `partner-catalog-create.json` |
| Payout Service    | `GET /v1/payout/partner/{id}`  | `partner-payout.json`         |
| Analytics Service | `GET /v1/analytics/dashboard`  | `partner-analytics.json`      |

### E2E Journeys

| #   | Journey                                                             | Tool                    |
| --- | ------------------------------------------------------------------- | ----------------------- |
| 1   | Receive order → Accept → Mark preparing → Mark ready → Delivered    | Detox                   |
| 2   | Order received → Reject → Confirm rejection                         | Detox                   |
| 3   | SLA timeout → Order auto-cancelled → Notification received          | Detox                   |
| 4   | Menu add item → Edit price → Upload image → Save                    | Detox                   |
| 5   | Bulk CSV upload → Validation errors → Fix → Re-upload → Success     | Detox                   |
| 6   | Create promo campaign → Set schedule → Publish → Dashboard reflects | Detox                   |
| 7   | View settlements → Download CSV → Verify amounts                    | Detox                   |
| 8   | Switch between 3 stores → Data isolates correctly                   | Detox                   |
| 9   | Offline → Edit menu → Reconnect → Sync succeeds                     | Maestro + Airplane mode |

---

## Build

```bash
# Development
pnpm eco dev partner

# Type-check
pnpm eco typecheck partner

# Test
pnpm eco test partner

# Production build (iOS)
eas build --platform ios --profile production
sentry-cli releases new partner-app@1.0.2
sentry-cli releases set-commits partner-app@1.0.2 --auto
sentry-cli releases files partner-app@1.0.2 upload-sourcemaps ./dist
sentry-cli releases finalize partner-app@1.0.2

# Production build (Android)
eas build --platform android --profile production

# E2E
pnpm eco e2e --app partner
```

### CI/CD Gates

| Gate               | When                   | Command                      | Blocking |
| ------------------ | ---------------------- | ---------------------------- | -------- |
| Unit + Integration | Every commit           | `pnpm eco test partner`      | Yes      |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact partner` | Yes      |
| E2E                | Every release          | `pnpm eco e2e --app partner` | Yes      |

**Env vars:** `EXPO_PUBLIC_DEMO_VENDOR_ID` for dev mode (see [ENV.md](../ENV.md)). Requires `EXPO_PUBLIC_SENTRY_DSN` for
production.
