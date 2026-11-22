# Delivery App

**Last Updated:** 2026-07-25
**Status:** Partial — headless delivery-domain helpers in `apps/delivery-app`; the supported rider client is `apps/delivery-mobile` (Expo). The former `apps/rider-web` has been retired in the draft app-portfolio consolidation.

> **Reality (2026-10-24):** the rider UI that ships is `apps/delivery-mobile` (Expo, four tabs plus pushed delivery/inbox/support overlays, EN/HI); `apps/delivery-app` is a headless domain library it consumes. The stack table below is the original target spec and still lists choices that were not adopted (Firestore, TanStack Query, 13 locales). Verified state and gaps: [../audit/rider-mobile-audit-2026-10-24.md](../audit/rider-mobile-audit-2026-10-24.md).

> App product/architecture spec. Stage 1 backend is the modular monolith — [../API.md](../API.md).



> **Stage 1 path mapping:** Live monolith uses **unversioned** routes (`GET /health`, `/orders`, `/payments`, `/inventory`, `/openapi.json`). Paths written as `/v1/...` in this app spec are the **target** public API shape and are **not all mounted** today. Integrate against [../API.md](../API.md) and [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

**Platform:** Mobile (Expo/React Native) — rider-facing, GPS-driven logistics interface.

The rider-facing app for receiving dispatch offers, navigating to stores and customers, and confirming deliveries. The
rider's GPS feed powers the entire logistics layer.

**Cross-cutting references:** [SECURITY.md](../SECURITY.md) · [CRASH_REPORTING.md](../CRASH_REPORTING.md) ·
[ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) ·
[API_VERSIONING.md](../API_VERSIONING.md) · [TESTING_STRATEGY.md](../TESTING_STRATEGY.md) ·
[LOAD_TESTING.md](../LOAD_TESTING.md)

**Build phase:** Phase 1 (MVP) — core dispatch, navigation, delivery confirmation. Phase 2 adds safety features, earnings dashboard, incentive gamification.

---

## Architecture

| Aspect          | Choice                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Package         | `apps/delivery-app`                                                                                                                                                                                                      |
| Framework       | Expo / React Native                                                                                                                                                                                                      |
| Navigation      | Native stack (single-task focused — no tabs)                                                                                                                                                                             |
| Data Fetching   | TanStack Query (`@faltu/api-client`) + Zustand                                                                                                                                                                           |
| Real-time       | Firestore `onSnapshot` (Stage 1) → WebSocket (Stage 2)                                                                                                                                                                   |
| Auth            | Firebase Auth (phone OTP) + `expo-secure-store`                                                                                                                                                                          |
| Background      | Location background mode (iOS/Android) + foreground service (Android)                                                                                                                                                    |
| Crash Reporting | Sentry (`@sentry/react-native`) — see [CRASH_REPORTING.md](../CRASH_REPORTING.md)                                                                                                                                        |
| Analytics       | `@faltu/analytics` — see [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md)                                                                                                                                 |
| i18n            | `src/i18n/{locale}.json` — 13 locales, ICU MessageFormat                                                                                                                                                                 |
| API Version     | `Accept-Version: 2026-07-01` — see [API_VERSIONING.md](../API_VERSIONING.md)                                                                                                                                             |
| Key Packages    | `@faltu/api-client`, `@faltu/types`, `@faltu/analytics`, `@faltu/firebase-config`, `@shopify/flash-list`, `expo-image`, `expo-location`, `react-native-maps`, `react-native-voice`, `@sentry/react-native`, `expo-secure-store` |

---

## Performance Budgets

These are **product targets, not measured results**. Establish device/network baselines with [the Phase 7 field protocol](../audit/rider-gps-reliability-phase7-2026-11-01.md) before using them as release evidence.

| Metric                         | Target (p95)     | Measurement                                |
| ------------------------------ | ---------------- | ------------------------------------------ |
| Cold start                     | < 2.0s           | Android Macrobenchmark / startup trace      |
| Time to online (app → accepted GPS fix) | < 5s     | Rider app + server timestamps               |
| Dispatch offer → modal visible | < 500ms          | Socket/poll receipt to rendered offer       |
| GPS POST response latency      | < 1s             | Network profiler + server request timing    |
| Navigation instruction latency | < 200ms per turn | Map SDK callback                           |
| Battery drain (8h field session) | < 30%           | Android Battery Historian / device stats   |
| Data usage (8h field session)  | < 50MB           | Android data usage / network profiler      |
| JS bundle size                 | < 10MB           | Metro bundle analyzer                      |

---

## Key Screens

| Screen                | Route               | LEE States                                                                                           | Analytics                                                                   |
| --------------------- | ------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Home / Status         | `Home`              | `WSkeleton` for earnings summary, `WOfflineBanner` critical, `WErrorState` on status sync failure    | `rider:status_changed` {status: online/offline}                             |
| Dispatch Offer        | `Offer/{orderId}`   | Offer modal with 30s countdown (`WSkeleton` while offer loads), `WErrorState` on offer fetch failure | `dispatch:offer_sent`, `dispatch:offer_accepted`, `dispatch:offer_rejected` |
| Navigation            | `Navigate`          | `WSkeleton` for route preview, `WErrorState` on navigation load failure, `WOfflineBanner`            | `rider:navigation_started`, `rider:navigation_completed`                    |
| Pickup Confirmation   | `Pickup/{orderId}`  | `WSkeleton` for pickup details, `WErrorState` on confirm failure                                     | `order:picking_started`                                                     |
| Delivery Confirmation | `Deliver/{orderId}` | `WSkeleton` for delivery details, `WErrorState` on confirm failure, camera UI for proof photo        | `order:delivered`, `order:delivery_failed`                                  |
| Earnings              | `Earnings`          | `WSkeleton` for earnings list, `WEmptyState` "No earnings yet"                                       | `rider:earnings_viewed`                                                     |
| Profile               | `Profile`           | `WSkeleton` for settings list                                                                        | `rider:profile_viewed`                                                      |

---

## Screen States (LEE)

See [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#lee-matrix--per-app) for delivery-app LEE matrix.

### Critical LEE Rules for Rider App

1. **Offline is critical** — keep `WOfflineBanner` persistent. Non-terminal order-status actions queue in memory for retry; GPS fixes are **not** queued locally. After reconnect, the next fresh fix restores live location. Do not present a missed GPS interval as replayed history.
2. **Offer modal must never lag** — 30s acceptance window. Show skeleton immediately, populate as offer data streams in.
3. **Navigation survives offline** — keep the cached route visible with an "Offline — ETA may be delayed" banner. Remote live location becomes stale while network writes fail; it resumes on the next accepted fresh GPS fix.
4. **Delivery proof cached** — photo stored locally if upload fails. Retried on reconnect.
5. **Error boundary** — navigation and dispatch offer screens wrapped individually. A crash in navigation must not kill
   the dispatch offer listener.

---

## Crash Reporting

Configured per [CRASH_REPORTING.md](../CRASH_REPORTING.md):

```typescript
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  release: process.env.EXPO_PUBLIC_APP_VERSION,
  tracesSampleRate: 0.1, // lower sample rate — high session count
});

Sentry.setUser({ id: pseudonymizedRiderId });
```

### Manual Captures

| Scenario                                         | Capture Point                                  | Severity |
| ------------------------------------------------ | ---------------------------------------------- | -------- |
| Foreground/background `POST /dispatch/location` repeatedly fails | GPS/network error code + HTTP status | error |
| Dispatch offer accept fails after rider confirms | `PATCH /v1/dispatch/accept` error              | error    |
| Navigation SDK crashes                           | `react-native-maps` error boundary             | fatal    |
| Photo capture for delivery proof fails           | Camera callback error                          | warning  |
| Offline queue grows > 100 items                  | Queue size check                               | warning  |
| Background location permission revoked           | `expo-location` watch error                    | info     |
| App killed by OS during delivery                 | Sentry watchdog                                | fatal    |

### Release Health Targets

- Crash-free session rate: > 99.0% (delivery-app has more OS kills — slightly lower target)
- Crash-free user rate: > 98.5%
- New issues per release: < 5

---

## Analytics Instrumentation

```typescript
// src/hooks/useRiderAnalytics.ts
import { analytics } from '@faltu/analytics';

export function useRiderAnalytics() {
  return {
    trackStatus: (status: 'online' | 'offline') => analytics.track('rider:status_changed', { status }),
    trackOffer: (action: 'sent' | 'accepted' | 'rejected' | 'timeout', orderId: string) =>
      analytics.track(`dispatch:offer_${action}`, { order_id: orderId }),
    trackDelivery: (orderId: string, success: boolean, reason?: string) =>
      analytics.track(success ? 'order:delivered' : 'order:delivery_failed', {
        order_id: orderId,
        failure_reason: reason,
      }),
    trackEarnings: () => analytics.track('rider:earnings_viewed'),
    trackNavigation: (action: 'started' | 'completed', orderId: string) =>
      analytics.track(`rider:navigation_${action}`, { order_id: orderId }),
  };
}
```

### Events

| Event                        | Properties                                           | Purpose                     |
| ---------------------------- | ---------------------------------------------------- | --------------------------- |
| `rider:status_changed`       | `status`, `online_duration_seconds`                  | Rider availability tracking |
| `dispatch:offer_sent`        | `order_id`, `distance_meters`, `score`               | Dispatch quality            |
| `dispatch:offer_accepted`    | `order_id`, `response_time_seconds`                  | Rider responsiveness        |
| `dispatch:offer_rejected`    | `order_id`, `reason` (too_far/busy/break)            | Offer rejection analysis    |
| `dispatch:offer_timeout`     | `order_id`, `duration_seconds`                       | Offer expiration            |
| `rider:navigation_started`   | `order_id`, `leg` (to_store/to_customer)             | Navigation initiation       |
| `rider:navigation_completed` | `order_id`, `leg`, `duration_seconds`, `distance_km` | Navigation efficiency       |
| `order:picking_started`      | `order_id`                                           | Pickup confirmation         |
| `order:delivered`            | `order_id`, `total_duration_seconds`, `photo_taken`  | Delivery tracking           |
| `order:delivery_failed`      | `order_id`, `failure_reason`                         | Failed delivery rate        |
| `rider:earnings_viewed`      | —                                                    | Earnings screen engagement  |
| `rider:coordinates_batched`  | `batch_size`, `interval_seconds`                     | GPS performance             |
| `rider:voice_guidance_played` | `turn_instruction`, `language`                      | TTS navigation              |
| `rider:voice_guidance_error`  | `error_code`                                         | TTS failure tracking        |

---

## Critical Path: GPS Ingestion

The rider's GPS location is the backbone of dispatch, ETA, and live tracking. This is the most performance-sensitive
data path in the app.

### Rate Limiting and request contract

- Server throttles rider location writes to **1 request per 5 seconds**.
- Foreground app cadence: **15 seconds during an active delivery**, **60 seconds while online and idle**.
- Native background tracking is started only for an active delivery when foreground and background location permission are granted. It requests high accuracy every **15 seconds** with a **30m distance interval**.
- Live route: `POST /dispatch/location` (not the planned `/v1/location/ingest` service). The rider sends `lat`, `lng`, source capture time `at`, and optional `accuracy`.
- The server accepts `at` only within 30 seconds old / 5 seconds future. Server `updatedAt` remains the receipt/update time; client capture time is not treated as server time.
- The rider client sends one latest fix per foreground/background callback. It does **not** persist a GPS history queue or replay stale points after a network outage. A failed background POST is dropped; a subsequent fresh callback can recover.

### Current GPS lifecycle (code-verified)

```text
Foreground (online)
  active delivery: getDevicePosition → POST /dispatch/location every 15s
  idle online:     getDevicePosition → POST /dispatch/location every 60s

Native background (active delivery + both permissions)
  expo-location: Accuracy.High, timeInterval 15s, distanceInterval 30m
       → headless task → POST /dispatch/location

Server
  validate coordinates + optional capture time + optional accuracy
       → rate guard (1/5s) → Redis/KV location with 60s TTL
       → dispatch / order tracking reads latest live fix
```

### Accuracy and offline behavior

The current app passes the OS-reported horizontal accuracy radius through to the backend and keeps the source capture timestamp for freshness validation. It does not yet classify accuracy into quality bands, force a second high-accuracy acquisition, use cell-tower triangulation, or persist GPS samples for offline replay. Treat a weak/stale fix as a location-quality issue; do not fabricate movement or treat an unaccepted point as live.

The dispatch location record expires after 60 seconds without a fresh write. Availability has a separate 300-second heartbeat TTL. These are distinct signals: a rider may remain in an active delivery after their dispatch availability changes, and background tracking follows the active delivery rather than the online toggle.

### Battery and connectivity

The native background service uses a foreground notification while sharing location during an active delivery. There is no verified 500m geofence wake-up, stationary pause, 1-second approach cadence, or battery-saving motion algorithm in the current code. Those remain experiments pending Battery Historian and field-device evidence.

A network outage does not create a local GPS backlog. The rider sees stale/unavailable location and the next accepted live fix restores tracking. The delivery state flow and its in-memory non-terminal action queue are separate from GPS ingestion.

### Dispatch Offer Flow

```
1. Server assigns order to rider (Delivery Matching Service)
2. Firestore write: riders/{riderId}/offers/{orderId}
3. App onSnapshot listener fires → show offer modal with WSkeleton
4. 30s countdown timer (configurable per city)
5. Rider action:
   ├── Accept: PATCH /v1/dispatch/accept → analytics.dispatch_offer_accepted
   ├── Reject: PATCH /v1/dispatch/reject → analytics.dispatch_offer_rejected
   └── Timeout: auto-reject → analytics.dispatch_offer_timeout → server reassigns
6. LEE: WErrorState on accept failure ("Failed to accept — tap to retry")
7. Sentry breadcrumb: `Sentry.addBreadcrumb({ category: 'dispatch', message: 'offer_accepted', data: { orderId } })`
```

### Map Matching

Raw GPS coordinates are map-matched via Valhalla/OSRM server-side. The app sends raw lat/lng — map matching, H3
indexing, and speed verification happen server-side (Location Ingestion Service).

---

## Navigation

- Turn-by-turn using `expo-location` + `react-native-maps`
- Store navigation: from rider's current location to store
- Buyer navigation: from store to Buyer address
- ETA displayed from Logistics Service (never client-computed)
- Voice guidance via `react-native-tts` ("In 200m, turn left")
- Night mode: auto-detect low light → map dark mode + increased text contrast
- LEE: `WSkeleton` for route preview, `WErrorState` on navigation load, `WOfflineBanner` persistent

### Navigation Safety

- No manual text input while moving > 5 km/h — voice-only interaction
- Store arrival has a code-backed radius flow; buyer-destination geofence arrival and the 50m radius described here remain target behavior, not confirmed current functionality.
- Speed limit display when rider exceeds 80 km/h (India city limit + margin)
- Accident detection: sudden deceleration > 15 km/h/s → pause timer + emergency contact prompt
- Screen dims at night (ambient light sensor) to prevent distraction

---

## AI Payout & Incentive Bot

Swiggy DE Bot pattern for financial transparency:

- Bot explains daily incentives: milestones achieved, conditions missed, payout calculation
- Bot explains weekly payout outcomes: total earnings, deductions, why final amount differs
- Deterministic financial resolution: incentive data pre-processed before reaching LLM
- LangGraph agent: LLM node (reasoning) → tool node (data retrieval) → validator node (cross-check amounts against
  ground truth)
- Multilingual: agent reasons in English, final response translated to rider's preferred language
- Graceful escalation: when query exceeds bot scope, seamless handoff to support with full context
- Target: 90% auto-resolution rate, CSAT +40% (Swiggy production data)
- LEE: `WSkeleton` while bot loads response, `WErrorState` on computation failure

---

## App-Specific Patterns

### Fleet Management & Performance Analytics

Based on Locus/SuiteFleet/SpireStock industry benchmarks:

**Performance Scoring** (visible to rider):

- Scorecard metrics: on-time delivery, fuel efficiency, route compliance, Buyer rating, speeding incidents
- Automated incentives linked to score (not attendance-based)
- Live ranking: "You're #3 in your zone this week — next tier unlocks ₹500 bonus"
- Comparison: personal score vs zone average vs store average

**Safety & Compliance**:

- License validity auto-check: alert 30 days before expiry
- Drive-hour limits: hard block after 8 consecutive hours
- Mandatory vehicle inspection checklist before first trip of day
- Monsoon-aware routing: auto-avoid flood-prone zones (SpireStock pattern)
- Rest stop locator: nearest air-conditioned break point with water, charging, first-aid

**EV Transition Readiness**:

- Route feasibility analysis: "Your current routes are 70% EV-compatible"
- Battery tracking for EV riders: range remaining, nearest charging point
- TCO comparison: EV vs petrol savings per week visible in earnings tab

**Fleet Analytics** (manager/admin visible):

- Rider utilisation rate (active hours vs online hours)
- Cost per delivery per rider per zone
- Empty miles ratio (distance travelled without an order)
- Recommended staffing: "Zone B needs 3 more riders at 6 PM — surge risk detected"

### Voice AI Rider Coordination

AI mediates between rider and Buyer for common coordination scenarios:

- **Address Clarification**: AI calls Buyer when rider can't find address
- **Buyer Unreachable**: Rider waiting → AI calls Buyer with options: "Leave at door / neighbour / cancel with refund"
- **Delivery Reschedule**: "I'm stepping out — can you deliver in 30 min?" → AI adjusts dispatch
- **Multi-Language**: AI translates between parties speaking different languages
- Integration with Plivo voice API (primary) + Twilio (failover) + Gemini for real-time conversation

### Multi-Language Support

Full app UI in 12+ languages (Delhivery SmartAssist standard): English, Hindi, Bengali, Gujarati, Kannada, Malayalam,
Marathi, Telugu, Tamil, Punjabi, Urdu, Arabic, Nepali.

Translation files at `src/i18n/{locale}.json` — ICU MessageFormat. Locale detected from device settings, overrideable in
Profile. Voice AI and payout bot also respect rider's language preference.

### Earnings Gamification

- Leaderboard: top riders by earnings, SLA, orders per shift
- Streak bonuses: "7-day streak — ₹200 bonus"
- Peak hour badges: "Lunch Rush Champion", "Rain Warrior"
- Shift bidding: riders bid for high-demand time slots
- LEE: `WSkeleton` for leaderboard, `WEmptyState` "No shifts available"

### Offline Resilience — current vs planned

| Capability | Current implementation | Status |
| --- | --- | --- |
| GPS live location | No local GPS history queue. Failed foreground/background posts are not replayed; next fresh fix can restore live location. | Implemented; continuity through dead zones is not supported. |
| Delivery state | Active order id is stored in device-private storage and restored after app restart. Non-terminal status actions queue in memory while offline and reconcile against server state. | Partial; an OS process kill loses queued taps. |
| Delivery proof photo | Client upload uses the authorized evidence endpoint; no offline upload queue is claimed by this Phase 7 work. | Network required; verify any later persistence change separately. |
| Route cache | This spec proposes a cached route, but current-device cache behavior has not been demonstrated in the Phase 7 audit. | Planned / unverified. |
| Earnings cache | This spec proposes a last-known summary; no guarantee is made by the GPS path. | Planned / unverified. |

Reconnect refreshes server-backed orders, offers and other app data. A fresh GPS fix is posted as a current live sample; no stale GPS batch is flushed. Do not display historical position continuity that was never recorded.

### Audio Alerts

| Alert                      | Sound                     | Priority | Visual                              |
| -------------------------- | ------------------------- | -------- | ----------------------------------- |
| New dispatch offer         | 3-tone chime (escalating) | Critical | Full-screen offer modal + vibration |
| 15s remaining on offer     | Short beep                | High     | Timer turns neon red                |
| SLA breach warning         | Continuous beep (5s)      | High     | Red banner + haptic                 |
| Navigation instruction     | Voice TTS                 | Normal   | Map instruction card                |
| Payment received           | Success chime             | Normal   | Toast notification                  |
| Emergency / accident       | Siren tone                | Critical | Full-screen emergency UI            |
| Violation alert (speeding) | Warning beep              | High     | Speed warning card                  |

### Safety & Trust (Phase 2)
- Panic button / SOS alert visible on every screen — triggers ops team alert + rider location freeze-frame
- IMEI device locking — prevents account sharing and multi-accounting (SHIELD Device ID pattern). Rider identity bound to device.
- Geofenced shift start/end zones — rider must be within store zone to go online
- Rider scorecard: on-time delivery %, acceptance rate, customer rating, safety compliance — visible to rider
- Shift scheduling: full-time / part-time / peak-hour slot selection with minimum earnings guarantee
- Helmet, jacket, phone mount compliance checklist before first dispatch of shift (industry trend 2026)

### Earnings & Incentives (Phase 2)
- Per-trip earnings breakdown: base fare + surge multiplier + distance bonus + incentives
- Weekly payout view with settlement report download
- Surge zone heatmap — rider can see which areas have active surge pricing before choosing direction
- Streak bonuses: consecutive on-time deliveries bonus, peak-hour completion bonus
- Referral rewards (industry benchmark: Zepto ₹7K/referral)
- Minimum earnings guarantee dashboard (Swiggy Instamart pattern)

### Rider Economics & Retention *(Phase 2)*

Features addressing rider oversupply, earnings erosion, and retention — the #1 operational risk in q-commerce (industry
data: 35% annual turnover, rider oversupply driving down per-trip earnings):

- **Last-Order-Near-Home routing**: dispatch algorithm prefers to assign final order of shift that ends near rider's home
  zone. Rider sets home zone in profile. Reduces deadhead miles and increases rider satisfaction.
- **Transparent earnings projection**: before accepting any offer, rider sees estimated earnings + distance + time for
  that trip + expected return-to-zone distance. No more accepting blind offers.
- **Earnings floor dashboard**: "You earned ₹X today. Your guaranteed minimum is ₹Y. Shortfall of ₹Z will be topped up."
  Swiggy Instamart pattern for minimum earnings guarantee.
- **Rider retention score**: composite metric (acceptance rate × SLA score × rider tenure × earnings satisfaction proxy).
  Riders below threshold get priority in shift bidding and mentorship pairing.
- **Peer earnings benchmark**: anonymised "Riders in your zone earned ₹X avg this week" — builds trust through
  transparency.
- **Shift bidding 2.0**: riders bid for high-demand slots; bids use in-app currency earned through streak bonuses and
  referrals. Top bid wins the slot.
- **Hardship payout**: if a rider completes a delivery significantly outside their home zone (>5 km), automatic
  distance-top-up added to earnings. Prevents "trapped rider" scenario.
- **Rest stop integration**: map shows nearest rest stops with free water, phone charging, first-aid. Partnered with
  local kirana stores for rest stop network.
- **Fatigue management**: after 6 consecutive hours, app prompts mandatory 30-min break with timer. After 8 hours,
  auto-offline with next-day early access to shifts as incentive.

**Industry context:** Zepto rider oversupply driving down earnings (Reddit reports). Blinkit rider churn 35% annual.
Karnataka gig welfare fee ₹0.50/delivery. DoorDash Dasher retention improved 22% with transparent earnings projections.

### Navigation & Delivery (Phase 1)
- Turn-by-turn GPS navigation with MapMyIndia / Google Maps fallback
- Multi-stop route optimization when rider has batch deliveries
- Live ETA feed to Logistics Service (not client-computed)
- OTP delivery confirmation — buyer provides 4-digit OTP, rider enters to mark DELIVERED. Prevents fake deliveries.
- Photo proof of delivery — cached locally, uploaded on reconnect
- Alternative drop-off instructions from buyer (gate code, floor number, landmark)

### Regulatory Compliance (Phase 1)
- Gig worker welfare fee display: ₹0.50/delivery (Karnataka) — shown on earnings breakdown
- EV fleet compliance: EV-only delivery zones highlighted on map (Delhi Apr 2028 mandate, Haryana rules)
- AIS 140 VLTD compliance: vehicle tracking device status, panic button certification
- Shift hour limits: max 12h/day hard cap, mandatory 30min break after 6h (Code on Social Security)

---

## Security

| Layer                | Implementation                                                      | Reference                                         |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------------------- |
| Auth                 | Firebase Auth phone OTP, `expo-secure-store` token persistence      | [SECURITY.md](../SECURITY.md#authentication)      |
| GPS data masking     | Coordinates NOT PII — but rider location is internal-only           | [SECURITY.md](../SECURITY.md#pii-handling-rules)  |
| Rate limiting        | GPS writes 1/5s, dispatch offers 5 req/s per rider                  | [SECURITY.md](../SECURITY.md#rate-limiting)       |
| Certificate pinning  | TrustKit (iOS) + Network Security Config (Android)                  | [SECURITY.md](../SECURITY.md#certificate-pinning) |
| Deep link validation | N/A — delivery app has no deep links                                | —                                                 |
| Background security  | Location background mode requires explicit permission + explanation | —                                                 |
| Driver distraction   | No text input while moving > 5 km/h, voice-only mode                | —                                                 |

---

## Accessibility

All screens conform to [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md#accessibility) WCAG 2.1 AA:

| Requirement    | Implementation                                                                |
| -------------- | ----------------------------------------------------------------------------- |
| Contrast ratio | 4.5:1 text — critical for outdoor readability in sunlight                     |
| Touch targets  | 48x48px minimum (gloves, wet fingers) — larger than standard                  |
| Screen reader  | `accessibilityLabel` on all action buttons, navigation instructions announced |
| Audio feedback | Every rider action has a distinct sound (offer, accept, deliver, earn)        |
| Haptics        | Heavy vibration on critical alerts, light on confirmations                    |
| Voice control  | All actions accessible via voice command while riding                         |

---

## Notifications

| Trigger              | Channel            | Display                                 | Analytics                | Sentry Breadcrumb |
| -------------------- | ------------------ | --------------------------------------- | ------------------------ | ----------------- |
| New dispatch offer   | FCM + in-app audio | Offer modal with 30s timer              | `dispatch:offer_sent`    | ✓                 |
| Order reassigned     | FCM                | Notification                            | `dispatch:offer_timeout` | ✓                 |
| High-demand zone     | FCM                | "Surge pricing active" alert            | —                        | ✓                 |
| Earnings update      | FCM                | Daily summary + incentive breakdown     | `rider:earnings_viewed`  | ✓                 |
| Payout explained     | In-app bot         | "Why I earned ₹X this week"             | —                        | ✓                 |
| AI coordination call | Plivo voice (primary) / Twilio (failover) | Customer address / delivery instruction | —                        | ✓                 |
| SLA warning          | In-app audio       | Red banner + continuous beep            | —                        | ✓                 |
| Shift bid won        | FCM                | "You won the 6-9 PM slot"               | —                        | ✓                 |
| Emergency alert      | In-app + SMS       | Emergency contact notification          | —                        | fatal             |

### Notification Permissions

1. First launch after sign-up: request alert + sound permissions
2. Location background permission: requested with explanation ("Faltu needs location to show you nearby delivery
   offers")
3. If denied: retry after 3 missed offers (contextual prompt)
4. Battery optimisation: request to disable battery optimisation for foreground service (Android)

---

## Testing

Configured per [TESTING_STRATEGY.md](../TESTING_STRATEGY.md):

### Unit and integration tests — current paths

The current rider app uses Vitest. The following tests exist in the repository; passing status must be read from the CI run for the relevant commit, not inferred from file presence.

| Test file | Coverage |
| --- | --- |
| `apps/delivery-mobile/src/gps.test.ts` | Permission flow, GPS-off handling, first fix timeout, timestamp/accuracy metadata, timer cleanup and diagnostic redaction |
| `apps/delivery-mobile/src/backgroundLocationTask.test.ts` | Native task payload handling, metadata forwarding, invalid coordinate rejection and network failure containment |
| `packages/api-client/src/api-client.test.ts` | API route/body/auth contract, including optional GPS metadata and legacy coordinate-only callers |
| `apps/delivery-app/src/location-cadence.test.ts` | Foreground active/idle ping cadence and permission gating |
| `apps/delivery-app/src/offline-queue.test.ts` | In-memory non-terminal order-action queue; this is not a GPS queue |

### Historical target tests — not the live architecture

The following legacy table described a proposed Firebase/PACT architecture and is not a description of current code. Do not add these as release gates without first adopting the corresponding service and route:

- GPS batch writes to Firestore and persistent offline GPS history;
- Firestore offer subscriptions;
- `PATCH /v1/logistics/location`, `PATCH /v1/dispatch/accept`, and `PATCH /v1/dispatch/reject` contracts;
- offline photo caching and replay.

The live location contract is the unversioned monolith endpoint `POST /dispatch/location` documented in [API.md](../API.md).

### E2E Journeys

| #   | Journey                                                                  | Tool                       |
| --- | ------------------------------------------------------------------------ | -------------------------- |
| 1   | Go online → Receive offer → Accept → Navigate → Pickup → Deliver         | Detox + mock server        |
| 2   | Offer received → Reject → Next offer arrives                             | Detox                      |
| 3   | GPS offline for 5 min → Reconnect → Fresh fix accepted; no stale GPS replay | Maestro + Airplane mode |
| 4   | Delivery photo fails to upload → cached → retried on reconnect           | Maestro                    |
| 5   | Navigation while app backgrounded → Foreground → Still on correct screen | Detox                      |
| 6   | Shift start → 8 hours → Forced offline (drive-hour limit)                | Detox                      |
| 7   | Accident detection → Emergency contact triggered                         | Detox (mock accelerometer) |
| 8   | Voice AI call → Customer clarifies address → Navigation updated          | Detox + mock Plivo/Twilio   |

### Performance Tests

| Test                  | Tool                      | Frequency     | Pass Condition     |
| --------------------- | ------------------------- | ------------- | ------------------ |
| GPS batch latency     | Custom profiler           | Weekly        | p95 < 1s per batch |
| Offer → Modal latency | Reanimated profiler       | Every PR      | < 500ms            |
| Battery drain (8h)    | Android Battery Historian | Every release | < 30%              |
| Data usage (8h)       | Network profiler          | Every release | < 50MB             |
| Cold start            | Metro profiler            | Every release | < 2.0s             |

---

### A/B Testing

No active experiments in current scope. Experiments may be added post-launch using the [AB_TESTING.md](../AB_TESTING.md) framework (SPRT statistical engine + `useExperiment()` hook).

## Build

```bash
# Development
pnpm eco dev delivery

# Type-check
pnpm eco typecheck delivery

# Lint
pnpm eco lint delivery

# Test
pnpm eco test delivery

# Production build (iOS) — Sentry source maps
eas build --platform ios --profile production
sentry-cli releases new delivery-app@1.0.5
sentry-cli releases set-commits delivery-app@1.0.5 --auto
sentry-cli releases files delivery-app@1.0.5 upload-sourcemaps ./dist
sentry-cli releases finalize delivery-app@1.0.5

# Production build (Android) — Hermes source maps
eas build --platform android --profile production
npx react-native bundle --platform android --dev false --entry-file index.js \
  --bundle-output main.jsbundle --sourcemap-output main.jsbundle.map
sentry-cli releases files delivery-app@1.0.5 upload-sourcemaps --dist 456 --rewrite

# E2E
pnpm eco e2e --app delivery

# Load test (GPS endpoint)
pnpm eco drill:smoke --endpoint /dispatch/location
```

### CI/CD Gates

| Gate               | When                   | Command                       | Blocking       |
| ------------------ | ---------------------- | ----------------------------- | -------------- |
| Unit + Integration | Every commit           | `pnpm eco test delivery`      | Yes            |
| PACT contracts     | Every PR on API change | `pnpm eco test:pact delivery` | Yes            |
| E2E                | Every release          | `pnpm eco e2e --app delivery` | Yes            |
| Battery drain      | Every release          | Custom profiler script        | Warning > 35%  |
| Bundle size        | Every release          | Metro analyzer                | Warning > 12MB |

### Environment Variants

| Environment | Sentry DSN     | API Version  | Firebase Project | GPS Mock         |
| ----------- | -------------- | ------------ | ---------------- | ---------------- |
| Development | Disabled       | `2026-07-01` | `faltu-dev`      | Mock coordinates |
| Staging     | Staging DSN    | `2026-07-01` | `faltu-staging`  | Real GPS         |
| Production  | Production DSN | `2026-07-01` | `faltu-prod`     | Real GPS         |

**Env vars:** All `EXPO_PUBLIC_*` vars apply. Requires `EXPO_PUBLIC_SOCKET_URL` for live tracking.
