# Manager App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/manager-web`; Expo shell in `apps/manager-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Web (React) — managers work from desktop. Data-heavy dashboards, team rosters, inventory tables are all
desktop-optimized workflows.

Dedicated app for store, fleet, and operations managers -- split from the monolithic admin-app to give managers a
command-centre interface for multi-store oversight, team management, inventory control, and financial reporting without
the admin's system-level controls.

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

**Build phase:** Phase 1 (MVP) — core multi-store dashboard, inventory oversight, financial reports. Phase 2 adds team scheduling, performance analytics, compliance monitoring. Phase 3 adds gourmet store management.

---

## Architecture

| Aspect          | Choice                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Package         | `apps/manager-app`                                                                                                 |
| Platform        | Web (React)                                                                                                        |
| Framework       | React (Vite + React Router)                                                                                        |
| Navigation      | React Router (layout routes + sidebar + store switcher)                                                            |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                     |
| Real-time       | Native WebSocket (browser API) for live store metrics                                                              |
| Auth            | BFF session cookie — API Gateway terminates OAuth, role: `manager`                                                 |
| Crash Reporting | Sentry (`@sentry/react`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                         |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                           |
| Experiments     | `useExperiment('exp_id')` — see [AB_TESTING.md](../AB_TESTING.md)                                                  |
| i18n            | `src/i18n/{locale}.json` — 4 locales (en, hi, bn, ta)                                                              |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                       |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@tanstack/react-table`, `recharts`, `react-hook-form`, `@sentry/react` |

---

## Performance Budgets

| Metric                                 | Target (p95) | Measurement             |
| -------------------------------------- | ------------ | ----------------------- |
| Cold start                             | < 2.5s       | Lighthouse CI           |
| Multi-store dashboard load (10 stores) | < 1.5s       | TanStack Query timing   |
| Financial report query (30 days)       | < 2.0s       | Analytics Service query |
| Staff roster load (50 staff)           | < 1.0s       | TanStack Query timing   |
| Inventory overview load                | < 1.5s       | Inventory Service query |
| JS bundle size                         | < 12MB       | Vite bundle analyzer    |

### Image Loading Strategy

- Standard HTML `<img>` with `loading="lazy"` for below-fold images
- `loading="eager"` for hero/avatar images (above fold)
- Responsive images via `srcSet` + `sizes` for product/catalog images
- CDN image transforms (width, quality, format=webp) for user-uploaded content

---

## Key Screens

| Screen               | Route        | LEE States                                                                              | Analytics                                                   |
| -------------------- | ------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Store Dashboard      | `Dashboard`  | `WSkeleton` for KPI cards + chart, `WErrorState` on load failure                        | `manager:dashboard_viewed`                                  |
| Multi-Store Overview | `MultiStore` | `WSkeleton` for store cards, `WErrorState` on rollup failure                            | `manager:multi_store_viewed`                                |
| Team View            | `Team`       | `WSkeleton` for staff list, `WErrorState` on roster failure, `WEmptyState` "No staff"   | `manager:team_viewed`                                       |
| Staff Schedule       | `Schedule`   | `WSkeleton` for schedule grid, `WErrorState` on save failure                            | `manager:schedule_viewed`, `manager:shift_published`        |
| Inventory Oversight  | `Inventory`  | `WSkeleton` for stock rows, `WErrorState` on fetch failure, `WEmptyState` "All stocked" | `manager:inventory_viewed`, `manager:cycle_count_triggered` |
| Financial Reports    | `Finance`    | `WSkeleton` for P&L table, `WErrorState` on report failure                              | `manager:finance_viewed`                                    |
| Ticket Queue         | `Tickets`    | `WSkeleton` for escalated tickets, `WEmptyState` "No escalations"                       | `manager:tickets_viewed`                                    |
| Incidents            | `Incidents`  | `WSkeleton` for incident list, `WEmptyState` "No incidents"                             | `manager:incidents_viewed`                                  |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for manager-app LEE matrix.

### Critical LEE Rules

1. **Dashboard is mission-critical** -- managers check it constantly. `WSkeleton` immediately on navigation.
2. **Financial data must be accurate** -- never show stale cached data without "Last synced X min ago" indicator.
3. **Incident alerts are time-sensitive** -- full-screen modal for P0 incidents. Cannot be dismissed without
   acknowledgment.
4. **Staff schedule conflicts** -- inline `WErrorState` when conflict detected. Never let publish proceed with
   conflicts.
5. **Export to CSV must work offline** -- generated from last cached data, queued on reconnect.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VITE_APP_ENV,
  release: process.env.VITE_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedManagerId });
```

### Manual Captures

| Scenario                             | Capture Point                 | Severity |
| ------------------------------------ | ----------------------------- | -------- |
| Multi-store rollup query fails       | Analytics Service query catch | error    |
| Shift schedule publish fails         | Schedule Service error        | error    |
| AI co-pilot query returns error      | Gemini API catch              | warning  |
| Inventory accuracy score query fails | Inventory Service catch       | error    |
| Financial report generation fails    | Report generator catch        | error    |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function useManagerAnalytics() {
  return {
    trackDashboardAction: (action: string) => analytics.track(`manager:dashboard_${action}`),
    trackTeamAction: (action: string) => analytics.track(`manager:team_${action}`),
    trackFinanceAction: (action: string) => analytics.track(`manager:finance_${action}`),
    trackInventoryAction: (action: string, storeId: string) =>
      analytics.track(`manager:inventory_${action}`, { store_id: storeId }),
  };
}
```

### Events

| Event                             | Properties                                | Purpose                |
| --------------------------------- | ----------------------------------------- | ---------------------- |
| `manager:dashboard_viewed`        | `store_count`, `period`                   | Dashboard engagement   |
| `manager:multi_store_viewed`      | `store_count`, `total_revenue`            | Multi-store engagement |
| `manager:team_viewed`             | `active_staff`, `absent_staff`            | Team oversight         |
| `manager:schedule_viewed`         | `week`, `staff_count`                     | Schedule engagement    |
| `manager:shift_published`         | `shift_count`, `conflicts_resolved`       | Shift publishing       |
| `manager:inventory_viewed`        | `low_stock_count`, `expiring_count`       | Inventory check        |
| `manager:cycle_count_triggered`   | `store_id`, `zone`                        | Cycle count tracking   |
| `manager:finance_viewed`          | `period`, `revenue`, `net_contribution`   | Finance engagement     |
| `manager:tickets_viewed`          | `escalated_count`, `p0_count`             | Escalation tracking    |
| `manager:incidents_viewed`        | `open_count`, `resolved_count`            | Incident tracking      |
| `manager:ai_copilot_query`        | `query`, `result_count`                   | AI co-pilot usage      |
| `manager:store_health_drop_noted` | `store_id`, `score_before`, `score_after` | Health monitoring      |
| `manager:transfer_initiated`      | `from_store`, `to_store`, `sku_count`     | Cross-store transfer   |
| `manager:report_exported`         | `type` (csv/pdf), `period`                | Report usage           |

---

## Multi-Store Dashboard

Managers overseeing multiple stores see a rollup view:

```
+------------------------------------------------------------------+
|  All Stores: 842 orders     Avg SLA: 93%     Rev: Rs 2.4L        |
+------------------------------------------------------------------+
|  +-------------+  +-------------+  +-----------+                    |
|  | Store A     |  | Store B     |  | Store C   |                    |
|  | 312 ord 94% |  | 280 ord 91% |  | 250 ord 89%|                   |
|  | Up 8% WoW  |  | Down 2% WoW |  | Up 12% WoW|                   |
|  +-------------+  +-------------+  +-----------+                    |
|                                                                     |
|  Store A has 4 SLA breaches > 30 min -- Review                     |
+------------------------------------------------------------------+
```

- Store cards show: order volume, SLA %, WoW change
- Tapping a store drills into its single-store dashboard
- SLA breach hotspots highlighted with warning colour

---

## Team Management

### Staff View

- Real-time roster: who's on shift, on break, or absent
- Role badges: `PICKER`, `PACKER`, `KITCHEN`, `RIDER`
- Check-in/out timestamps with late-show flags
- Quick actions: approve break, assign overtime, send broadcast

### Shift Planning

- Weekly schedule grid with drag-to-assign shifts
- Role-based slot allocation (minimum 2 pickers per shift per store)
- Conflict detection: same person assigned to two stores simultaneously
- Publish schedule -> push notification to affected staff

---

## Inventory Oversight

### Stock Monitoring

| Metric           | Display                        | Alert Threshold |
| ---------------- | ------------------------------ | --------------- |
| Stock level      | Units per SKU                  | < 10 units      |
| Expiry tracking  | Items expiring within 7 days   | 3-day warning   |
| Reorder status   | Pending -> Ordered -> Received | Stale > 48h     |
| Discrepancy rate | % of audits with mismatch      | > 5%            |

### Cycle Counts

- Manager triggers cycle count for a zone or category
- Assigns to specific picker via picker-packer app notification
- Count result compared to system inventory
- Discrepancy > 2% flagged for investigation

---

## Financial Reports

### Dark Store Profitability Per Unit

Track profitability at the individual dark store level (industry viability threshold: 400-600 orders/day):

```
+----------------------------------------------------------+
|  Store A -- Today    Viability: 92%                       |
+----------------------------------------------------------+
|  Orders: 312        AOV: Rs 168                           |
|  Revenue:  Rs 52,340  vs  Rs 48,000 target                |
|  Delivery Cost: Rs (8,900)  Rs 28.5/order                 |
|  Picker Cost:   Rs (6,240)  Rs 20/order                   |
|  Waste:        Rs (1,200)  2.3% of revenue                |
|  Net Contr.:   Rs 36,000   Rs 115/order                   |
+----------------------------------------------------------+
|  Health Score: 87/100  Up 3 pts WoW                       |
+----------------------------------------------------------+
```

- Per-store P&L with contribution margin (CM1, CM2)
- Daily, weekly, monthly views
- Export to CSV
- Compare vs previous period (WoW/MoM change indicators)
- Viability score: green (> 90%), yellow (70-90%), red (< 70%)

### Regulatory Compliance Dashboard

- FSSAI notice tracker: open, resolved, pending per store
- Expiry audit results: % of SKUs with valid dates
- Weight accuracy score: % of variable-weight items within tolerance
- Automated compliance reporting to regulators

### Real-Time Inventory Accuracy Score

- % of SKUs where physical stock matches system stock per store
- Flag stores below 95% threshold
- Shelf-level tracking integration (smart shelves / weight sensors)
- Historical trend: "Store A accuracy improved from 88% to 96% this month"

---

## App-Specific Patterns

### Analytics Infrastructure (ScyllaDB / StarRocks BI)

Real-time analytics layer powering all manager dashboards:

- Sub-second query on 100M+ order rows via ScyllaDB aggregation tables
- Pre-aggregated rollups: per-store, per-hour, per-SKU
- Custom metric builder: drag-drop dimensions to create new KPIs
- Scheduled anomaly detection: "Store A orders dropped 40% WoW -- investigate"
- Export any view to CSV/PDF with one tap

### Unit Economics Benchmarking

Per-store and network-wide unit economics visibility:

| Metric                  | Per-Store | Network Avg | Best in Class |
| ----------------------- | --------- | ----------- | ------------- |
| Order fulfilment cost   | Rs 28.5   | Rs 31.2     | Rs 22.0       |
| Cost per pick           | Rs 8.2    | Rs 9.1      | Rs 6.5        |
| Cost per delivery km    | Rs 6.1    | Rs 6.8      | Rs 4.9        |
| Rent-to-revenue ratio   | 4.8%      | 5.2%        | 3.5%          |
| Waste as % of GMV       | 2.3%      | 2.8%        | 1.8%          |
| Employee cost per order | Rs 20.0   | Rs 22.5     | Rs 16.0       |

- Color-coded: green (top quartile), yellow (middle 50%), red (bottom quartile)
- One-tap action: "Store C has 5.2% rent-to-revenue -- renegotiate lease or relocate"
- Industry benchmarks from Round 5 research: viability requires 400+ orders/day at Rs 168 AOV

### Expansion Planning Console

Data-driven store expansion tools:

- Heatmap overlay: demand density, competitor locations, demographic clusters
- "Recommended zone" cards: "Sector 45 -- 2,800 potential customers, 0 competitors within 1km"
- Rent-to-revenue projection: "Est. rent Rs 80K/month @ 450 orders/day = 4.2% ratio (viable)"
- Phased rollout planner: "Phase 1: 3 stores in Gurgaon, Phase 2: 5 stores in Noida"
- Site selection algorithm outputs: Huff's Gravity Model + DBSCAN clustering
- Investment memo generator: auto-create location pitch for investor/board approval

### AI Operations Co-Pilot

Natural language query interface for operations data:

- "Which stores had the most SLA breaches this week?" -> instant chart
- "What's the most common reason for SLA breaches today?" -> "Pick time in Store B (avg 6.2 min vs 4 min target)"
- "Show me top 10 SKUs by waste this month" -> ranked list
- Integration with Analytics Service + Gemini

### Predictive Store Placement

Data-driven new store location recommendations:

- Darkstori Huff's Gravity Model + DBSCAN clustering for optimal placement
- Fulfilment gap analysis: underserved neighbourhoods with high demand density
- Competitive landscape: existing Blinkit/Zepto/Instamart coverage
- Demographics: population, income, order history per pincode
- Output: ranked list of recommended new store locations with expected ROI

### AI Demand Forecasting (Per SKU / Per Store)

- Predict tomorrow's demand with 90% accuracy (industry benchmark)
- Auto-adjust safety stock and reorder points per SKU per store
- Weather, events, holiday calendar as input signals

### Automated Inter-Store Transfer

- Surplus detected at Store A, deficit at Store B
- System auto-generates transfer picklist (no manual initiation)
- Inventory adjusted on both sides atomically
- Transfer recorded in audit log with timestamp and reason
- Manager notified: "Auto-transfer: 50 units Milk from Store A -> Store B completed"

### Store Health Score

Composite metric per store:

- SLA compliance: 40%
- Inventory accuracy: 20%
- Waste %: 15%
- Profitability vs target: 15%
- Staff utilisation: 10%
- Single score (0-100) with green/yellow/red status

### Automated Daily Briefing

Gemini-generated daily briefing in manager's local language:

- "Store A: 312 orders, 94% SLA, 4 breaches >30 min, inventory accuracy 96%. Staff: 2 absent, 1 late."
- "Recommendation: Review picker schedule in Store B -- pick time is 50% above target."
- "Store C waste increased to 4.5% -- check produce storage temperature."

### Incident Response

Managers handle P0/P1 incidents escalated from support-agent-app or auto-detected:

- Incident list: type, severity, affected store, duration
- One-tap SLA breach drill-down per store
- Broadcast message to all staff in affected store
- Resolution log: what happened, root cause, action taken
- Link to [RUNBOOK.md](../RUNBOOK.md) for runbook access

### Cross-Store Transfer

When Store A is out of stock and Store B has surplus:

1. Manager initiates transfer from Store B -> Store A
2. Picklist generated for Store B (items to transfer out)
3. Inventory adjusted on both sides atomically
4. Transfer recorded in audit log

### Performance Insights

- Per-store: picker avg pick time, packer throughput, kitchen prep time
- Per-staff: accuracy rate, SLA compliance, orders fulfilled per hour
- Leaderboard: top performers across all managed stores
- Export: staff performance report (CSV)

### Multi-Store Performance (Phase 2)
- Unified dashboard for 10-200+ dark stores: order velocity, picker productivity, fill rate, waste % per store
- Per-store P&L: revenue - COGS - delivery cost - platform fee - labour = contribution margin
- Heatmap view: colour-coded store cards (green=healthy, yellow=warning, red=critical) based on composite health score
- Peer benchmarking: each store ranked against network on pick time, fill rate, customer rating
- Drill-down: click store card → full dashboard with hourly trends, staff on shift, inventory alerts

### Fill Rate & Inventory Health (Phase 1)
- Fill rate as #1 KPI: % of ordered items successfully picked and packed. Target >95%.
- Low-stock alerts: SKUs below min threshold highlighted with expected time-to-stockout
- Stock ageing report: slow-moving SKUs by pincode with days-since-last-ordered and recommended markdown
- Replenishment coordination: auto-generated PO from min-max thresholds, approved/rejected by manager
- Motherhub-to-dark-store flow: inbound delivery tracking, expected arrival ETA, receiving QC completion rate

### Team Management (Phase 2)
- Shift builder: drag-and-drop schedule with attendance tracking, overtime cost projection
- Real-time fill-rate visibility: scheduled vs actual staff per store per hour — gap highlighted
- Picker performance scorecard: orders/picker/hour, pick accuracy %, QC pass rate, break compliance
- Certification tracker: which staff are trained on which stations (picker, packer, QC) — cross-training gaps highlighted
- Labour cost per order trend: daily/weekly/monthly with overtime cost breakdown

### Premium / Gourmet Store Management (Phase 3)
- Separate management view for gourmet dark stores: higher AOV tracking, temperature zone monitoring
- Curated catalog oversight: approval workflow for premium SKU onboarding, quality certification tracking
- Blinkit Gourmet pattern: 20-30% price premium, 5 dedicated dark stores, separate P&L

### Regulatory Compliance (Phase 1)
- FSSAI shelf-life compliance: batch-level expiry tracking, auto-flag items below 30% rule, quarterly FoSCoS export
- Weight verification dashboard: % of orders with weight mismatch, packer-level accuracy tracking
- EV fleet readiness: % of deliveries by EV, charging station status, transition timeline per state mandate
- Gig worker compliance: welfare fee accrual per delivery, shift hour limits enforcement

---

## Security

| Layer               | Implementation                                         | Reference                                               |
| ------------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| Auth                | BFF session cookie (API Gateway terminates OAuth)      | [SECURITY.md](../SECURITY.md#authentication)            |
| RBAC                | `manager` role -- scoped to assigned stores            | [SECURITY.md](../SECURITY.md#authorization)             |
| Data isolation      | All queries scoped to managed stores                   | [SECURITY.md](../SECURITY.md#hyperlocal-data-isolation) |
| Input validation    | Zod schemas on all config/schedule/transfer endpoints  | [SECURITY.md](../SECURITY.md#api-security)              |
| Rate limiting       | 30 req/s per manager                                   | [SECURITY.md](../SECURITY.md#rate-limiting)             |
| Audit log           | All config changes, transfers, incident actions logged | [SECURITY.md](../SECURITY.md#audit-logging)             |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 for all dashboard data
- Touch targets 44x44px minimum
- Screen reader: `accessibilityLabel` on all data points, trend arrows, action buttons
- Colour-coded KPIs supplemented with text labels (green = "Above target", red = "Below target")
- Schedule grid: pinch-to-zoom for accessibility

### Keyboard Navigation

- All interactive elements must be reachable via Tab
- Modals trap focus while open; Tab/Shift+Tab cycles within the modal
- Esc closes overlays, dialogs, and side panels
- Arrow keys navigate table rows and data grid cells
- Custom shortcuts documented per-screen (e.g. `D` for Dashboard, `T` for Team)
- WCAG 2.1 AA requirement — full keyboard operability without mouse

---

## Notifications

| Trigger                        | Channel            | Display                                              | Analytics                         |
| ------------------------------ | ------------------ | ---------------------------------------------------- | --------------------------------- |
| SLA breach spike (store-level) | FCM + in-app       | "Store A -- 12 orders breached"                      | `manager:dashboard_viewed`        |
| P0 incident                    | FCM + in-app alarm | Full-screen alert with runbook link                  | `manager:incidents_viewed`        |
| Ticket escalated               | FCM + in-app       | "Support ticket #456 escalated"                      | `manager:tickets_viewed`          |
| Inventory low (critical)       | FCM                | "SKU-789 is out of stock"                            | `manager:inventory_viewed`        |
| Transfer request               | In-app             | "Store B has surplus -- approve transfer?"           | `manager:transfer_initiated`      |
| Staff absent (no-show)         | FCM                | "Picker X not checked in"                            | `manager:team_viewed`             |
| Daily summary                  | FCM (scheduled)    | End-of-day KPI digest (Gemini-generated)             | --                                |
| Auto-transfer complete         | In-app             | "50 units Milk transferred Store A -> B"             | `manager:transfer_initiated`      |
| Health score drop              | FCM + in-app       | "Store C health score dropped to 72 (was 88)"        | `manager:store_health_drop_noted` |
| Demand forecast alert          | FCM                | "Tomorrow forecast: 450 orders -- staff accordingly" | --                                |
| Regulatory notice              | FCM                | "FSSAI notice received -- action required"           | --                                |
| Compliance breach              | FCM + in-app alarm | "Store A weight accuracy below 90% threshold"        | --                                |

### Permission Flow

1. First login: request notification + sound permissions
2. P0 incident alerts require full notification access
3. Sound configurable in settings, visual alerts always on

---

## Testing

### Unit Tests

| Target                                     | Coverage | Tool |
| ------------------------------------------ | -------- | ---- |
| Multi-store rollup calculation accuracy    | > 90%    | Jest |
| Shift planning conflict detection          | 100%     | Jest |
| Store health score composite calculation   | > 90%    | Jest |
| Cross-store transfer inventory consistency | > 90%    | Jest |
| Financial report line item calculations    | > 90%    | Jest |
| AI demand forecast vs actual accuracy      | > 85%    | Jest |

### Integration Tests

| Scenario                                            | Infrastructure         | Tool |
| --------------------------------------------------- | ---------------------- | ---- |
| Analytics Service query -> Dashboard rendering      | Mock Analytics Service | Jest |
| Schedule publish -> Staff notification push         | Mock FCM               | Jest |
| Cycle count trigger -> Picker assignment            | Mock Picker Service    | Jest |
| Cross-store transfer -> Inventory adjustment        | Mock Inventory Service | Jest |
| Incident creation -> Broadcasting -> Resolution log | WebSocket mock         | Jest |

### PACT Contract Tests

| Provider          | Endpoint                        | Contract                 |
| ----------------- | ------------------------------- | ------------------------ |
| Analytics Service | `GET /v1/analytics/dashboard`   | `manager-analytics.json` |
| Inventory Service | `GET /v1/inventory/stores/{id}` | `manager-inventory.json` |
| Schedule Service  | `POST /v1/schedule/publish`     | `manager-schedule.json`  |
| Finance Service   | `GET /v1/finance/report`        | `manager-finance.json`   |

### E2E Journeys

| #   | Journey                                                                                        | Tool       |
| --- | ---------------------------------------------------------------------------------------------- | ---------- |
| 1   | Multi-store dashboard loads -> Drill into Store A -> View KPIs                                 | Playwright |
| 2   | Schedule conflict detected -> Resolve -> Publish -> Staff notified                             | Playwright |
| 3   | Cross-store transfer initiated -> Inventory adjusted -> Both stores reflect                    | Playwright |
| 4   | Financial report viewed -> Export CSV -> File downloaded                                       | Playwright |
| 5   | Incident alert received -> Acknowledge -> Broadcast to staff -> Resolve                        | Playwright |
| 6   | Co-pilot query "Show SLA breaches" -> Chart displayed                                          | Playwright |
| 7   | Cycle count triggered -> Picker receives notification -> Count complete -> Discrepancy flagged | Playwright |
| 8   | Store health score drops -> Alert -> Manager reviews -> Action taken                           | Playwright |

---

## Build

```bash
# Development
pnpm eco dev manager

# Type-check
pnpm eco typecheck manager

# Test
pnpm eco test manager

# Production build
pnpm eco build manager

# E2E
pnpm eco e2e --app manager
```

### CI/CD Gates

| Gate               | When                   | Command                      | Blocking       |
| ------------------ | ---------------------- | ---------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test manager`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact manager` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app manager` | Yes            |
| Bundle size        | Every release          | Vite bundle analyzer         | Warning > 12MB |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_DEMO_MANAGER_ID` for dev mode.
