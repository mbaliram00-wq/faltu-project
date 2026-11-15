# UX Action Plan — Phased by Build Stage

> **Execution status (2026-11-15):** This file is a broad multi-app proposal catalogue. Its stage rows are not proof of implementation and must not be used as the buyer-mobile task queue. For current buyer-only priorities, statuses, evidence and merge gates, use [Buyer-mobile UX execution backlog](../audit/BUYER_MOBILE_UX_EXECUTION_BACKLOG_2026-11-15.md). Verify every proposed path against the current repository before implementation. Faltu's buyer scope remains grocery / quick commerce and restaurant delivery only.

**Last Updated:** 2026-11-15  **For:** Faltu Engineering & Design Teams

---

## How to Use This

Each row specifies the **file**, **component**, **screen name**, and **concrete diff** needed. Start with Stage 1 items; they are prerequisites for later stages.

Key: `@faltu/ui` = shared UI package. App-specific = under `apps/{app-name}/`.

### Buyer UI path correction (verified against master on 2026-11-15)

The native customer interface lives in `apps/buyer-mobile`. `apps/buyer-app` is the headless TypeScript buyer-domain package; it is not the native screen tree. The separate web buyer surface is `apps/buyer-web`. Use these native screen locations when implementing buyer-mobile UX work:

- Home and service discovery: `apps/buyer-mobile/src/screens/HomeScreen.tsx`
- Search/results: `apps/buyer-mobile/src/screens/SearchScreen.tsx` (with `ProductTile` / `RestaurantCard` components)
- Cart: `apps/buyer-mobile/src/screens/CartScreen.tsx` and `src/components/CartItemRow.tsx`
- Checkout: `apps/buyer-mobile/src/screens/CheckoutScreen.tsx`
- Order tracking: `apps/buyer-mobile/src/screens/OrderTrackingScreen.tsx`
- Product detail: `apps/buyer-mobile/src/screens/ProductDetailScreen.tsx`
- Profile: `apps/buyer-mobile/src/screens/ProfileScreen.tsx`

Status notes: order tracking already renders a range when both ETA bounds are supplied; it must not invent a 30-minute fallback when ETA is absent. Checkout already uses a single scrollable confirmation flow. Home already has Buy Again and Reorder entry points. Do not re-implement these foundations; validate their edge cases and treat any additional proposed controls as separate, unshipped work. The remaining roadmap entries below are proposals unless explicitly stated otherwise.


### Buyer-mobile validation coverage (verified against current Maestro tree)

Existing executable suites cover the majority of the remaining validation work; run them rather than creating duplicate flows:

- Accessibility smoke: `apps/buyer-mobile/.maestro/ui/a11y.yaml` (content descriptions on key touchables, search controls, dock navigation).
- Address and checkout text scaling: `apps/buyer-mobile/.maestro/address/run-large-font.sh` (1.8× system font, checkout → saved Home address → checkout; captures both screens and restores prior font scale).
- Cart visual: `apps/buyer-mobile/.maestro/cart/run-visual.sh` (1.3× font, compact and large logical windows, dark/light captures).
- Grocery visual: `apps/buyer-mobile/.maestro/grocery/run-visual.sh` and `grocery/visual-large.yaml` (large font + dark mode; category rails and product cards).
- Checkout/payment recovery: `apps/buyer-mobile/.maestro/payment/run-all.sh` (COD, UPI, duplicate submit, cancel and failed-payment webhook assertions).
- Tracking: `apps/buyer-mobile/.maestro/payment/track.yaml` plus unit tests in `src/screens/order-tracking-polling.test.ts` and `src/components/TrackingTimelineView.test.ts`.
- Full serial regression: `apps/buyer-mobile/.maestro/run-all.sh`; environment setup and safety constraints are in `.maestro/README.md`.

Execution status: these flows are present in the repository, not proven green by this audit. Run on a booted Android emulator against the controlled local monolith. Capture and review screenshots at baseline, 1.3× font, compact/large windows and dark mode. Physical-device verification remains a separate release gate.

---
## Stage 1 — MVP (Round 2 / Current)

These are **regulatory compliance + competitive parity** items. Must ship before launch.

| # | What | Where | File(s) | Diff |
|---|------|-------|---------|------|
| S1.1 | ETA range with truthful fallback | buyer-mobile, order tracking | `apps/buyer-mobile/src/screens/OrderTrackingScreen.tsx` | Range rendering is already present when both ETA bounds are supplied. Verify API bound population, stale ETA, fallback and uncertainty copy; do not hard-code `8–12 min`. |
| S1.2 | Reorder-first home + Smart Buy button | buyer-mobile, home screen | `apps/buyer-mobile/src/screens/HomeScreen.tsx` | Buy Again and Reorder entry points already exist. A Smart Buy action remains a proposal; define saved defaults, stock/price refresh, cart replacement consent and idempotent checkout behavior before implementation. |
| S1.3 | One-screen checkout | buyer-mobile, checkout | `apps/buyer-mobile/src/screens/CheckoutScreen.tsx` | The current implementation already provides a single scrollable confirmation flow with address, items, instructions, tip, payment and bill summary. Treat remaining work as journey and device validation, not a screen merge. |
| S1.4 | Per-action color micro-animations | buyer-mobile, cart | `apps/buyer-mobile/src/components/CartItemRow.tsx` | Add green burst + haptic on item add. Follow existing pattern in `UI_UX_SYSTEM.md §Micro-interaction catalog`. |
| S1.5 | Proximity hover on buttons | buyer-app, delivery-app (all WButton) | `packages/ui/src/components/WButton.tsx` | Add `onHoverIn` / `onHoverOut` handler. Show tooltip preview of action. (Web only for now.) |
| S1.6 | One-handed operation zone | delivery-app (all screens) | `apps/delivery-app/src/layouts/MainLayout.tsx` | Restrict interactive elements to bottom 1/3 of screen. Header area display-only. All tap targets minimum 48dp. Primary CTA always thumb-reachable. |
| S1.7 | Micro-map + urgency on dispatch card | delivery-app, dispatch offer | `apps/delivery-app/src/screens/dispatch/DispatchOfferCard.tsx` | Add 2"×2" mini map (store→delivery line). Border: `color/status/warning` (amber) when 6+ min, `color/status/error` (red) when <3 min. |
| S1.8 | DND while delivering | delivery-app, navigation | `apps/delivery-app/src/hooks/useDNDWhileDriving.ts` | Auto-reply to dispatch when speed > 5 km/h on route: "Rider delivering — ETA 4 min." Location-triggered. New hook. |
| S1.9 | "Arriving Soon" static text hack | delivery-app, navigation screen | `apps/delivery-app/src/screens/navigation/NavigationScreen.tsx` | When distance < 100m, swap countdown to static "Arriving Soon" text. Eliminates GPS jitter anxiety. |
| S1.10 | Dark mode default for ops apps | delivery-app, picker-packer-app | `apps/delivery-app/src/App.tsx`, `apps/picker-packer-app/src/App.tsx` | Set `useColorScheme()` override to `"dark"` on first launch. Respect user override if set. |
| S1.11 | Short pick flow (item-not-found) | picker-packer-app, picklist | `apps/picker-packer-app/src/components/picklist/ItemNotFoundFlow.tsx` | Item not found → auto-capture photo → manager queue → approve skip/sub → logged for ML training. New component + flow. |
| S1.12 | Haptic + voice confirm on barcode scan | picker-packer-app, scan overlay | `apps/picker-packer-app/src/components/scan/BarcodeScanner.tsx` | Call `Haptics.impactAsync(Medium)` on decode. TTS reads back: "Confirm: 3 × Amul Butter". Tap or voice "Yes" to confirm. |
| S1.13 | `prefers-reduced-motion` enforcement | ALL apps (shared) | `packages/ui/src/hooks/useReducedMotion.ts` | Add `AccessibilityInfo.isReduceMotionEnabled()` listener. All animated components must consume this hook. (Spec'd in UI_UX_SYSTEM but not enforced — add `eslint-plugin` rule or code review check.) |
| S1.14 | Add `WButton variant="loading"` | shared (missing gap) | `packages/ui/src/components/WButton.tsx` | New prop `loading?: boolean`. Shows spinner + disables touch. Needed for payment submit, order place. |
| S1.15 | Add `WSkeleton variant="pill"` | shared (missing gap) | `packages/ui/src/components/WSkeleton.tsx` | Pill-shaped shimmer for status badges. Needed for order status, rider rating. |

---

## Stage 2 — Growth (Round 4)

These are **differentiation + operational efficiency** items.

| # | What | Where | File(s) | Diff |
|---|------|-------|---------|------|
| S2.1 | Hyper-contextual home row | buyer-app, home screen | `apps/buyer-mobile/src/screens/HomeScreen.tsx` | Smart chips: time-of-day morning→breakfast, afternoon→lunch, evening→snacks. Weekend/weekday variant. Chips: "Reorder", "Weather Picks", "Today's Lunch". |
| S2.2 | Order challenges card | buyer-app, home screen | `apps/buyer-mobile/src/screens/HomeScreen.tsx` | Campaign card: "Order before 10 AM for ₹20 cashback", "Free delivery on next 3 orders". Consumed from campaign service. New `WChallengeCard` component. |
| S2.3 | Streak & tiered loyalty | buyer-app, home + profile | `apps/buyer-mobile/src/screens/HomeScreen.tsx`, `apps/buyer-mobile/src/screens/ProfileScreen.tsx` | Top-of-home streak bar: "🔥 7-day streak — ₹50 bonus tomorrow". Tier badges (Bronze→Silver→Gold) with progress ring. Shared `WStreakBar` + `WGamificationBadge` components. |
| S2.4 | Smart substitution approval (V1) | buyer-mobile checkout / picker-packer substitution | Checkout integration point: `apps/buyer-mobile/src/screens/CheckoutScreen.tsx` (dedicated buyer card not yet located) + `apps/picker-packer-app/src/components/substitution/SubstitutionDialog.tsx` | Deterministic substitution card: item image, name, price diff, "Accept" / "Reject" buttons. Cosine + price + brand algorithm. |
| S2.5 | Add After Checkout | buyer-app, tracking screen | `apps/buyer-mobile/src/screens/OrderTrackingScreen.tsx` | Add FAB "Add item" (visible 5 min post-payment). Opens slidesheet picker scoped to same store. |
| S2.6 | Bento grid dashboard | partner-app, manager-app | `apps/partner-app/src/screens/dashboard/DashboardScreen.tsx` | New `WBentoGrid` component. Modular tiles with live metrics. Each tile is a `WCard` with variant `"stat"`. |
| S2.7 | Dynamic pick path with re-routing | picker-packer-app, picklist | `apps/picker-packer-app/src/screens/picklist/PicklistScreen.tsx` | Flow lines overlaying aisle layout. If item skipped, auto-recalculate route. If congestion, reassign items. WebSocket-driven. |
| S2.8 | Cold chain highlights on picklist | picker-packer-app, picklist | `apps/picker-packer-app/src/screens/picklist/PicklistScreen.tsx` | Blue left border + ❄ icon on temp-sensitive items. Pick these LAST in route. New `color/cold-chain` token (#00B4D8). |
| S2.9 | Picker performance leaderboard | picker-packer-app, dashboard | `apps/picker-packer-app/src/screens/dashboard/DashboardScreen.tsx` | Per-shift stats: pick rate, accuracy %, store-wide ranking. "You're #3 today". Weekly top-performer badge. `WLeaderboardRow` component. |
| S2.10 | Voice-first TTS navigation | delivery-app, navigation | `apps/delivery-app/src/screens/navigation/NavigationScreen.tsx` | On-device TTS reads "Turn left in 200m". Hinglish support. Supplements visual map. `useVoiceInput` hook. |
| S2.11 | Surge heatmap on earnings | delivery-app, earnings tab | `apps/delivery-app/src/screens/earnings/EarningsScreen.tsx` | Bar chart + city heatmap: "Sector 14 — 2.5× surge now". Tappable → navigation target. |
| S2.12 | Fuel/break smart suggestions | delivery-app, schedule + earnings | `apps/delivery-app/src/screens/schedule/ScheduleScreen.tsx` | "Online 6h: nearest fuel station 2 min away". "15 min rest improves acceptance by 12%." |
| S2.13 | Crash detection + auto-emergency | delivery-app, navigation | `packages/ui/src/components/WSafetyOverlay.tsx` | Accelerometer fall detection. "Are you OK?" 15s countdown. Auto-dial emergency + share GPS. New `WSafetyOverlay` component. |
| S2.14 | Rider earnings transparency & heatmap | delivery-app, earnings tab | `apps/delivery-app/src/screens/earnings/EarningsScreen.tsx` | Add bar chart: delivery fee, tip, surge, platform fee. Use `react-native-svg` or canvas. |
| S2.15 | Last-order-near-home suggestion | delivery-app, home screen | `apps/delivery-app/src/screens/home/HomeScreen.tsx` | Banner card: "You ended near Sector 14 yesterday." + "Go Online There" button. |
| S2.16 | Fatigue management + smart break | delivery-app, shift scheduler | `apps/delivery-app/src/screens/schedule/ScheduleScreen.tsx` | Warning banner when >10h driving. Smart break suggestion: "15 min rest improves acceptance by 12%." Crescent moon icon. |
| S2.17 | Fleet Ops Console (Eagle Eye Pro) | admin-app, fleet ops | `apps/admin-app/src/screens/fleet/FleetOpsScreen.tsx` | Live map with H3 hex overlay. Rider markers. Surge zones in amber/red polygon fill. |
| S2.18 | Rider KYC stepper | rider-onboarding-app, KYC flow | `apps/rider-onboarding-app/src/screens/kyc/KycFlowScreen.tsx` | Step progress indicator. Spring fill animation between steps. Face guide overlay with green/red border for liveness. |
| S2.19 | Team scheduling drag-and-drop | manager-app, schedule | `apps/manager-app/src/screens/schedule/ScheduleScreen.tsx` | Drag-to-assign shift blocks. Spring-animated reorder. Haptic on drop. |
| S2.20 | Settlement timeline component | partner-app, supplier-app | `packages/ui/src/components/WTimeline.tsx` | New shared component. Horizontal timeline bar: pending→processing→settled. Reused by partner-app and supplier-app. |
| S2.21 | AI-assisted reply cards | support-agent-app, reply composer | `apps/support-agent-app/src/screens/ticket/TicketReplyComposer.tsx` | "Suggest Reply" button generates 3 options via AI Gateway (Phase 2.5). Sparkle icon prefix. |
| S2.22 | Ticket AI summary header | support-agent-app, ticket view | `apps/support-agent-app/src/screens/ticket/TicketDetailScreen.tsx` | AI-generated summary of ticket context above chat history. Label: "AI summary". |
| S2.23 | Ops app dark mode defaults | admin-app, manager-app | `apps/admin-app/src/App.tsx`, `apps/manager-app/src/App.tsx` | Same as S1.8 pattern for remaining ops apps. |

---

## Stage 2.5 — AI Foundation (Phase 2.5 in PRD)

**Prerequisites for Stage 3 & 4 AI features.** Build the shared infrastructure before adding AI surfaces.

| # | What | Where | File(s) | Diff |
|---|------|-------|---------|------|
| A1 | AI Gateway Service | backend | `services/ai-gateway/` (new service) | Centralized LLM access: model routing, caching, fallback chain, cost tracking. Consumed by all AI surfaces. |
| A2 | AI Reorder button | buyer-app, order history | `apps/buyer-mobile/src/screens/OrdersScreen.tsx` | Single LLM call converts last order to cart. "Reorder" button on each past order card. |
| A3 | Semantic search RRF fusion | buyer-app, search | `services/search/` (existing) | Add Qwen2 embeddings → Typesense. RRF merge with lexical results. 3-bucket display. |
| A4 | Add `WAIBadge` component | shared | `packages/ui/src/components/WAIBadge.tsx` | Sparkle icon + "AI suggested" micro-label. Used by buyer-app (AI shopping assistant), support-agent-app (AI replies), partner-app (AI enrichment). |
| A5 | Add `useVoiceInput` hook | shared (hooks) | `packages/ui/src/hooks/useVoiceInput.ts` | On-device TTS readback + voice command via expo-speech. No cloud dependency. Used by picker (scan confirm), kitchen (order readback), delivery (TTS navigation). |
| A6 | Add `WVoiceControl` component | shared | `packages/ui/src/components/WVoiceControl.tsx` | Voice toggle button + state indicator: listening/processing/idle. Microphone icon with pulse animation during listening. |

---

## Stage 3 — Scale (Round 5)

**Monetization + platform growth.**

| # | What | Where | File(s) | Diff |
|---|------|-------|---------|------|
| S3.1 | Sponsored search cards | buyer-app, search results | `apps/buyer-mobile/src/screens/SearchScreen.tsx + src/components/ProductTile.tsx` | Add `WBadge variant="ad"` (teal, subtle) on sponsored items. Position 2 and 5 in results. |
| S3.2 | Cart injection ads | buyer-app, cart | `apps/buyer-mobile/src/screens/CartScreen.tsx` | Brand shelf card below cart total: "Add from [Brand]" with 3 product thumbs. |
| S3.3 | Dynamic pricing transparency tooltip | buyer-app, checkout | `apps/buyer-mobile/src/screens/CheckoutScreen.tsx` | When ML adjusts delivery fee: show "₹5 fee: 2× surge (high demand)" with ℹ tooltip. |
| S3.4 | ML reorder badge | supplier-app, inventory list | `apps/supplier-app/src/screens/inventory/InventoryListScreen.tsx` | Badge: "Reorder recommended (confidence: 85%)" on items below forecast threshold. |
| S3.5 | Dark store shelf B2B mirroring | supplier-app, inventory | `apps/supplier-app/src/screens/inventory/ShelfMirrorView.tsx` | Render store shelves as stock heatmap grid: green→amber→red. Real-time via WebSocket. Shows supplier where products sit IRL. |
| S3.6 | AI enrichment suggestions | partner-app, catalog editor | `apps/partner-app/src/screens/catalog/ProductEditorScreen.tsx` | "Generate description" button → AI Gateway → fills description field. Sparkle icon on button. |
| S3.7 | Fraud risk gauge | admin-app, fraud console | `apps/admin-app/src/screens/fraud/FraudConsoleScreen.tsx` | Radial progress gauge: green→amber→red. Risk score 0-100. |

---

## Stage 4 — Next Gen (Round 7)

**AI-native + new verticals.**

| # | What | Where | File(s) | Diff |
|---|------|-------|---------|------|
| S4.1 | AI Shopping Assistant FAB | buyer-app, home screen | `apps/buyer-mobile/src/screens/HomeScreen.tsx` | Persistent FAB bottom-right. Opens chat sliding sheet. Multi-prompt state graph (ADR-021). |
| S4.2 | 3D product viewing for premium items | buyer-app, PDP | `apps/buyer-mobile/src/screens/ProductDetailScreen.tsx` | `react-native-3d-model-view` or WebGL canvas. Swipe to rotate. Future: AR "View in kitchen". For premium/gourmet category only. |
| S4.3 | AI confidence badges | picker-packer-app, substitution V2 | `apps/picker-packer-app/src/components/substitution/SubstitutionCard.tsx` | Badge: "90% match". ML reasoning layer on substitution acceptance data. |
| S4.4 | Hands-free mode | picker-packer-app, all screens | `apps/picker-packer-app/src/hooks/useHandsFreeMode.ts` | Toggle: full-screen barcode POV, voice commands ("next item", "skip"), voice confirm. Chest-mount/headset layout. |
| S4.5 | 4-level KDS urgency + expedite flash | kitchen-app, order queue | `apps/kitchen-app/src/screens/orders/OrderQueueScreen.tsx` | Green→amber→red→flash red (2× SLA). "EXPEDITE" banner + alert sound + 1Hz pulse. Manager override button. Burn-in protection: shift elements every 30s. |
| S4.6 | KDS voice readback | kitchen-app, order queue | `apps/kitchen-app/src/screens/orders/OrderQueueScreen.tsx` | TTS announces new orders: "2 × Butter Chicken, 1 × Naan — due 12 min". Configurable: always-on or rush-hours only. `useVoiceInput` hook. |
| S4.7 | KDS multi-order batching | kitchen-app, station view | `apps/kitchen-app/src/screens/orders/StationView.tsx` | "Cook 2×" button when 2+ orders share item. Batch timer. Routing: prep→cook→plate with per-station progress bars. |
| S4.8 | KDS allergen & dietary icons | kitchen-app, each line item | `apps/kitchen-app/src/components/orders/LineItem.tsx` | Icons: 🥜nuts, 🥛dairy, 🌾gluten, 🥬vegan, 🥩non-veg. Uses existing color/status tokens for veg (green)/non-veg (red). |
| S4.9 | KDS video recipe integration | kitchen-app, station view | `apps/kitchen-app/src/screens/orders/StationView.tsx` | QR code on new/changed items → 15-30s recipe video. Scrollable step cards fallback. For micro-kitchen rotating menus. |
| S4.10 | Liquid glass hero for PDP | buyer-app, product detail | `apps/buyer-mobile/src/screens/ProductDetailScreen.tsx` | Optional visual treatment: SVG `feDisplacementMap` on hero image. Spring on scroll/tilt. |
| S4.11 | Agentic experiment dashboard | admin-app, analytics | `apps/admin-app/src/screens/analytics/ExperimentDashboard.tsx` | 7-agent pipeline status cards. Experiment variant list with significance badges. |

---

## Design System Doc Updates (UI_UX_SYSTEM.md)

| # | Section | Change |
|---|---------|--------|
| D1 | §Motion & Feedback | Add `motion/elevation/*`, `motion/drawer/*`, `motion/list/*`, `motion/attention/*` token table |
| D2 | §Motion & Feedback | Add shadow/elevation token table: `shadow/sm`, `shadow/md`, `shadow/lg`, `shadow/xl` |
| D3 | §Component Philosophy | Add `WButton variant="loading"` to shared component list |
| D4 | §Component Philosophy | Add `WAIBadge` to shared component list (sparkle + "AI suggested") |
| D5 | §Component Philosophy | Add `WBentoGrid` to shared component list (modular dashboard tiles) |
| D6 | §Component Philosophy | Add `WTimeline` to shared component list (settlement/order status timeline) |
| D7 | §Component Philosophy | Add `WVoiceControl` to shared component list (voice toggle + state indicator) |
| D8 | §Component Philosophy | Add `WSafetyOverlay` to shared component list (crash detection → emergency) |
| D9 | §Component Philosophy | Add `WStreakBar`, `WGamificationBadge`, `WLeaderboardRow` to shared component list |
| D10 | §Color Tokens | Add `color/safety/emergency` (#FF073A), `color/cold-chain` (#00B4D8), `color/gamification/gold/silver/bronze` |
| D11 | §Spacing Tokens | Add `spacing/thumb-zone` — bottom 1/3 viewport constraint for mobile ops apps |
| D12 | §Hooks | Add `useVoiceInput` hook spec (TTS + voice command, on-device, no cloud) |
| D13 | §Single-Accent Rule | Add AI transparency colors: sparkle accent for AI-generated content labels |
| D14 | §Accessibility | Add elderly mode / simplified mode token section |
| D15 | §LEE Matrix | Add missing component loading variants (`WButton`, `WBadge` skeleton variants) |
| D16 | §Dark Mode | Add "Dark mode default by app" table (delivery, picker, kitchen, admin, manager default to dark) |

---

## Dependency Map

```
Stage 1 ───────────────────────────────────────────────┐
  ├─ S1.1–S1.5 (buyer-mobile UX changes)               │
  ├─ S1.6–S1.9 (delivery-app: ergonomic + safety)    │
  ├─ S1.10 (delivery/picker dark mode)               │
  ├─ S1.11–S1.12 (picker-app: short pick + voice)    │
  ├─ S1.13 (reduced-motion hook)                     │
  ├─ S1.14 (WButton loading variant)                 │
  └─ S1.15 (WSkeleton pill variant)                  │
                                                      ▼
Stage 2 ───────────────────────────────────────────────┐
  ├─ S2.1–S2.3 (buyer-app: contextual + gamification) │
  ├─ S2.4–S2.5 (substitution + after-checkout)       │
  ├─ S2.6 (bento grid dashboards)                    │ ← depends on S1.13 (reduced motion)
  ├─ S2.7–S2.9 (picker-app: routing, cold chain, leaderboard) │
  ├─ S2.10–S2.16 (delivery-app: voice, surge, safety, fatigue) │ ← depends on A5 (useVoiceInput)
  ├─ S2.17–S2.23 (admin, KYC, manager, support AI)   │
                                                      ▼
Stage 2.5 (AI Foundation) ───────────────────────────┐
  ├─ A1 (AI Gateway Service)                        │ ← prerequisite for S2.4, S2.21, S2.22, S3.6, S4.1
  ├─ A2 (AI Reorder button)                         │
  ├─ A3 (Semantic search RRF)                        │
  ├─ A4 (WAIBadge component)                        │
  ├─ A5 (useVoiceInput hook)                        │ ← prerequisite for S2.10, S4.6, P.1
  └─ A6 (WVoiceControl component)                   │
                                                      ▼
Stage 3 ───────────────────────────────────────────────┐
  ├─ S3.1–S3.3 (buyer-app ads + pricing transparency) │ ← depends on A1
  ├─ S3.4–S3.5 (supplier-app: ML reorder + shelf)    │
  ├─ S3.6 (partner-app AI enrichment)                 │ ← depends on A1
  └─ S3.7 (fraud gauge)                               │
                                                      ▼
Stage 4 ───────────────────────────────────────────────┐
  ├─ S4.1–S4.2 (AI Shopping Assistant + 3D PDP)      │ ← depends on A1 + A4
  ├─ S4.3–S4.4 (picker ML substitution + hands-free) │
  ├─ S4.5–S4.9 (kitchen-app: KDS full feature set)   │ ← depends on A5 (voice)
  ├─ S4.10 (Liquid glass PDP — optional)              │
  └─ S4.11 (Agentic experiment dashboard)             │
```

## Quick Wins (Ordered by Effort/Impact)

| # | Item | Effort | Impact | Stage |
|---|------|--------|--------|-------|
| 1 | S1.1 — ETA fallback and stale-data validation | 0.5 dev-day | Buyer trust and ETA accuracy | 1 |
| 2 | S1.6 — One-handed operation zone | 1 dev-day | Rider safety + efficiency | 1 |
| 3 | S1.2 — Reorder safety + saved-defaults validation | 1 dev-day | Repeat-order reliability; Smart Buy remains gated on policy and idempotency | 1 |
| 4 | S1.10 — Dark mode defaults for ops | 0.5 dev-day per app | Ops experience | 1 |
| 5 | S1.11 — Short pick flow | 2 dev-days | Picker productivity | 1 |
| 6 | S1.3 — Checkout journey E2E and recovery validation | 1 dev-day | Payment reliability and conversion protection | 1 |
| 7 | D1–D2 — Elevation + motion tokens | 1 dev-day | Foundation for all stages | 1 |
| 8 | S1.12 — Voice confirm on scan | 1 dev-day | Pick accuracy | 1 |
| 9 | S2.1 — Hyper-contextual home chips | 2 dev-days | AI perception, engagement | 2 |
| 10 | S2.3 — Streak & tiered loyalty | 3 dev-days | Buyer retention | 2 |
| 11 | S2.6 — Bento grid dashboards | 3 dev-days per app | Partner/manager CX | 2 |
| 12 | S1.8 — DND while delivering | 1 dev-day | Rider safety | 1 |
| 13 | S2.16 — Fatigue + break suggestions | 2 dev-days | Rider retention | 2 |
| 14 | A5 — useVoiceInput hook | 2 dev-days | Prerequisite for voice in 3 apps | 2.5 |
| 15 | A1 — AI Gateway Service | 1 sprint | Prerequisite for all AI features | 2.5 |
