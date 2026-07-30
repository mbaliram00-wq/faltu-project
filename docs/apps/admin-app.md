# Admin App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/admin-web`; Expo shell in `apps/admin-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Web (React) — admin dashboards are desktop-first. Complex data tables, charts, multi-monitor workflows,
and BFF-secured auth.

The operations admin app for fleet management, dispatch override, system config, fraud review, and real-time monitoring.
Used by the Ops team during peak hours and incident response. Support ticket management has been split into a dedicated
[support-agent-app](support-agent-app.md), and manager-level oversight into a dedicated [manager-app](manager-app.md).

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md) · [LOAD_TESTING.md](../LOAD_TESTING.md)

**Build phase:** Phase 1 (MVP) — core live map, dispatch override, order search. Phase 2 adds incident response,
analytics dashboards, compliance monitoring. Phase 3 adds fraud console. Phase 5 adds ML fraud detection.

---

## Architecture

| Aspect          | Choice                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Package         | `apps/admin-app`                                                                                                   |
| Platform        | Web (React)                                                                                                        |
| Framework       | React (Vite + React Router)                                                                                        |
| Navigation      | React Router (layout routes + sidebar drawer)                                                                      |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                     |
| Real-time       | Native WebSocket (browser API) for live fleet telemetry                                                            |
| Auth            | BFF session cookie — API Gateway terminates OAuth, role: `admin`                                                   |
| Crash Reporting | Sentry (`@sentry/react`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                         |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                           |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                                  |
| i18n            | `src/i18n/{locale}.json` — 4 locales (en, hi, bn, ta)                                                              |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                       |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@tanstack/react-table`, `recharts`, `react-hook-form`, `@sentry/react` |

---

## Performance Budgets

| Metric                            | Target (p95) | Measurement                   |
| --------------------------------- | ------------ | ----------------------------- |
| Cold start                        | < 2.5s       | Lighthouse CI                 |
| Live dashboard load               | < 1.5s       | WebSocket data + chart render |
| Fleet heatmap render (200 riders) | < 1.0s       | Map SDK marker render         |
| Fraud review queue load           | < 1.0s       | TanStack Query timing         |
| System config save                | < 500ms      | TanStack Query timing         |
| Cost dashboard load               | < 2.0s       | Analytics Service query       |
| JS bundle size                    | < 12MB       | Vite bundle analyzer          |

Web apps use **Lighthouse CI** in the CI/CD pipeline to catch performance regressions. Thresholds match the cold-start targets above — any PR that drops a metric below the target fails the pipeline.

### Image Loading Strategy

- Standard HTML `<img>` with `loading="lazy"` for below-fold images
- `loading="eager"` for hero/avatar images (above fold)
- Responsive images via `srcSet` + `sizes` for product/catalog images
- CDN image transforms (width, quality, format=webp) for user-uploaded content

---

## Key Screens

| Screen                | Route       | LEE States                                                                             | Analytics                                       |
| --------------------- | ----------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Live Dashboard        | `Dashboard` | `WSkeleton` for KPI cards + map, `WErrorState` on load failure                         | `admin:dashboard_viewed`                        |
| Fleet Map (Eagle Eye) | `EagleEye`  | `WSkeleton` for map placeholder, `WErrorState` on location fetch failure               | `admin:eagle_eye_viewed`                        |
| Dispatch Control      | `Dispatch`  | `WSkeleton` for unassigned orders, `WErrorState` on dispatch failure                   | `admin:dispatch_override`, `admin:force_assign` |
| Orders                | `Orders`    | `WSkeleton` for order list, `WErrorState` on search failure, `WEmptyState` "No orders" | `admin:order_search`                            |
| Fraud Review          | `Fraud`     | `WSkeleton` for flagged orders, `WEmptyState` "No flags"                               | `admin:fraud_reviewed`, `admin:fraud_resolved`  |
| System Config         | `Config`    | `WSkeleton` for config list, `WErrorState` on save failure                             | `admin:config_changed`                          |
| Analytics             | `Analytics` | `WSkeleton` for charts, `WErrorState` on query failure                                 | `admin:analytics_viewed`                        |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for admin-app LEE matrix.

### Critical LEE Rules

1. **Live dashboard is real-time critical** -- WebSocket data feeds the entire ops team. Never show stale data without
   indicator.
2. **Dispatch override must not fail silently** -- `WErrorState` with retry. If dispatch fails, admin must know
   immediately.
3. **Fraud review queue** -- `WSkeleton` on load. Review actions must be idempotent (tapping review twice must not
   double-process).
4. **System config changes are audit-trailed** -- `WToast` on success with diff display. Rollback option within 60s.
5. **P0 incident alerts** -- full-screen modal cannot be dismissed without acknowledgment. Sound + vibration.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VITE_APP_ENV,
  release: process.env.VITE_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedAdminId });
```

### Manual Captures

| Scenario                         | Capture Point            | Severity |
| -------------------------------- | ------------------------ | -------- |
| Dispatch force-assign fails      | Dispatch API catch       | error    |
| Fleet map rider data stale > 30s | Location ingestion check | warning  |
| Fraud detection pipeline error   | Fraud service catch      | error    |
| System config save fails         | Config service catch     | error    |
| Cost dashboard query times out   | Analytics Service catch  | error    |
| Dark pattern audit alert         | Audit service callback   | warning  |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function useAdminAnalytics() {
  return {
    trackDashboardAction: (action: string) => analytics.track(`admin:dashboard_${action}`),
    trackDispatchAction: (action: string, reason: string) => analytics.track(`admin:${action}`, { reason }),
    trackFraudAction: (action: string, flagType: string) =>
      analytics.track(`admin:fraud_${action}`, { flag_type: flagType }),
    trackConfigChange: (setting: string, value: unknown) => analytics.track('admin:config_changed', { setting, value }),
  };
}
```

### Events

| Event                           | Properties                                          | Purpose              |
| ------------------------------- | --------------------------------------------------- | -------------------- |
| `admin:dashboard_viewed`        | `live_orders`, `active_riders`, `sla_pct`           | Dashboard engagement |
| `admin:eagle_eye_viewed`        | `rider_count`, `surge_zones`                        | Fleet monitoring     |
| `admin:dispatch_override`       | `order_id`, `reason`                                | Manual dispatch      |
| `admin:force_assign`            | `order_id`, `rider_id`, `reason`                    | Force assign         |
| `admin:order_search`            | `query`, `result_count`                             | Order lookup         |
| `admin:fraud_reviewed`          | `flag_id`, `flag_type`, `action` (review/ban/clear) | Fraud handling       |
| `admin:fraud_resolved`          | `flag_id`, `resolution`                             | Fraud resolution     |
| `admin:config_changed`          | `setting`, `old_value`, `new_value`                 | Config tracking      |
| `admin:surge_zone_flagged`      | `zone_id`, `intensity`                              | Surge management     |
| `admin:maintenance_toggled`     | `mode` (on/off)                                     | Maintenance tracking |
| `admin:analytics_viewed`        | `report_type`, `period`                             | Analytics engagement |
| `admin:dark_pattern_detected`   | `store_id`, `pattern_type`                          | Compliance           |
| `admin:competitor_alert_viewed` | `competitor`, `alert_type`                          | Competitor tracking  |
| `admin:cost_alert_viewed`       | `store_id`, `cost_center`, `value`                  | Cost monitoring      |

---

## Live Dashboard

The I3 dashboard (see [REALTIME_OPS_DASHBOARD.md](../REALTIME_OPS_DASHBOARD.md)) provides at-a-glance operational
status:

```
+------------------------------------------------------------------+
|  Live: 342 orders     Active: 89 riders     SLA: 94%             |
+------------------------------------------------------------------+
|  +----------+  +----------+  +--------------+                     |
|  |  Surge   |  |  Breach  |  |  Unassigned  |                     |
|  |  Zone A  |  |  12 ord  |  |   8 orders   |                     |
|  +----------+  +----------+  +--------------+                     |
|                                                                    |
|  +----------------------------------------------------------+    |
|  |              Fleet Heatmap (Map)                          |    |
|  |  Bullet Active rider   Bullet Idle rider                  |    |
|  |  Star Surge zone     Warning Breach risk                  |    |
|  +----------------------------------------------------------+    |
+------------------------------------------------------------------+
```

---

## Fleet Management (Eagle Eye)

### Rider Heatmap

- Real-time rider positions on map
- Color-coded: green (idle), blue (on delivery), red (offline > 5 min)
- Click rider -> see current order, status, shift time, earnings today

### Demand Clustering

- Orders aggregated into 1km sectors
- Surge detection: sector intensity > 70% (8 orders) triggers alert
- Visual heatmap overlay on map

### Interventions

| Action                 | Endpoint                           | When                          |
| ---------------------- | ---------------------------------- | ----------------------------- |
| Force-assign rider     | `POST /v1/dispatch/force-assign`   | No auto-match after 60s       |
| Override dispatch zone | `POST /v1/dispatch/override-zone`  | Rider congestion              |
| Flag surge zone        | `POST /v1/dispatch/surge-flag`     | Manual surge activation       |
| Send broadcast         | `POST /v1/notifications/broadcast` | Emergency rider communication |

---

## Dispatch Override

Used when auto-dispatch fails or manual intervention is needed:

```bash
# Force-assign a specific rider to an order
POST /v1/dispatch/force-assign
{ "orderId": "ord_123", "riderId": "rider_456", "reason": "Nearest rider not responding" }

# Override auto-dispatch for a zone
POST /v1/dispatch/override-zone
{ "zoneId": "gurgaon_sector_29", "mode": "manual", "reason": "Rider shortage" }
```

---

## Fraud Review Queue

Fraud Detection Service flags suspicious orders for manual review:

| Flag Type        | Criteria                               | Action              |
| ---------------- | -------------------------------------- | ------------------- |
| GPS spoofing     | Speed > 250 km/h or hex jump > 5 in 5s | Review -> ban rider |
| Payment velocity | > 10 failed attempts in 5 min          | Block user          |
| Collusion        | Same rider + store pattern > 5x/day    | Investigate         |
| Fake order       | New user + high value + no history     | Verify phone        |

See [FAILURE_MODES.md](../FAILURE_MODES.md) for full failure taxonomy.

---

## System Configuration

Admin can toggle system-wide settings:

| Setting                      | Key                     | Values              |
| ---------------------------- | ----------------------- | ------------------- |
| Platform maintenance         | `PLATFORM_MAINTENANCE`  | `true` / `false`    |
| Auto-dispatch enabled        | `autoDispatch`          | `true` / `false`    |
| Surge pricing enabled        | `surgePricing`          | `true` / `false`    |
| SLA store acceptance timeout | `storeAcceptSLASweepMs` | ms (default: 15000) |
| Max rider capacity per zone  | `maxRidersPerZone`      | integer             |

---

## App-Specific Patterns

### Dark Pattern Audit Console

- Monitor all checkout flows for hidden fees, auto-selection, deceptive defaults
- CCPA anti-dark-pattern compliance dashboard
- Automated alerts: "Payment method was auto-switched to COD for 15% of users in Store A"
- Audit log of all payment method changes, fee additions, default selections
- Required by 2026 CCPA guidelines (Reddit: Zepto fined for cash-handling fee dark pattern)

### AI Fraud Detection Upgrade

- Beyond GPS spoofing: pattern-of-life analysis per rider
- Device fingerprint clustering: detect collusion rings
- Delivery ring detection: same devices at multiple delivery points
- Real-time score: transaction risk score (0-100) on every order
- Auto-hold for high-risk orders (>90 score) -> manual review queue

### Compliance Incident Log

- Track FSSAI notices, Buyer complaints, regulatory responses
- Automated compliance reporting to regulators
- Incident resolution workflow: acknowledge -> investigate -> remediate -> report
- Dashboard: open vs resolved compliance incidents per store

### Platform Intelligence (Competitor Monitoring)

Track competitor landscape per neighbourhood (Muul / ClickPost Prism / RDA pattern):

- Competitor pricing per SKU per store (Blinkit, Zepto, Instamart)
- Competitor stockout rates per category
- New competitor store openings: "Zepto opened a new store 500m from Store A -- impact expected"
- Share of search: where WerOne ranks vs competitors for top keywords

### Real-Time Cost Dashboard

Network-wide cost monitoring per store per hour:

| Cost Centre                   | Today   | WoW Change | Alert Threshold |
| ----------------------------- | ------- | ---------- | --------------- |
| Labour cost per order         | Rs 20.0 | Up 8%      | > Rs 25         |
| Delivery cost per order       | Rs 28.5 | Down 2%    | > Rs 35         |
| Rent-to-revenue ratio         | 4.8%    | Up 0.3pp   | > 6%            |
| Waste/GMV %                   | 2.3%    | Down 0.5pp | > 3.5%          |
| Infrastructure cost per order | Rs 3.2  | --         | > Rs 5          |

- Store-level drill-down: which stores are driving cost outliers
- Auto-alert: "Store D labour cost hit Rs 27/order -- overstaffed vs order volume"
- Benchmark card: compare against network average and top-quartile stores
- Cost trend forecasting: "If current trajectory holds, Store B becomes unviable in 6 weeks"

### Enhanced Competitor Monitoring Dashboard

Real-time competitive intelligence across neighbourhoods:

- Price comparison: WerOne vs Blinkit vs Zepto vs Instamart per top-100 SKUs
- Availability tracker: "Zepto out of stock on Amul Butter in Sector 29 -- opportunity"
- New store opening alerts: "Blinkit permits filed for Sector 45 -- prepare defense"
- Promotion monitor: "Zepto running Rs 50 off on orders > Rs 299 -- respond?"
- Share of search trend: WerOne ranking for top 50 search terms vs competitors

### Dark Store Infrastructure Cost Monitoring

Track and optimise per-store operational costs:

- Energy consumption dashboard: kWh per store per day, temperature-zone breakdown
- EV charging station utilisation: cost per charge, peak/off-peak ratio
- Maintenance cost per sq ft: compare across stores, flag outliers
- Lease renewal calendar: "Store E lease expires in 90 days -- renegotiate"
- Infrastructure cost benchmarking: store vs network vs industry
- Automated energy-saving mode during low-demand hours (post-midnight)

### Fleet Ops Console (Eagle Eye Pro) *(Phase 2)*

Dedicated dispatch supervisor view for live fleet monitoring — used by shift leads at dedicated consoles.

- **Full-screen live map** with 200+ rider markers, colour-coded by status (idle/en route/delivering/offline)
- **Zone heatmap overlay**: demand density per H3 hexagon, surge zones highlighted in amber/red
- **Rider inspector**: click any rider → see current order, shift duration, earnings today, SLA score, last active time
- **Batch operations**: select multiple riders → send zone broadcast, force-rebalance across zones
- **Shift handoff timeline**: who's coming online/offline in next 2 hours, coverage gaps flagged
- **Historical playback**: replay fleet positions for the past N hours for incident analysis
- **Monitor layout**: designed for dual-monitor setups (map on primary, data panels on secondary)

Separate from the dispatch override screen — this is a monitoring-first view with no write operations on the main map.
Write operations (force-assign, rebalance) open in a side panel to prevent accidental dispatch changes.

### AI Operations Co-Pilot

- "What's the most common reason for SLA breaches across the network today?"
- "Show me stores below viability threshold (400 orders/day)"
- "Which 5 SKUs have the highest waste rate this month?"
- "Forecast next week's order volume by city"
- Plain-English analytics powered by Analytics Service + Gemini

### Consolidated Analytics Console

- Multi-platform revenue reconciliation (WerOne + Swiggy + Zomato)
- Per-channel P&L: revenue, commission, refunds, net payout
- Auto-match payouts from each platform
- Export: consolidated financial report for accounting

### Private Label Performance Dashboard

- Own-brand SKU analytics: margin contribution, sell-through rate, repeat purchase %
- Compare vs branded equivalents: "WerOne Home Cleaning sells 2x faster than Brand X"
- Recommendation: "Expand private label into paper towels -- category margin is 40%"

### Incident Response Integration

- One-tap access to runbooks from [RUNBOOK.md](../RUNBOOK.md)
- Correlation ID search across all services
- Service health check buttons (ping each service endpoint)
- Emergency mode: bypass RBAC for P0 incidents

### Live Fleet Telemetry (Phase 1)

- Real-time GPS tracking with geofenced order pickups/dropoffs — all riders on single map view
- AI-driven dispatch optimization: auto-assign orders to nearest rider, continuously recalculate routes
- Drag-and-drop dispatch override: ops can manually reassign any order to any rider (FleetPanda pattern)
- Rider safety dashboard: speed alerts, rest break compliance, accident detection via accelerometer
- Predictive maintenance alerts: battery low, tire pressure, service due — 89% failure prediction accuracy (FleetRabbit benchmark)

### Incident Response (Phase 2)

- P0 incident alert: full-screen modal with acknowledge requirement, sound + vibration
- Incident classification: delivery failure, rider accident, system outage, fraud ring detected
- Automated runbook execution: one-click initiate "all hands" with pre-defined Slack/MS Teams channel + zoom bridge
- Post-incident report auto-generation: timeline, affected orders, actions taken, resolution time
- 72-hour post-mortem tracker: compliance with SECURITY.md incident response SLA

### Fraud Detection Console (Phase 3)

- Flagged transaction queue with risk score (rule-based Phase 1, ML Phase 5)
- GPS spoofing detection: multi-signal verification (GPS + WiFi + Bluetooth + cell towers) — not GPS-only
- Device fingerprint dashboard: IMEI locking enforcement, duplicate device detection, emulator/clone detection
- Delivery time anomaly detection: 3σ deviation from store average → auto-flag
- Fraud ring detection: device overlap analysis, shared payment methods, coordinate clustering
- Review actions: approve/reject/escalate with one click. Idempotent processing.

### Regulatory Compliance Dashboard (Phase 2)

- FSSAI compliance: shelf-life violation alerts, quarterly FoSCoS reporting export, expired product tracking
- Gig worker welfare: welfare fee accrual dashboard (₹0.50/delivery Karnataka), state-wise compliance
- EV fleet transition: EV-only zone compliance, emissions dashboard, charging infrastructure status
- CCPA dark pattern audit: checkout flow review console, hidden fee detection, auto-selection audit log

### Analytics & Cost Intelligence (Phase 2)

- Cost per delivery dashboard: rider pay + platform fee + handling + delivery fee — trended daily
- Vehicle utilization rate: active riders / total riders per hour — heatmap visualization
- Unit economics per store: revenue - COGS - delivery cost - platform cost = contribution margin
- Dark store performance: pick time p95, pack accuracy %, waste %, fill rate %, orders/store/day
- Cost anomaly detection: unexpected spikes flagged with drill-down to root cause

---

## Security

| Layer               | Implementation                                               | Reference                                         |
| ------------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| Auth                | BFF session cookie (API Gateway terminates OAuth)            | [SECURITY.md](../SECURITY.md#authentication)      |
| RBAC                | `admin` role -- full system access                           | [SECURITY.md](../SECURITY.md#authorization)       |
| Input validation    | Zod schemas on all config endpoints                          | [SECURITY.md](../SECURITY.md#api-security)        |
| Rate limiting       | 50 req/s per admin                                           | [SECURITY.md](../SECURITY.md#rate-limiting)       |
| Audit log           | All dispatch overrides, config changes, fraud actions logged | [SECURITY.md](../SECURITY.md#audit-logging)       |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 for all dashboard data
- Touch targets 44x44px minimum
- Screen reader: `accessibilityLabel` on all map markers, KPI cards, action buttons
- Colour-coded severity badges have text labels (not colour-only)
- Map: pinch-to-zoom, voice-over for rider markers

### Keyboard Navigation

- All interactive elements must be reachable via Tab
- Modals trap focus while open; Tab/Shift+Tab cycles within the modal
- Esc closes overlays, dialogs, and side panels
- Arrow keys navigate table rows and data grid cells
- Custom shortcuts documented per-screen (e.g. `D` for Dashboard, `O` for Orders)
- WCAG 2.1 AA requirement — full keyboard operability without mouse

---

## Notifications

| Trigger               | Channel            | Display                               | Analytics                       |
| --------------------- | ------------------ | ------------------------------------- | ------------------------------- |
| P0 incident detected  | FCM + in-app alarm | Full-screen alert with runbook link   | `admin:dashboard_viewed`        |
| SLA breach spike      | FCM                | "12 orders breached" banner           | --                              |
| Dispatch failure      | In-app             | "8 orders unassigned" warning         | `admin:dispatch_override`       |
| Surge zone detected   | In-app             | "Zone A -- surge active" map overlay  | `admin:surge_zone_flagged`      |
| Fraud alert           | In-app             | Review queue count badge              | `admin:fraud_reviewed`          |
| Dark pattern detected | FCM + in-app       | "COD auto-switch detected in Store A" | `admin:dark_pattern_detected`   |
| Compliance notice     | FCM                | "New FSSAI notice received"           | --                              |
| Competitor alert      | In-app             | "Zepto opened store near Store A"     | `admin:competitor_alert_viewed` |
| Consolidation alert   | In-app             | "Store C below viability for 14 days" | `admin:cost_alert_viewed`       |

### Permission Flow

1. First login: request notification + sound permissions
2. P0 incident alerts require full notification access
3. Dispatch failure alerts require persistent notification channel (Android)

---

## Testing

### Unit Tests

| Target                                 | Coverage | Tool |
| -------------------------------------- | -------- | ---- |
| Dispatch override state machine        | 100%     | Jest |
| Fraud detection rule engine            | > 90%    | Jest |
| Dark pattern detection logic           | > 90%    | Jest |
| Cost dashboard aggregation             | > 90%    | Jest |
| Competitor monitoring data accuracy    | > 85%    | Jest |
| System config validation (Zod schemas) | > 90%    | Jest |

### Integration Tests

| Scenario                                                        | Infrastructure         | Tool |
| --------------------------------------------------------------- | ---------------------- | ---- |
| Force-assign dispatch -> Rider receives -> Order status updated | Mock Dispatch Service  | Jest |
| Fraud flag -> Review -> Resolve -> Audit log entry              | Mock Fraud Service     | Jest |
| Config toggle -> System behaviour reflects change               | Mock Config Service    | Jest |
| Cost dashboard query -> Store drill-down -> Data accurate       | Mock Analytics Service | Jest |
| Competitor price change -> Alert generated -> Admin notified    | Mock WebSocket         | Jest |

### PACT Contract Tests

| Provider          | Endpoint                           | Contract              |
| ----------------- | ---------------------------------- | --------------------- |
| Dispatch Service  | `POST /v1/dispatch/force-assign`   | `admin-dispatch.json` |
| Fraud Service     | `GET /v1/fraud/flags`              | `admin-fraud.json`    |
| Analytics Service | `GET /v1/analytics/cost-dashboard` | `admin-cost.json`     |
| Config Service    | `PATCH /v1/config`                 | `admin-config.json`   |

### E2E Journeys

| #   | Journey                                                                             | Tool  |
| --- | ----------------------------------------------------------------------------------- | ----- |
| 1   | Live dashboard loads -> Fleet heatmap renders -> Surge zone detected -> Admin flags | Playwright |
| 2   | Dispatch auto-fail -> Force-assign rider -> Rider receives -> Order in progress     | Playwright |
| 3   | Fraud flag appears -> Review order context -> Ban rider -> Audit logged             | Playwright |
| 4   | Config toggle maintenance mode -> All apps show maintenance banner -> Toggle off    | Playwright |
| 5   | Cost dashboard -> Drill into Store A -> Identify cost outlier -> Alert acknowledged | Playwright |
| 6   | Competitor alert -> View competitor details -> Price comparison displayed           | Playwright |
| 7   | Dark pattern detected -> Review -> Remediate -> Compliance logged                   | Playwright |
| 8   | P0 incident -> Full-screen alert -> Acknowledge -> Runbook access -> Resolve        | Playwright |

---

## Build

```bash
# Development
pnpm eco dev admin

# Type-check
pnpm eco typecheck admin

# Test
pnpm eco test admin

# Production build
pnpm eco build admin

# E2E
pnpm eco e2e --app admin
```

### CI/CD Gates

| Gate               | When                   | Command                    | Blocking       |
| ------------------ | ---------------------- | -------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test admin`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact admin` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app admin` | Yes            |
| Bundle size        | Every release          | Vite bundle analyzer       | Warning > 12MB |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_DEMO_PASSWORD` for dev demo mode.
