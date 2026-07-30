# Kitchen App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/kitchen-web`; Expo shell in `apps/kitchen-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Web (React) — KDS runs on fixed/mounted tablets in the kitchen. Web PWA eliminates app store friction,
auto-updates without review, and works on any screen size.

Dedicated Kitchen Display System (KDS) app for restaurant and cloud kitchen chefs and staff -- split from the
partner-app (which remains store-owner facing). Displays incoming orders organised by station, tracks prep
timers, and enables one-tap readiness marking across multiple aggregator channels.

**Build phases:** Phase 2 (Foundation) — core KDS with order display, prep timers, readiness marking. Phase 4 adds
multi-aggregator queue consolidation, station routing, course firing. Phase 5 adds performance analytics (ticket time
per station, per item).

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

---

## Architecture

| Aspect          | Choice                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Package         | `apps/kitchen-app`                                                                                         |
| Platform        | Web (React) — PWA for tablet install                                                                       |
| Framework       | React (Vite + React Router)                                                                                |
| Navigation      | React Router (layout routes + outlet per station tab)                                                      |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                             |
| Real-time       | Native WebSocket (browser API) for incoming order stream                                                   |
| Auth            | BFF session cookie — API Gateway terminates OAuth, role: `kitchen`                                         |
| Crash Reporting | Sentry (`@sentry/react`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                 |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                   |
| i18n            | `src/i18n/{locale}.json` — 4 locales (en, hi, bn, ta)                                                      |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                               |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@tanstack/react-table`, `react-beautiful-dnd`, `@sentry/react` |

---

## Performance Budgets

| Metric                          | Target (p95)   | Measurement             |
| ------------------------------- | -------------- | ----------------------- |
| Cold start (cache)              | < 1.5s         | Vite profiler           |
| Unified queue load (50 orders)  | < 500ms        | React DevTools          |
| Station tab switch              | < 100ms        | React DevTools          |
| Order card mark ready           | < 200ms        | TanStack Query timing   |
| Aggregator webhook push latency | < 1.0s         | Webhook callback timing |
| JS bundle size                  | < 500KB (gzip) | Vite bundle analyzer    |

### Image Loading Strategy

- Standard HTML `<img>` with `loading="lazy"` for below-fold images
- `loading="eager"` for hero/avatar images (above fold)
- Responsive images via `srcSet` + `sizes` for product/catalog images
- CDN image transforms (width, quality, format=webp) for user-uploaded content

---

## Key Screens

| Screen         | Route                 | LEE States                                                                            | Analytics                                      |
| -------------- | --------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Unified Queue  | `Queue`               | `WSkeleton` for order feed, `WErrorState` on fetch failure, `WEmptyState` "No orders" | `kitchen:queue_viewed`, `kitchen:order_opened` |
| Station View   | `Station/{stationId}` | `WSkeleton` for station order cards, `WErrorState` on station load failure            | `kitchen:station_viewed`                       |
| Order Detail   | `Order/{orderId}`     | `WSkeleton` for line items, `WErrorState` on order fetch failure                      | `kitchen:order_detail_viewed`                  |
| Item Prep      | `Prep/{itemId}`       | `WSkeleton` for prep guide, `WErrorState` on prep guide failure                       | `kitchen:prep_guide_viewed`                    |
| Brand Tagging  | `BrandTagging`        | `WSkeleton` for brand list, `WErrorState` on save failure                             | `kitchen:brand_assigned`                       |
| Status / Break | `Status`              | `WSkeleton` for shift summary                                                         | `kitchen:shift_started`, `kitchen:shift_ended` |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for kitchen-app LEE matrix.

### Critical LEE Rules

1. **Queue is the primary screen** -- orders stream in via WebSocket. Show `WSkeleton` immediately. Never blank.
2. **Prep timer must be visible and accurate** -- colour-coded countdown on every order card. Yellow at < 60s, red at
   breach.
3. **Mark ready must work offline** -- queued locally if connectivity lost, webhook retried on reconnect.
4. **Allergen flags must be acknowledged** -- cannot mark item ready without tap-to-acknowledge. Inline error if
   skipped.
5. **Aggregator webhook failure** -- show `WErrorState` banner on order card. Retry button visible.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VITE_APP_ENV,
  release: process.env.VITE_APP_VERSION,
  tracesSampleRate: 0.2,
});

Sentry.setUser({ id: pseudonymizedKitchenId, stationId: currentStation });
```

### Manual Captures

| Scenario                                 | Capture Point            | Severity |
| ---------------------------------------- | ------------------------ | -------- |
| WebSocket disconnects                    | WebSocket error handler  | error    |
| Aggregator webhook fails after 3 retries | Webhook callback         | error    |
| Prep timer drift > 5s                    | Timer sync check         | warning  |
| Station routing mismatch                 | Order assignment error   | error    |
| Voice command fails to parse             | Speech recognition error | warning  |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function useKitchenAnalytics() {
  return {
    trackQueueAction: (action: string) => analytics.track(`kitchen:queue_${action}`),
    trackStationAction: (stationId: string, action: string) =>
      analytics.track(`kitchen:station_${action}`, { station_id: stationId }),
    trackOrderAction: (orderId: string, action: string) =>
      analytics.track(`kitchen:order_${action}`, { order_id: orderId }),
    trackPrepComplete: (itemId: string, durationSeconds: number) =>
      analytics.track('kitchen:prep_completed', { item_id: itemId, duration_seconds: durationSeconds }),
  };
}
```

### Events

| Event                                       | Properties                                     | Purpose          |
| ------------------------------------------- | ---------------------------------------------- | ---------------- |
| `kitchen:queue_viewed`                      | `order_count`, `channel_filter`                | Queue engagement |
| `kitchen:station_viewed`                    | `station_id`, `order_count`                    | Station workload |
| `kitchen:order_opened`                      | `order_id`, `item_count`                       | Order review     |
| `kitchen:prep_completed`                    | `item_id`, `duration_seconds`, `station_id`    | Prep speed       |
| `kitchen:mark_ready`                        | `order_id`, `station_id`, `remaining_stations` | Readiness        |
| `kitchen:brand_assigned`                    | `order_id`, `brand_id`                         | Multi-brand      |
| `kitchen:special_instructions_acknowledged` | `order_id`, `instruction_count`                | Compliance       |
| `kitchen:allergen_flags_acknowledged`       | `order_id`, `flag_count`                       | Compliance       |
| `kitchen:aggregator_webhook_success`        | `order_id`, `channel`                          | Integration      |
| `kitchen:aggregator_webhook_failed`         | `order_id`, `channel`, `retry_count`           | Integration      |
| `kitchen:voice_command_issued`              | `command`, `success`                           | Voice adoption   |
| `kitchen:voice_command_failed`              | `command`, `error_code`                         | Voice failures   |
| `kitchen:tts_readback`                      | `order_count`, `duration_seconds`               | TTS readback     |
| `kitchen:shift_started`                     | `station_id`, `store_id`                       | Shift tracking   |
| `kitchen:shift_ended`                       | `duration_seconds`, `orders_completed`         | Productivity     |

---

## Station Routing

Orders are routed to stations based on item categories. Each station sees only its assigned items:

```
Incoming Order: Butter Chicken + Naan + Gulab Jamun
                              |
          --------------------+-------------------
          V                   V                   V
     Tandoor Station     Curry Station      Dessert Station
     (Naan)              (Butter Chicken)   (Gulab Jamun)
```

- Station assignment based on `item.category` -> `stationRoute` mapping in partner config
- Item appears on station screen with order number, time received, and SLA countdown
- Whole order is marked `READY_FOR_PICKUP` only when ALL stations complete

---

## Multi-Aggregator Queue

The Unified Queue aggregates orders from all channels into a single chronological feed:

| Channel          | Source                 | Label Colour |
| ---------------- | ---------------------- | ------------ |
| WerOne           | Own platform           | Blue         |
| Swiggy           | Aggregator integration | Orange       |
| Zomato           | Aggregator integration | Red          |
| Direct (Dine-in) | POS integration        | Green        |

- Each order card shows channel badge, item count, SLA timer
- Filter toggle: "All", "WerOne", "Swiggy", "Zomato"
- Sort: oldest first (FIFO by default)

---

## App-Specific Patterns

### Prep Timer

- Target prep time configured per item (e.g., Naan: 3 min, Butter Chicken: 8 min)
- Countdown displayed on each order card
- Colour-coded: green (on track), yellow (< 60s), red (breached)
- Late-order alert if item exceeds 2x target prep time

### One-Tap Ready

- Each station item gets a large `MARK AS READY` button
- Tap marks item complete -> station-level progress bar updates
- Last station to complete marks whole order `READY_FOR_PICKUP`
- Haptic confirmation on completion

### Brand Tagging (Multi-Brand Kitchens)

Cloud kitchens running multiple brands need to scope orders:

- Each brand has distinct packaging, recipe, and plating rules
- Item screen shows brand badge (e.g., "Brand A", "Brand B")
- Packaging selector per brand (e.g., Brand A uses black boxes, Brand B uses white)
- Exhaust hood / fryer time-slot sharing when brands overlap

### Micro-Kitchen / Cloud Kitchen Models

Zepto Cafe / Blinkit Bistro / Swiggy Food micro-kitchen pattern -- food preparation within dark stores:

**In-Store Food Prep**:

- Dedicated food prep zone within dark store (50-100 sq ft with exhaust, sink, refrigeration)
- Limited menu: 15-20 high-margin, fast-prep items (sandwiches, salads, beverages, instant noodles)
- Prep time target: < 3 min (vs 8-15 min for full restaurant kitchens)
- Separate SLA: 5 min from order to handoff (vs 10 min for grocery)

**Food-Specific Workflow**:

- Food orders tagged `FOOD_ORDER` -> routed to prep zone station tab
- Ingredient inventory managed separately from grocery stock
- Perishable tracking: prepped ingredients have 4h shelf life -> auto-discard after
- Temperature logging: fridge temp logged every 15 min to cloud (FSSAI req.)
- Revenue model: 40-50% margin on food vs 15-20% on grocery

**Multi-Concept Micro-Kitchen**:

- Single Cloud Kitchen running 3-4 virtual brands (e.g., "Pizza Club", "Wok Express", "Dessert Bar")
- Shared fryer/oven time-slot scheduler: avoid parallel use of same equipment
- Brand-specific packaging stored in colour-coded bins at each station
- Delivery routed from same dark store fleet -- no extra dispatch cost

### Expiry Date & Batch Tracking

- Scan ingredient batch/lot on receipt before storage
- Alert kitchen staff members when ingredient is within 24h of expiry
- FSSAI traceability: every prepared item can be traced to ingredient batch/lot
- Automated hold: if ingredient is past expiry, station cannot use it -- order must be declined

### Allergen & Dietary Flags

- Gluten-free, vegan, nut-free, dairy-free flags displayed prominently on each item card
- Cross-contamination risk noted per station
- Cannot mark item ready without acknowledging allergen flags (tap-to-acknowledge)

### Predictive Prep

- AI predicts order volume for next hour based on: time of day, weather, local events, historical patterns
- Pre-position ingredients at stations before demand spike
- Staff scheduling suggestion: "Forecast: 45 orders next hour -- recommend 2 cooks on Curry station"

### Voice Acknowledgment

- Hands-free "Mark ready" via voice command -- staff wearing gloves don't touch screens
- "Mark all station items ready" -- bulk voice command
- Wake-word: "WerOne" + command

### Special Instructions

- Modifiers and special instructions displayed prominently per item
- "No onion", "Extra spicy" etc. shown in red alert banner above item
- Cannot mark item ready without acknowledging special instructions (tap-to-acknowledge)

### Aggregator Acknowledgement

- For Swiggy/Zomato orders, readiness event is pushed to aggregator webhook
- Webhook failure -> fallback to manual SMS/notification to partner
- Webhook retry: 3 attempts with exponential backoff

---

## Security

| Layer               | Implementation                                     | Reference                                               |
| ------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| Auth                | BFF session cookie (API Gateway terminates OAuth)  | [SECURITY.md](../SECURITY.md#authentication)            |
| RBAC                | `kitchen` role -- scoped to station/store          | [SECURITY.md](../SECURITY.md#authorization)             |
| Data isolation      | All queries scoped to `storeId` + `stationId`      | [SECURITY.md](../SECURITY.md#hyperlocal-data-isolation) |
| Input validation    | Zod schemas on status PATCH endpoints              | [SECURITY.md](../SECURITY.md#api-security)              |
| Rate limiting       | 20 req/s per station                               | [SECURITY.md](../SECURITY.md#rate-limiting)             |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 -- hot kitchen lighting conditions
- Touch targets 48x48px minimum -- greasy/wet fingers
- Order cards use large font sizes for readability at distance
- Colour-coded SLA timers supplemented with text labels (not colour-only)
- Voice acknowledgment for hands-free operation
- Haptic confirmation on all prep-complete actions

### Keyboard Navigation

- All interactive elements must be reachable via Tab
- Modals trap focus while open; Tab/Shift+Tab cycles within the modal
- Esc closes overlays and dialogs
- Arrow keys navigate order queue items and station tabs
- Custom shortcuts documented per-screen (e.g. `S` for Stations, `Q` for Queue)
- WCAG 2.1 AA requirement — full keyboard operability without mouse

---

## Notifications

| Trigger                    | Channel               | Display                                    | Analytics                           |
| -------------------------- | --------------------- | ------------------------------------------ | ----------------------------------- |
| New order (any channel)    | In-app + sound        | Order card with channel badge + item count | `kitchen:order_opened`              |
| SLA breach warning         | In-app                | "Late: Item X" red banner                  | --                                  |
| Station handoff complete   | In-app                | "Tandoor done -> waiting for Curry"        | `kitchen:mark_ready`                |
| All stations complete      | In-app + optional FCM | "Order #123 -- READY FOR PICKUP"           | --                                  |
| Aggregator webhook failure | In-app                | "Swiggy sync failed -- retrying"           | `kitchen:aggregator_webhook_failed` |
| Ingredient expiry warning  | In-app                | "Butter expires in 6h"                     | --                                  |
| Predictive prep alert      | In-app                | "45 orders forecast next hour"             | --                                  |
| Break reminder             | In-app                | After 4h of continuous work                | --                                  |

### Permission Flow

1. First login: request notification permission ("Get order alerts")
2. Break reminders require notification access
3. Sound configurable per station in settings

---

## Testing

### Unit Tests

| Target                                            | Coverage | Tool |
| ------------------------------------------------- | -------- | ---- |
| Station routing logic (multi-item, multi-station) | > 90%    | Jest |
| Prep timer accuracy and SLA breach detection      | 100%     | Jest |
| Aggregator webhook retry with exponential backoff | > 90%    | Jest |
| Allergen flag acknowledgment state machine        | 100%     | Jest |
| Voice command parsing (noise tolerance)           | > 85%    | Jest |
| Ingredient batch/lot traceability                 | > 90%    | Jest |

### Integration Tests

| Scenario                                  | Infrastructure        | Tool |
| ----------------------------------------- | --------------------- | ---- |
| WebSocket order stream -> Station routing | Mock WebSocket server | Jest |
| Multi-aggregator queue sort/filter        | Mock order data       | Jest |
| Webhook push -> Retry -> Fallback SMS     | Mock HTTP             | Jest |
| Voice command -> Station mark ready       | Mock voice SDK        | Jest |

### PACT Contract Tests

| Provider           | Endpoint                       | Contract                  |
| ------------------ | ------------------------------ | ------------------------- |
| Order Service      | `PATCH /v1/orders/{id}/status` | `kitchen-order.json`      |
| Aggregator Service | `POST /v1/aggregator/status`   | `kitchen-aggregator.json` |

### E2E Journeys

| #   | Journey                                                                                                | Tool               |
| --- | ------------------------------------------------------------------------------------------------------ | ------------------ |
| 1   | New order -> Station route -> Prep -> Mark ready (all stations) -> READY_FOR_PICKUP                    | Playwright         |
| 2   | Multi-aggregator queue -> Filter by Swiggy -> Only Swiggy orders shown                                 | Playwright         |
| 3   | Allergen flag displayed -> Attempt mark ready without acknowledge -> Blocked -> Acknowledge -> Success | Playwright         |
| 4   | Special instruction acknowledged -> Mark ready -> Webhook pushed to aggregator                         | Playwright         |
| 5   | Predictive prep alert -> Staff scheduling suggestion displayed                                         | Playwright         |
| 6   | Voice command "Mark all ready" -> All station items completed                                          | Playwright + mock voice |

---

### A/B Testing

No active experiments in current scope. Experiments may be added post-launch using the [AB_TESTING.md](../AB_TESTING.md) framework (SPRT statistical engine + `useExperiment()` hook).

## Build

```bash
# Development
pnpm eco dev kitchen

# Type-check
pnpm eco typecheck kitchen

# Test
pnpm eco test kitchen

# Production build
pnpm eco build kitchen

# E2E
pnpm eco e2e --app kitchen
```

### CI/CD Gates

| Gate               | When                   | Command                      | Blocking       |
| ------------------ | ---------------------- | ---------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test kitchen`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact kitchen` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app kitchen` | Yes            |
| Bundle size        | Every release          | Vite bundle analyzer         | Warning > 12MB |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_DEMO_KITCHEN_ID` for dev mode.
