# Picker-Packer App

**Last Updated:** 2026-07-25
**Status: Partial** — TS shell + Stage 1 API (`createApp`); Vite UI in `apps/picker-web`; Expo shell in `apps/picker-mobile`.

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — single-task interface for dark-store operations.

Dedicated app for dark-store pickers and packers — split from the merged dark-store surface to give each role an
optimised single-task interface. Picker efficiency is the bottleneck in the 10-minute delivery promise; the packer
workflow is the quality gate before rider handoff.

**Cross-cutting references:** [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[SECURITY.md](../SECURITY.md) · [API_VERSIONING.md](../API_VERSIONING.md) ·
[TESTING_STRATEGY.md](../TESTING_STRATEGY.md)

**Build phase:** Phase 1 (MVP) — core pick/pack workflow, barcode scanning, handoff. Phase 2 adds pick path optimization, QC automation, zone picking. Phase 3 adds substitution handling. Phase 5 adds LLM-enhanced substitution.

---

## Architecture

| Aspect          | Choice                                                                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package         | `apps/picker-packer-app`                                                                                                                                                                  |
| Framework       | Expo / React Native                                                                                                                                                                       |
| Navigation      | Native stack (single-task focused)                                                                                                                                                        |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                                                                                                              |
| Real-time       | Firestore `onSnapshot` for incoming orders                                                                                                                                                |
| Auth            | Firebase Auth (phone OTP) — roles: `picker`, `packer`                                                                                                                                     |
| Crash Reporting | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                                                                         |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                                                                  |
| i18n            | `src/i18n/{locale}.json` — 4 locales (en, hi, bn, ta)                                                                                                                                     |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                                                                                              |
| Key Packages    | `@faltu/ui`, `@faltu/api-client`, `@faltu/types`, `@shopify/flash-list`, `expo-image`, `react-native-reanimated`, `expo-camera` (barcode scanning), `react-native-voice`, `@sentry/react-native` |

---

## Performance Budgets

| Metric                      | Target (p95)     | Measurement                 |
| --------------------------- | ---------------- | --------------------------- |
| Cold start                  | < 2.0s           | Metro profiler              |
| Picklist load (20 items)    | < 800ms          | FlashList mount time        |
| Barcode scan → item confirm | < 500ms          | Camera callback timing      |
| Batch scan allocation       | < 300ms per item | Allocation algorithm timing |
| Packing completion save     | < 500ms          | TanStack Query timing       |
| JS bundle size              | < 10MB           | Metro analyzer              |

---

## Role Switching

A user is assigned either `picker` or `packer` per shift. The app adapts navigation and available actions based on the
role. Cross-role switching requires manager approval.

---

## Key Screens (Picker)

| Screen          | Route                | LEE States                                                                                     | Analytics                                                              |
| --------------- | -------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Incoming Orders | `Incoming`           | `WSkeleton` for order cards, `WErrorState` on fetch failure, `WEmptyState` "No pending orders" | `picker:orders_viewed`, `picker:order_accepted`                        |
| Picklist        | `Picklist/{orderId}` | `WSkeleton` for item list, `WErrorState` on load failure, `WOfflineBanner`                     | `picker:picklist_viewed`, `picker:item_picked`, `picker:item_shortage` |
| Batch View      | `Batch`              | `WSkeleton` for batch summary, `WErrorState` on load failure, `WEmptyState` "No batches"       | `picker:batch_started`, `picker:batch_completed`                       |
| Inventory Check | `Inventory`          | `WSkeleton` for stock rows, `WErrorState` on fetch failure                                     | `picker:inventory_checked`                                             |
| Break / Status  | `Status`             | `WSkeleton` for shift summary                                                                  | `picker:shift_started`, `picker:shift_ended`, `picker:break_started`   |

## Key Screens (Packer)

| Screen         | Route            | LEE States                                                                               | Analytics                                                   |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Packing Queue  | `PackingQueue`   | `WSkeleton` for queue cards, `WErrorState` on fetch failure, `WEmptyState` "Queue empty" | `packer:queue_viewed`, `packer:packing_started`             |
| Pack Station   | `Pack/{orderId}` | `WSkeleton` for verification list, `WErrorState` on save failure, `WOfflineBanner`       | `packer:item_verified`, `packer:packaging_selected`         |
| Quality Check  | `QC/{orderId}`   | `WSkeleton` for QC form, `WErrorState` on weight mismatch                                | `packer:qc_started`, `packer:qc_passed`, `packer:qc_failed` |
| Rider Handoff  | `Handoff`        | `WSkeleton` for handoff details, `WErrorState` on QR scan failure                        | `packer:handoff_completed`                                  |
| Break / Status | `Status`         | `WSkeleton` for shift summary                                                            | `packer:shift_started`, `packer:shift_ended`                |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for the picker-packer LEE matrix.

### Critical LEE Rules

1. **Picklist is the primary workflow** — every second without a picklist is lost productivity. Show `WSkeleton`
   immediately on navigation. Never show blank screen.
2. **Barcode scan feedback must be instant** — haptic + visual confirmation within 300ms. If camera fails, show manual
   SKU entry fallback immediately.
3. **Offline mode is critical for pickers** — cached picklist displayed with `WOfflineBanner`. Scans queued locally,
   flushed on reconnect. Packing blocked offline.
4. **Weight verification failure** — `WErrorState` with re-count prompt. Never auto-advance past failed QC.
5. **Rider handoff QR must work offline** — QR code generated locally, handoff confirmed when connectivity returns.

---

## Crash Reporting

```typescript
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  tracesSampleRate: 0.1,
});

Sentry.setUser({ id: pseudonymizedPickerId, role: currentRole });
```

### Manual Captures

| Scenario                        | Capture Point                          | Severity |
| ------------------------------- | -------------------------------------- | -------- |
| Barcode scan fails consistently | Camera callback error after 3 attempts | warning  |
| Picklist fetch fails            | TanStack Query `onError` catch         | error    |
| Weight verification read fails  | Bluetooth scale disconnect             | warning  |
| Batch pick allocation mismatch  | Allocation algorithm error             | error    |
| QR handoff generation fails     | QR library error                       | warning  |
| Offline queue grows > 200 items | Queue size monitor                     | warning  |

### Release Health Targets

- Crash-free session rate: > 99.0%
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
import { analytics } from '@faltu/analytics';

export function usePickerAnalytics() {
  return {
    trackPickAction: (action: string) => analytics.track(`picker:${action}`),
    trackScanResult: (success: boolean, itemId: string) =>
      analytics.track(success ? 'picker:scan_success' : 'picker:scan_failed', { item_id: itemId }),
    trackInventoryFlag: (skuId: string, discrepancy: number) =>
      analytics.track('picker:inventory_flagged', { sku_id: skuId, discrepancy }),
  };
}

export function usePackerAnalytics() {
  return {
    trackPackAction: (action: string) => analytics.track(`packer:${action}`),
    trackWeightCheck: (expected: number, actual: number, itemId: string) =>
      analytics.track('packer:weight_checked', { expected_weight: expected, actual_weight: actual, item_id: itemId }),
  };
}
```

### Events

| Event                      | Properties                                              | Purpose            |
| -------------------------- | ------------------------------------------------------- | ------------------ |
| `picker:shift_started`     | `store_id`, `zone`                                      | Shift tracking     |
| `picker:shift_ended`       | `duration_minutes`, `items_picked`                      | Productivity       |
| `picker:order_accepted`    | `order_id`, `item_count`                                | Acceptance         |
| `picker:picklist_viewed`   | `item_count`, `batch_size`                              | Engagement         |
| `picker:item_picked`       | `item_id`, `zone`, `time_seconds`                       | Pick speed         |
| `picker:scan_success`      | `item_id`, `barcode`                                    | Scan accuracy      |
| `picker:scan_failed`       | `item_id`, `error_code`                                 | Scan failures      |
| `picker:item_shortage`     | `item_id`, `substitute_accepted`                        | Shortage           |
| `picker:batch_completed`   | `order_count`, `duration_seconds`                       | Batch efficiency   |
| `picker:inventory_flagged` | `sku_id`, `system_qty`, `physical_qty`                  | Inventory drift    |
| `packer:packing_started`   | `order_id`, `item_count`                                | Pack start         |
| `packer:item_verified`     | `item_id`, `match` (true/false)                         | Verification       |
| `packer:weight_checked`    | `expected_weight`, `actual_weight`, `tolerance_percent` | QC accuracy        |
| `packer:qc_passed`         | `order_id`                                              | QC pass rate       |
| `packer:qc_failed`         | `order_id`, `reason`                                    | QC failure cause   |
| `packer:handoff_completed` | `order_id`, `duration_seconds`                          | Handoff efficiency |
| `picker:voice_command_issued` | `command`, `success`                                   | Voice adoption     |
| `picker:voice_command_confirmed` | `item_name`, `quantity`                            | Voice confirm accuracy |

---

## Picker Lifecycle

```
Idle ---> Order assigned (STORE_ACCEPTED)
              |
         Picking (scan items by zone)
              |
         All picked? --NO--> Report shortage / substitute
              |
             YES
              |
         Place in handoff rack ---> PACKING_PENDING
              |
         Back to idle (or next order in batch)
```

## Packer Lifecycle

```
Idle ---> Order placed in handoff rack (PACKING_PENDING)
              |
         Verify each item matches picklist
              |
         Items OK? --NO--> Flag discrepancy -> picker re-pick
              |
             YES
              |
         Select packaging (bag/box, thermal bag)
         Weight verification
         Seal + print label
              |
         SCAN_READY ---> Rider assigned
              |
         Rider arrives -> QR scan handoff
              |
         Back to idle
```

See [ORDER_STATE_MACHINE.md](../ORDER_STATE_MACHINE.md) for the full state graph.

---

## Picklist Generation

Picklists are zone-sorted by store layout to minimise walking distance. The Picklist Service generates optimised
Picklists with temperature-zone awareness:

```
Store Layout:
+----------+----------+----------+
|  Zone A  |  Zone B  |  Zone C  |
| (Produce)| (Dairy)  | (Dry)    |
+----------+----------+----------+
|  Zone D  |  Zone E  |  Zone F  |
|(Beverage)| (Frozen) | (Snacks) |
+----------+----------+----------+

Picklist Output (temperature-routed):
1. Zone E (Frozen) -- Ice Cream, Peas
2. Zone B (Dairy) -- Milk, Yogurt
3. Zone A (Produce) -- Vegetables
4. Zone F (Snacks) -- Chips, Dip
-> Frozen first, then chilled, then ambient -- minimises thermal crossover
```

---

## Batch Picking

When multiple small orders are ready simultaneously, the system groups them into a single pick run:

- Max 3 orders per batch (configurable via `MAX_BATCH_SIZE`)
- Items sorted by zone across all orders in batch
- Scan-item-to-order mapping: each scan records which order the item belongs to
- Visual indicator on item: colour-coded by order within batch

---

## App-Specific Patterns

### Barcode Scanning

- Scan product barcode to verify pick
- Audio feedback: success beep, error buzz
- Visual confirmation: green checkmark overlay on scanned item
- Batch scan mode: scan once, allocate to correct order automatically

### Expiry Date Scan on Pick

- Scanner reads expiry date when picking perishable items
- Items within 24h of expiry flagged for markdown instead of dispatch
- Items past expiry auto-blocked -- cannot be picked
- Batch/lot number recorded per item picked for traceability (FSSAI compliance)
- Expiry data fed back to inventory system for AI markdown pricing

### Voice-Guided Picking

- Hands-free mode via earpiece: "Pick 2x Milk from Zone B, shelf 3"
- Picker confirms verbally: "Got it" -> auto-advances to next item
- Reduces time spent looking at screen vs picking
- Integration with `react-native-voice` for wake-word activation

### Quality Photo Capture

- Picker photos high-value / fresh produce items at pick time
- Photos feed the buyer app's Real Lens feed (timestamped)
- Also serves as accountability evidence if quality dispute arises later

### Waste / Markdown Workflow

- Picker flags ageing produce -> system suggests optimal markdown price (sigmoid decay model)
- Packer applies discount label -> moves item to markdown shelf
- Markdown items shown in a dedicated buyer app section
- Reduces waste while recovering revenue (Darkstori pattern)

### Shortage Handling

When an item is physically out of stock despite system showing inventory:

1. Picker taps "Out of Stock" on item
2. System checks if substitution available
3. If yes: suggest substitute (picker confirms or rejects)
4. If no: mark item as `INSUFFICIENT_STOCK`
5. Order updated to `PARTIAL_STOCK`, Buyer notified
6. Inventory discrepancy logged for investigation

### Real-Time Shelf-Level Inventory

- Smart shelves / weight sensors detect when stock is picked or restocked
- Auto-reconcile physical shelf data with system inventory after each pick run
- Phantom stock detection: if system shows 10 units but shelf sensor shows 0, flag for cycle count
- Target: < 5% discrepancy rate per store (industry benchmark)

### Weight Verification (Packer)

- Pack station scale integrated via Bluetooth (expo-device + serial)
- Expected weight computed from item master data
- Tolerance: +/-5% of expected weight
- Out-of-tolerance triggers re-count alert
- No scale fallback: manual item count confirmation

### Workforce Optimisation & Fatigue Management

Industry research (India QC workforce studies, bogus-attendance detection) shows picker attrition rate at 30-40%
annually. Mitigation strategies:

**Emotional Wage**:

- Recognition streaks: "You've picked 500 orders without a discrepancy -- Gold Badge earned"
- Shift preference bidding: top performers pick their shifts first
- Skill badges: "Frozen Zone Expert", "Batch Pick Pro" -- visible on profile
- Personal stats: pick speed trend, accuracy %, comparison vs store average
- Mentorship: senior pickers mentor new hires (reduces ramp time from 2 weeks to 5 days)

**Fatigue Detection**:

- Pick speed decay: if pick rate drops 30% below personal average for 15 min, suggest break
- Consecutive hours limit: auto-schedule break after 4h continuous picking
- Heat-stress mode: in summer, sensor-based temp monitoring -> shorter shifts
- Smart brake: auto-schedule 10-min break when zone temperature > 35 C

**Training & Gamification**:

- AR/VR headset training for new hires: simulate store layout, practice Picklists
- Pick path competition: daily leaderboard for fastest pick time (accuracy-adjusted)
- Quest system: "Complete 50 picks under 4 min each -> Rs 500 bonus"
- Darkstori pattern: gamified training reduces ramp time from 2 weeks to 3 days

### SmartDS-Inspired Route Improvement

Dark store layout changes don't need construction -- just picklist reordering:

- SmartDS Composable Commerce pattern: rearrange pick sequence based on real-time shelf occupancy (not static zone
  order)
- If Zone A (produce) has 3 pickers already -> re-route picker to start in Zone D (beverages)
- Dynamic Picklist: updated every 30s based on congestion, stock-out locations, picker proximity
- Pick heatmap: track which zones cause the most pick delays -> suggest layout changes

### Slot Contention (Picker)

- Two pickers cannot pick in the same store zone simultaneously
- Redis lock per zone: `slot:lock:{storeId}:{zoneId}`
- Picker sees: "Zone B is occupied -- start with Zone C"
- Lock auto-releases after 5 min (picker inactive timeout)

### SLA Timers

- Order acceptance: 90s (server-side enforcement)
- Picking completion: 4 min target per order
- Packing completion: 90s target per order
- Visual countdown on every active order card
- Neon red (#FF073A) background flash at 30s remaining

### Rider Handoff

- Packer generates QR code on order completion
- Rider scans QR at pickup point
- Handoff recorded with timestamp + GPS location
- Dual-confirmation: rider scans -> packer confirms visual ID

### Pick Path Optimization (Phase 2)

- AI-optimized picklists sorted by store layout velocity zone — fast-movers first, fishbone aisle order
- Zone-based picking: dark store divided into ambient/chilled/frozen zones, each served by dedicated pickers
- Batch/wave picking: multiple orders picked per run using multi-bin cart, consolidated at pack station
- Dynamic picklist reordering: algorithm adjusts pick path based on real-time stockouts and picker position
- SmartDS pattern: 20% route reduction via ML-optimized pick sequences

### Scanning & Verification (Phase 1)

- Barcode scan at every pick → error rate <1% (industry benchmark)
- Weight verification at pack station: digital scale integration confirms item count by weight
- Spoiled/damaged item capture: photo upload triggers auto-replacement in picklist
- FEFO enforcement: picker directed to nearest-expiry batch first (food safety compliance)
- 30% shelf-life rule check: system alerts if picked item has <30% shelf life remaining (FSSAI Nov 2024 mandate)

### Substitution Handling (Phase 3)

- When item OOS: AI suggests top 3 substitutes ranked by cosine similarity (60%) + price proximity (30%) + brand loyalty (10%)
- Picker presents substitution to buyer via notification — buyer 1-tap approve/reject
- If no response in 60s: picker defaults to #1 substitute (partner-configured rule)
- Substitution acceptance rate tracked per SKU/cohort — feeds LLM-enhanced V2 in Phase 5

### Quality Check Automation (Phase 2)

- Camera + weight sensors at pack station verify order accuracy before rider handoff
- Check: correct items, correct quantity, no damage, weight within tolerance
- Failed QC → auto-rejection with reason → picker notified for re-pick
- QC pass rate tracked per picker — feeds performance scorecard
- Rider handoff QR scan: packer scans delivery-app QR → order locked to rider → PICKED_UP

### Regulatory Compliance (Phase 1)

- FSSAI expiry date scan on every packaged item — rejected if below 30% shelf life
- Weight verification badge: actual weighed weight vs listed weight — displayed on buyer PDP
- FSSAI license number capture per inventory batch — FoSCoS quarterly reporting export
- Batch/lot number tracking for recall workflows

---

## Security

| Layer               | Implementation                                     | Reference                                               |
| ------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| Auth                | Firebase Auth phone OTP, `expo-secure-store`       | [SECURITY.md](../SECURITY.md#authentication)            |
| RBAC                | `picker` / `packer` roles scoped to store          | [SECURITY.md](../SECURITY.md#authorization)             |
| Data isolation      | All queries scoped to `storeId`                    | [SECURITY.md](../SECURITY.md#hyperlocal-data-isolation) |
| Certificate pinning | TrustKit (iOS) + Network Security Config (Android) | [SECURITY.md](../SECURITY.md#certificate-pinning)       |
| Input validation    | Zod schemas on all PATCH endpoints                 | [SECURITY.md](../SECURITY.md#api-security)              |
| Rate limiting       | 20 req/s per user, 5 req/s for batch operations    | [SECURITY.md](../SECURITY.md#rate-limiting)             |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

- Contrast ratio 4.5:1 -- critical for bright warehouse lighting
- Touch targets 48x48px minimum -- gloves, wet/greasy fingers
- Barcode scan feedback: haptic (success/fail distinct patterns) + visual + audio
- Audio confirmation on every scan (success beep, error buzz)
- Voice-guided picking for hands-free operation
- Weight verification screen: large numerals, high-contrast pass/fail indicator
- Handoff QR: screen brightness auto-maximised for outdoor scanner readability

---

## Notifications

| Trigger                               | Channel      | Display                                    | Analytics                  |
| ------------------------------------- | ------------ | ------------------------------------------ | -------------------------- |
| New order assigned (picker)           | FCM + in-app | Order card with item count + timer         | `picker:order_accepted`    |
| Items placed in handoff rack (packer) | FCM + in-app | Packing queue update                       | `packer:packing_started`   |
| Rider arrived                         | In-app       | "Rider at pickup point"                    | `packer:handoff_completed` |
| Shortage flag                         | In-app       | Item discrepancy form                      | `picker:item_shortage`     |
| Zone available                        | In-app       | "Zone B is free" alert                     | --                         |
| Weight discrepancy                    | In-app       | Re-count alert                             | `packer:qc_failed`         |
| Expiry warning                        | In-app       | "Item expires in 24h -- flag for markdown" | --                         |
| Quality photo required                | In-app       | "Photo fresh produce before pick"          | --                         |
| Shelf discrepancy                     | In-app       | "Zone A shelf shows 0 but system shows 10" | `picker:inventory_flagged` |
| Break reminder                        | In-app       | After 4h of continuous work                | --                         |
| Batch ready                           | In-app       | "3 orders batched"                         | `picker:batch_started`     |

### Permission Flow

1. First login: request notification permission ("Get instant order alerts")
2. Accepting orders requires notifications enabled -- prompt if denied
3. Sound configurable in settings, visual alerts always on

---

## Testing

### Unit Tests

| Target                                       | Coverage | Tool |
| -------------------------------------------- | -------- | ---- |
| Picklist generation algorithm                | > 90%    | Jest |
| Scan state machine (success/failure/timeout) | 100%     | Jest |
| Shortage and substitution logic              | > 90%    | Jest |
| Weight verification tolerance calculation    | > 90%    | Jest |
| Batch picking allocation logic               | > 90%    | Jest |
| Offline queue (enqueue/dequeue/flush)        | > 90%    | Jest |

### Integration Tests

| Scenario                                             | Infrastructure    | Tool |
| ---------------------------------------------------- | ----------------- | ---- |
| Firestore order onSnapshot -> Accept PATCH           | Firebase Emulator | Jest |
| Barcode scan -> Item verification -> Picklist update | Camera mock       | Jest |
| Weight scale Bluetooth read -> QC pass/fail          | Bluetooth mock    | Jest |
| QR handoff generation -> Rider scan confirmation     | QR library mock   | Jest |

### PACT Contract Tests

| Provider          | Endpoint                            | Contract                |
| ----------------- | ----------------------------------- | ----------------------- |
| Order Service     | `PATCH /v1/orders/{id}/status`      | `picker-order.json`     |
| Inventory Service | `PATCH /v1/inventory/adjust`        | `picker-inventory.json` |
| Picker Service    | `GET /v1/picker/picklist/{orderId}` | `picker-picklist.json`  |

### E2E Journeys

| #   | Journey                                                                    | Tool                    |
| --- | -------------------------------------------------------------------------- | ----------------------- |
| 1   | Receive order -> Accept -> Pick all items -> Place in handoff rack         | Detox                   |
| 2   | Pick item -> Scan barcode -> Scan fails -> Manual entry -> Continue        | Detox                   |
| 3   | Item out of stock -> Shortage -> Substitute suggested -> Accept substitute | Detox                   |
| 4   | Batch pick 3 orders -> Scan-item-to-order mapping -> Allocate correctly    | Detox                   |
| 5   | Packer: Verify items -> Weight check fails -> Re-count -> Pass -> Seal     | Detox                   |
| 6   | Rider handoff: QR scan -> Confirm -> Order status updated                  | Detox                   |
| 7   | Offline -> Pick from cached picklist -> Reconnect -> Scans sync            | Maestro + Airplane mode |
| 8   | Shift start -> 4h auto break reminder -> Break -> Resume -> Shift end      | Detox                   |

---

### A/B Testing

No active experiments in current scope. Experiments may be added post-launch using the [AB_TESTING.md](../AB_TESTING.md) framework (SPRT statistical engine + `useExperiment()` hook).

## Build

```bash
# Development
pnpm eco dev picker-packer

# Type-check
pnpm eco typecheck picker-packer

# Test
pnpm eco test picker-packer

# Production build (iOS) -- includes Sentry source maps
eas build --platform ios --profile production
sentry-cli releases new picker-app@1.0.3
sentry-cli releases set-commits picker-app@1.0.3 --auto
sentry-cli releases files picker-app@1.0.3 upload-sourcemaps ./dist
sentry-cli releases finalize picker-app@1.0.3

# Production build (Android)
eas build --platform android --profile production

# E2E
pnpm eco e2e --app picker-packer
```

### CI/CD Gates

| Gate               | When                   | Command                            | Blocking       |
| ------------------ | ---------------------- | ---------------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test picker-packer`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact picker-packer` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app picker-packer` | Yes            |
| Bundle size        | Every release          | Metro analyzer                     | Warning > 12MB |

**Env vars:** See [ENV.md](../ENV.md). `EXPO_PUBLIC_USE_MOCK` controls mock mode for development.
