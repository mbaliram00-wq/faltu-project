# Ad Platform

**Last Updated:** 2026-07-19

The self-serve advertising platform for FMCG brands — campaign management, ad inventory, billing, and ROAS analytics.
Phase 3 build, gated at 100K+ orders/month. Admin app shares the `admin` role for ad moderation and platform
configuration.

**Industry:** ₹4,900 Cr combined ad revenue (Blinkit + Zepto + Instamart) in FY26. 15% of Blinkit's revenue from ads.
3-8% conversion vs 1.5-3% Meta/Google.

**Build phases:** Phase 3 (Growth) — core sponsored search, cart injection, brand shelves. Phase 5 adds self-serve
campaign builder, programmatic bidding, cookieless targeting, agentic ad optimization.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [AB_TESTING.md](../AB_TESTING.md) ·
[UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

## Architecture

| Aspect          | Choice                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Package         | `apps/ad-platform`                                                                                         |
| Platform        | Web (React) — desktop-first campaign builder, responsive for tablet                                        |
| Framework       | React (Vite + React Router)                                                                                |
| Navigation      | React Router (sidebar layout + nested routes for campaigns, analytics, billing)                            |
| Data Fetching   | RTK Query (`@faltu/api`)                                                                                   |
| Real-time       | WebSocket for live campaign metrics (impressions, clicks, spend burn rate)                                 |
| Auth            | BFF session cookie — API Gateway terminates OAuth, roles: `brand`, `admin`                                 |
| Crash Reporting | Sentry (`@sentry/react`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                 |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                    |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                          |
| i18n            | `src/i18n/{locale}.json` — 2 locales (en, hi)                                                              |
| API Version     | `Accept-Version: 2026-10-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                               |
| Key Packages    | `@faltu/ui`, `@faltu/api`, `@faltu/types`, `@faltu/analytics`, `@tanstack/react-table`, `recharts`, `react-hook-form`, `zod`, `@sentry/react` |

---

## Performance Budgets

| Metric                                 | Target (p95) | Measurement                   |
| -------------------------------------- | ------------ | ----------------------------- |
| Cold start                             | < 2.0s       | Vite profiler                 |
| Campaign builder form load             | < 1.0s       | RTK Query timing              |
| Dashboard load (30-day metrics)        | < 1.5s       | Ad Service query              |
| Analytics report load (90-day)         | < 2.5s       | Analytics Service query       |
| Inventory availability check           | < 500ms      | Ad Inventory query            |
| Campaign save / publish                | < 1.0s       | Ad Service mutation           |
| Real-time spend burn rate update       | < 2.0s       | WebSocket data + chart render |
| Billing history load                   | < 1.5s       | Billing Service query         |
| JS bundle size                         | < 8MB        | Vite analyzer                 |

---

## Key Screens

| Screen            | Route        | LEE States                                                                                         | Analytics                                    |
| ----------------- | ------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Dashboard         | `Dashboard`  | `WSkeleton` for KPI row + chart area, `WErrorState` on load failure, `WEmptyState` "Launch your first campaign" | `ad:dashboard_viewed`                        |
| Campaigns         | `Campaigns`  | `WSkeleton` for campaign cards, `WErrorState` on fetch failure, `WEmptyState` "No campaigns yet — create one"   | `ad:campaigns_viewed`, `ad:campaign_created`  |
| Campaign Builder  | `Campaigns/new` | `WSkeleton` for form sections, `WErrorState` on save failure                                      | `ad:campaign_builder_opened`, `ad:campaign_saved` |
| Analytics         | `Analytics`  | `WSkeleton` for chart grid + table, `WErrorState` on query failure, `WEmptyState` "No data yet — campaigns pending" | `ad:analytics_viewed`, `ad:report_exported`   |
| Billing           | `Billing`    | `WSkeleton` for invoice list + balance card, `WErrorState` on billing fetch, `WEmptyState` "No billing activity" | `ad:billing_viewed`, `ad:payment_made`        |
| Brand Shelf       | `BrandShelf` | `WSkeleton` for shelf preview, `WErrorState` on inventory fetch, `WEmptyState` "No shelf products — add your first" | `ad:brand_shelf_viewed`, `ad:shelf_product_added` |
| Inventory         | `Inventory`  | `WSkeleton` for placement table, `WErrorState` on availability fetch, `WEmptyState` "No ad slots available" | `ad:inventory_viewed`                         |
| Settings          | `Settings`   | `WSkeleton` for profile form                                                                       | `ad:settings_viewed`                          |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for ad-platform LEE matrix.

### Critical LEE Rules

1. **Dashboard is revenue-critical** — brand advertisers check ROAS daily. Show `WSkeleton` immediately, then
   `WErrorState` with retry. Never show stale cached ROAS without "Last synced X min ago" indicator.
2. **Campaign save must show inline feedback** — `WToast` on success with estimated delivery reach, `WErrorState` on
   failure with field-level errors (budget, targeting, creative).
3. **Billing data is financial** — `WSkeleton` while loading. Never cache billing amounts without explicit "As of X"
   timestamp. Download invoice must work offline (generated server-side).
4. **Ad inventory is time-sensitive** — `WSkeleton` while fetching available slots. Auto-refresh every 60s. Show
   "Inventory updated X sec ago" indicator.
5. **True ROAS trap** — Dashboard ROAS is computed on net price (not MRP). Display `True ROAS` and `Platform ROAS`
   side-by-side with a tooltip explaining the difference to maintain advertiser trust.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_APP_ENV,
  release: import.meta.env.VITE_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedBrandId, role: currentRole });
```

### Manual Captures

| Scenario                                       | Capture Point                | Severity |
| ---------------------------------------------- | ---------------------------- | -------- |
| Campaign publish PATCH fails after 3 retries   | `onQueryStarted` catch       | error    |
| Creative upload fails (file too large / format) | File upload handler          | warning  |
| Billing payment webhook mismatch                | Billing reconciliation       | error    |
| ROAS calculation anomaly (outlier detection)    | Analytics Service callback   | warning  |
| Ad inventory price fetch failure                | Inventory Service catch      | error    |
| Brand shelf save fails                          | Campaign builder catch       | warning  |

### Release Health Targets

- Crash-free session rate: > 99.5%
- Crash-free user rate: > 99.0%
- New issues per release: < 3

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function useAdAnalytics() {
  return {
    trackCampaignAction: (action: 'created' | 'published' | 'paused' | 'archived', campaignId?: string) =>
      analytics.track(`ad:campaign_${action}`, { campaign_id: campaignId }),
    trackDashboardView: (period: '7d' | '30d' | '90d') => analytics.track('ad:dashboard_viewed', { period }),
    trackAnalyticsExport: (format: 'csv' | 'pdf', campaignId?: string) =>
      analytics.track('ad:report_exported', { format, campaign_id: campaignId }),
    trackPaymentAction: (action: 'initiated' | 'completed' | 'failed', amount: number) =>
      analytics.track(`ad:payment_${action}`, { amount_paisa: amount }),
  };
}
```

### Events

| Event                            | Properties                                    | Purpose                |
| -------------------------------- | --------------------------------------------- | ---------------------- |
| `ad:dashboard_viewed`            | `active_campaigns`, `total_spend`, `period`    | Dashboard engagement   |
| `ad:campaigns_viewed`            | `campaign_count`, `status_filter`              | Campaign listing       |
| `ad:campaign_created`            | `format`, `budget_paisa`, `target_category`    | Campaign creation      |
| `ad:campaign_saved`              | `campaign_id`, `is_draft`                      | Campaign save          |
| `ad:campaign_published`          | `campaign_id`, `budget_paisa`, `duration_days` | Campaign launch        |
| `ad:campaign_paused`             | `campaign_id`, `reason`                        | Campaign pause         |
| `ad:campaign_archived`           | `campaign_id`                                  | Campaign archive       |
| `ad:analytics_viewed`            | `report_type`, `period`, `campaign_count`      | Analytics engagement   |
| `ad:report_exported`             | `format`, `campaign_id`, `row_count`           | Report download        |
| `ad:billing_viewed`              | `invoice_count`, `outstanding_balance`         | Billing tracking       |
| `ad:payment_made`                | `amount_paisa`, `payment_method`               | Payment tracking       |
| `ad:brand_shelf_viewed`          | `product_count`, `shelf_type`                  | Brand shelf engagement |
| `ad:shelf_product_added`         | `product_id`, `category`                       | Shelf management       |
| `ad:inventory_viewed`            | `available_slots`, `format_filter`             | Inventory browsing     |
| `ad:budget_recommendation_used`  | `recommended_amount`, `target_audience`        | Budget recommendation  |
| `ad:true_roas_viewed`            | `platform_roas`, `true_roas`, `gap_pct`        | ROAS transparency      |

---

## Data Flow: Campaign Lifecycle

```
Brand Advertiser (Web App)
    │
    ├── Campaign Builder (React Hook Form + Zod)
    │   Form fields: name, format, budget, duration, targeting, creative
    │   Budget recommendation: Ad Service (:3035) predicts reach
    │   validation: Zod schema on submit + API-side validation
    │   WSkeleton for budget preview, WErrorState on save failure
    │
    ├── Publish: POST /v1/ad/campaigns
    │   Body: { name, format, budgetPaisa, startDate, endDate, targetCategory, targetPincodes, creativeUrl }
    │   Response: { campaignId, estimatedReach, estimatedImpressions }
    │   analytics.track('ad:campaign_published', { campaign_id, budget_paisa })
    │   WToast on success / WErrorState on validation failure
    │
    ├── Live Dashboard: WebSocket → RTK Query cache update
    │   Real-time metrics: impressions, clicks, spend, CPC, CTR
    │   15s polling fallback if WebSocket disconnected
    │   Sentry.addBreadcrumb({ category: 'campaign', message: 'live_metrics_updated' })
    │
    └── Analytics: GET /v1/ad/analytics/{campaignId}?period=30d
        Response: { impressions, clicks, spendPaisa, attributedOrders, platformRoas, trueRoas }
        True ROAS computed server-side on net price (not MRP)
        analytics.track('ad:report_exported', { format, campaign_id })
```

---

## Feature Flags

| Flag                           | Default  | Description                                        |
| ------------------------------ | -------- | -------------------------------------------------- |
| `AD_PLATFORM_ENABLED`          | `false`  | Master toggle — only enable at 100K+ orders/month  |
| `AD_CAMPAIGN_SELF_SERVE`       | `true`   | Brand self-serve campaign builder vs managed service|
| `AD_CART_INJECTION`            | `false`  | Cart injection ad format (Phase 3.5)               |
| `AD_PUSH_NOTIFICATION_ADS`     | `false`  | Push notification ad format (Phase 3.5)            |
| `AD_BRAND_SHELF`               | `true`   | Brand shelf / premium visibility packages          |
| `AD_BUDGET_RECOMMENDATION`     | `true`   | Auto-budget recommendation engine                  |
| `AD_TRUE_ROAS_REPORTING`       | `true`   | True ROAS (net price) vs Platform ROAS (MRP)       |
| `AD_COMPETITOR_CONQUESTING`    | `false`  | Brand showcase competitor conquesting               |
| `AD_AUTO_PAUSE_ON_BUDGET`      | `true`   | Auto-pause campaign when budget exhausted           |

---

## App-Specific Patterns

### Campaign Builder

Self-serve campaign creation with guided steps:

| Step          | Fields                                                                  | Validation                                     |
| ------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| Objective     | Awareness, Consideration, Conversion                                    | Required                                       |
| Format        | Sponsored search, Category banner, Cart injection, Push notification    | At least one format                            |
| Budget        | Daily cap (₹), Total budget (₹), Duration (start/end)                  | Min ₹500/day, max set by brand tier            |
| Targeting     | Category, Pincode list, Device type (all / mobile / web)                | At least one category or pincode               |
| Creative      | Image (JPEG/PNG, < 5MB, 1200x628), Headline (30 chars), Description (90)| Image dimensions validated client-side + server |
| Review        | Summary card with estimated reach, impressions, CTR forecast            | Read-only confirmation step                    |

- Budget recommendation auto-calculated: "To reach 10K impressions in Sector 29, budget ₹5K/week"
- A/B experiment support: test 2 creatives → pick winner by CTR (gated behind `exp_ad_creative_test`)
- Draft save allowed at any step — `WToast` on save
- LEE: `WSkeleton` for budget preview, `WErrorState` per-field on validation, `WToast` on publish

### Ad Inventory

Available ad slots and pricing visible to brands:

| Format               | Placement                              | Pricing Model | Price Range       | Min Commitment      |
| -------------------- | -------------------------------------- | ------------- | ----------------- | ------------------- |
| Sponsored search     | Top 3 positions in search results      | CPC           | ₹2-₹22            | ₹500/day            |
| Category banner      | Hero banner on category landing pages  | CPM           | ₹120-₹850         | ₹5,000/week         |
| Cart injection       | In-cart promotion below order summary  | CPC           | ₹3-₹10            | ₹1,000/day          |
| Push notification ad | Brand push within buyer notification   | CPM           | ₹400-₹850         | ₹10,000/campaign    |
| Brand shelf          | Dedicated brand section on home screen | CPM           | ₹300-₹600         | ₹15,000/week        |

- Inventory availability varies by city, category, and time of day
- Auto-suggest: "Your target pincode has 8 available slots in Grocery this week"
- LEE: `WSkeleton` for availability table, `WErrorState` on fetch failure

### Billing Models

| Model | Description                             | Payment Terms          | Invoice Trigger                            |
| ----- | --------------------------------------- | ---------------------- | ------------------------------------------ |
| Prepay| Wallet-based — add funds before campaign| Immediate via Razorpay | On fund addition                           |
| Postpay | Invoice at end of billing cycle          | Net-15 for verified brands | Campaign end or monthly cycle          |

- Wallet top-up via Razorpay PaymentProvider
- Auto-pause campaign when wallet balance < running campaign budget
- Downloadable GST-compliant invoice per cycle
- Spend cap alerts: "Your campaign has spent 80% of budget — top up to avoid pause"
- LEE: `WSkeleton` for invoice list, `WEmptyState` "No billing activity yet", `WErrorState` on payment failure

### ROAS Reporting

True ROAS is the primary metric — computed on net price (post-discount, post-promotion) to avoid the 40-60% overstatement
trap of Platform ROAS (which uses MRP).

| Metric         | Formula                          | Purpose                              |
| -------------- | -------------------------------- | ------------------------------------ |
| Platform ROAS  | (Attributed orders × MRP) / Spend| Dashboard vanity metric (overstated) |
| True ROAS      | (Attributed orders × Net price) / Spend | Actual return to brand      |
| Gap %          | (Platform ROAS - True ROAS) / True ROAS × 100 | Transparency indicator     |

- Industry benchmarks: True ROAS 1.2-2.5x vs Platform ROAS 3.5-5x
- **Blinkit:** Platform ROAS 3.5-5x / True ROAS 1.2-2x
- **Zepto:** Platform ROAS 3-5x / True ROAS 1.3-2.5x
- Both metrics displayed side-by-side in dashboard with in-line documentation
- Analytics export includes both values in CSV/PDF
- LEE: `WSkeleton` for ROAS chart, `WErrorState` on query failure

### Brand Shelf

Premium visibility package — dedicated brand section on the buyer-app home screen:

- Curated product selection (brand selects 8-16 products)
- Custom shelf name and hero image
- Performance metrics: shelf views, product clicks, add-to-cart rate
- Experiment: shelf creative vs control (no shelf)
- Billing: CPM ₹300-₹600, weekly commitment
- LEE: `WSkeleton` for shelf preview, `WErrorState` on publish failure

### Campaign Performance Dashboard

Real-time and historical metrics per campaign:

```
+------------------------------------------------------------------+
|  My Summer Campaign                                         Live |
|  Daily budget: ₹2,500    Spent: ₹18,200 / ₹50,000               |
+------------------------------------------------------------------+
|  +-----------+  +---------+  +----------+  +------------------+  |
|  |  CTR      |  |  CPC    |  |  CPM     |  |  Attrib. Orders  |  |
|  |  4.2%     |  |  ₹6.50  |  |  ₹340    |  |  342             |  |
|  +-----------+  +---------+  +----------+  +------------------+  |
|                                                                    |
|  +----------------------------------------------------------+    |
|  |  Spend Burn Rate (chart)                                  |    |
|  |  ████████████████░░░░░░░░░░  63% of daily budget used     |    |
|  +----------------------------------------------------------+    |
|                                                                    |
|  +----------------------------------------------------------+    |
|  |  ROAS Comparison                                           |    |
|  |  Platform ROAS: 4.2x  |  True ROAS: 2.8x  |  Gap: 50%    |    |
|  |  [Learn why True ROAS is lower]                             |    |
|  +----------------------------------------------------------+    |
+------------------------------------------------------------------+
```

---

## Security

| Layer               | Implementation                                                     | Reference                                         |
| ------------------- | ------------------------------------------------------------------ | ------------------------------------------------- |
| Auth                | BFF session cookie — API Gateway terminates OAuth, roles: `brand`, `admin` | [SECURITY.md](../SECURITY.md#authentication)      |
| RBAC                | `brand` role — scoped to own campaigns and billing; `admin` — full platform config | [SECURITY.md](../SECURITY.md#authorization)       |
| Data isolation      | All campaign queries scoped to `brandId` — cross-brand access blocked | [SECURITY.md](../SECURITY.md#data-isolation)      |
| Input validation    | Zod schemas on campaign create/update endpoints, creative upload  | [SECURITY.md](../SECURITY.md#api-security)        |
| Rate limiting       | 20 req/s per brand, 5 req/s for campaign publish                  | [SECURITY.md](../SECURITY.md#rate-limiting)        |
| Audit log           | All campaign publish/pause/budget changes logged                  | [SECURITY.md](../SECURITY.md#audit-logging)        |
| Creative moderation | Admin review queue for flagged creatives (NSFW, competitor IP)    | [CONTENT_MODERATION.md](../CONTENT_MODERATION.md)  |

---

## Testing

### Unit Tests

| Target                                   | Coverage | Tool    |
| ---------------------------------------- | -------- | ------- |
| Campaign builder validation (Zod schemas) | > 90%    | Vitest  |
| Budget calculation + spend burn rate     | 100%     | Vitest  |
| ROAS computation (Platform vs True)      | 100%     | Vitest  |
| Billing invoice line items               | > 90%    | Vitest  |
| Creative upload validation               | > 90%    | Vitest  |
| Targeting rule engine                    | > 90%    | Vitest  |

### Integration Tests

| Scenario                                        | Infrastructure          | Tool    |
| ----------------------------------------------- | ----------------------- | ------- |
| Campaign create → Publish → Budget deducted     | Mock Ad Service         | Vitest  |
| Ad inventory fetch → Availability grouped       | Mock Inventory Service  | Vitest  |
| Billing invoice → Payment → Wallet updated      | Mock Billing Service    | Vitest  |
| Analytics query → ROAS computed → Export CSV    | Mock Analytics Service  | Vitest  |
| Creative upload → Moderation review → Approved  | Mock Moderation Service | Vitest  |

### PACT Contract Tests

| Provider          | Endpoint                        | Contract                   |
| ----------------- | ------------------------------- | -------------------------- |
| Ad Service        | `POST /v1/ad/campaigns`         | `ad-campaign-create.json`  |
| Ad Service        | `GET /v1/ad/campaigns/{id}`     | `ad-campaign.json`         |
| Analytics Service | `GET /v1/ad/analytics/{id}`     | `ad-analytics.json`        |
| Billing Service   | `GET /v1/ad/billing/{brandId}`  | `ad-billing.json`          |
| Inventory Service | `GET /v1/ad/inventory`          | `ad-inventory.json`        |

### E2E Journeys

| #   | Journey                                                                           | Tool      |
| --- | --------------------------------------------------------------------------------- | --------- |
| 1   | Create campaign → Set budget → Add creative → Publish → Dashboard reflects        | Playwright |
| 2   | Dashboard loads → KPI row shows → ROAS comparison displayed → Export report       | Playwright |
| 3   | View ad inventory → Filter by category → Select slot → Pre-fill campaign form     | Playwright |
| 4   | Top up wallet → View invoice → Download PDF → Balance updates                     | Playwright |
| 5   | Create brand shelf → Add products → Publish → Preview on buyer app                | Playwright |
| 6   | Campaign budget exhausted → Auto-pause → Notification → Re-activate with top-up   | Playwright |
| 7   | Creative flagged → Admin reviews → Brand notified → Re-upload → Published         | Playwright |
| 8   | Analytics export (CSV) → Verify True ROAS column matches dashboard                | Playwright |
| 9   | Campaign paused mid-flight → Resume → Spend burn rate recalculates                | Playwright |

---

## Build

```bash
# Development
pnpm eco dev ad-platform

# Type-check
pnpm eco typecheck ad-platform

# Lint
pnpm eco lint ad-platform

# Test
pnpm eco test ad-platform

# Production build
pnpm eco build ad-platform

# Preview production build locally
pnpm eco preview ad-platform

# Deploy
pnpm eco deploy ad-platform

# E2E
pnpm eco e2e --app ad-platform
```

### Sentry Release

```bash
pnpm eco build ad-platform
sentry-cli releases new ad-platform@1.0.0
sentry-cli releases set-commits ad-platform@1.0.0 --auto
sentry-cli releases files ad-platform@1.0.0 upload-sourcemaps ./dist
sentry-cli releases finalize ad-platform@1.0.0
```

### CI/CD Gates

| Gate               | When                    | Command                           | Blocking       |
| ------------------ | ----------------------- | --------------------------------- | -------------- |
| Unit + Integration | Every commit            | `pnpm eco test ad-platform`       | Yes            |
| PACT contracts     | Every PR on API change  | `pnpm eco test:pact ad-platform`  | Yes            |
| E2E                | Every release           | `pnpm eco e2e --app ad-platform`  | Yes            |
| Bundle size        | Every release           | Vite analyzer                     | Warning > 8MB  |
| Lighthouse         | Every release           | `pnpm eco lighthouse ad-platform` | Warning < 80   |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 for all campaign data tables
- Touch targets 44x44px minimum
- Screen reader: `accessibilityLabel` on all action buttons, KPI cards, campaign list items
- Colour-coded budget status (green/yellow/red) have text labels (not colour-only)
- Form validation errors surfaced via `role="alert"` live regions

---

## Notifications

| Trigger                                     | Channel            | Display                                       | Analytics                          |
| ------------------------------------------- | ------------------ | --------------------------------------------- | ---------------------------------- |
| Campaign budget exhausted                   | FCM + email        | "Campaign paused — top up ₹5K to resume"      | `ad:budget_exhausted`              |
| Creative rejected (admin review)            | FCM                | "Creative #123 rejected — upload revised"     | `ad:creative_rejected`             |
| Performance milestone (10K impressions)     | In-app + email     | "Your campaign reached 10K impressions today" | `ad:milestone_reached`             |
| Campaign end (EOD)                          | Email              | "Campaign ended — download performance CSV"   | `ad:campaign_ended`                |
| Payment failed (auto-pay)                   | FCM + email        | "Auto-pay failed — update payment method"     | `ad:payment_failed`                |
| True ROAS alert (below 1.5x)                | In-app             | "True ROAS dropped to 1.2x — review targeting"| `ad:roas_alert`                    |

---

## Environment Variants

| Variable                  | Required | Purpose                                       |
| ------------------------- | -------- | --------------------------------------------- |
| `VITE_API_URL`            | Yes      | API Gateway origin                            |
| `VITE_WS_URL`             | Yes      | WebSocket endpoint for live campaign metrics  |
| `VITE_SENTRY_DSN`         | No       | Sentry error reporting DSN                    |
| `VITE_RAZORPAY_KEY_ID`    | Yes      | Razorpay PaymentProvider key ID               |
| `VITE_APP_ENV`            | Yes      | `development` / `staging` / `production`      |
| `VITE_APP_VERSION`        | Yes      | Semver string for Sentry releases             |
| `VITE_USE_MOCK`           | No       | Toggle mock data vs real API                  |
| `VITE_DEMO_BRAND_ID`      | No       | Demo mode brand ID for dev and staging        |
| `VITE_AD_PLATFORM_ENABLED`| No       | Feature flag override (default: true in dev)  |
| `VITE_AD_SERVICE_URL`     | No       | Ad Service URL override (defaults to gateway) |

**Full reference:** [ENV.md](../ENV.md)
