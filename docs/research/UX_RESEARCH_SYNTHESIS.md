# UX Research Synthesis — App-by-App Recommendations

**Last Updated:** 2026-07-19 **Date:** 2026-07-19  **Sources:** RESEARCH_FINDINGS_2026-07-17, RESEARCH_FINDINGS_2026-07-18, ECOSYSTEM_ANALYSIS_2026-07-19, UI_UX_SYSTEM.md, PRD.md, 11 app docs, WEB (q-commerce/delivery/warehouse/KDS trend searches 2026-07-19)

---

## How to Read This

Each section lists **design changes** organized by the app's build phase (from PRD.md). Every recommendation:
- Names the **screen or component** in the existing codebase
- Cites the **research source**
- Proposes a concrete **token, component, or pattern** to add/change

---

## 1. buyer-app

### Stage 1 — MVP (Current)

| # | Screen / Component | Research Insight | Recommendation | Source |
|---|-------------------|------------------|----------------|--------|
| 1.1 | Home screen catalog | 70% of q-commerce orders are reorders — 2026 trend: reorder-first is table stakes, smart buy buttons emerging | **Reorder-first layout** — show "Your Last Order" hero card above catalog. Single-tap re-adds all items. Below it, floating **Smart Buy Button** one-tap orders with saved defaults (address, payment, no subs) — reduces cart→checkout from 3 steps to 0. | Research Findings §39 (Zepto repeats), WEB §B.1 (2026 q-commerce trends) |
| 1.2 | Product Detail Page (PDP) | Users overwhelmed by choices → calm interfaces | **Progressive disclosure** — show price, add-to-cart, and rating only. "Show details" expands description, expiry, origin. | RESEARCH_2026-07-18 §1 (Calm Interfaces) |
| 1.3 | Cart → Checkout flow | Blinkit "Arriving Soon" psychological UX hack at 100m | **One-screen checkout** — address, payment, submit on single scrollable sheet. No multi-step wizard. | Research Findings §12 (Blinkit UX hack) |
| 1.4 | Delivery ETA display | Govt banned "10 min" claims (Jan 2026) | **Show range** ("8–12 min") instead of "10 min". Internally target p95 < 10 min. | Research Findings §13 (India regulatory) |
| 1.5 | Cart add animation | Per-action color micro-animations (X/Twitter pattern) | **Item added** → row highlight pulse + haptic impact(light) + teal burst at + icon. | RESEARCH_2026-07-18 §4 (X patterns), UI_UX_SYSTEM §Micro-interaction catalog |
| 1.6 | Order tracking screen | Live rider location via Firestore | **ETA capsule** at top: "Rider is 3 min away". Static text after 100m (per Blinkit jitter hack). | Research Findings §12 |
| 1.7 | Search bar | Zepto Llama 3-8B + KNN search | **Semantic search results** with 3 buckets: Top results, Similar, More-to-explore. Add AI search icon treatment. | Research Findings §12 (Zepto Search) |
| 1.8 | App-wide | `prefers-reduced-motion` enforcement | **Add system-level check** in `useReducedMotion` hook. Already spec'd but not enforced in code. | UI_UX_SYSTEM §Reduced Motion Compliance |

### Stage 2 — Growth

| # | Screen / Component | Recommendation | Phase | Trend Source |
|---|-------------------|----------------|-------|-------------|
| 2.1 | Home screen | **Hyper-contextual smart chips row** — time-of-day: morning→breakfast, afternoon→lunch combos, evening→snacks. Weekend vs weekday layout. Monsoon→rainy-day essentials. Chips: "Reorder", "Last Ordered", "Today's Weather Picks". | Stage 2 | WEB §B.4 (hyper-contextual UI 2026), §2.1 original |
| 2.2 | Home screen | **Order Challenges card** — "Order before 10 AM for ₹20 cashback", "Free delivery on next 3 orders". Gamified retention exploiting 70% reorder rate. | Stage 2 | WEB §B.6 (streak/gamification trend) |
| 2.3 | Checkout | **Smart substitution approval** — 1-tap accept/reject per substitution inline in checkout | Stage 2 | Original |
| 2.4 | Post-delivery | **Add After Checkout** (5-min window) — floating FAB on tracking screen, slidesheet picker | Stage 2 | Original |
| 2.5 | Product cards | **Bento grid progressive loading** — replace skeleton shimmer with tile-based reveal | Stage 2 | RESEARCH_2026-07-18 §Quick Wins |
| 2.6 | Profile / Home | **Streak & Tiered Loyalty** — top-of-home streak bar: "🔥 7-day streak — ₹50 bonus tomorrow". Tier badges (Bronze→Silver→Gold) with progress ring. 70% reorder users → ideal for retention mechanics. | Stage 2 | WEB §B.2 (q-commerce loyalty UX 2026) |
| 2.7 | App-wide typography | **Liquid glass hero** for PDP images — SVG `feDisplacementMap` bend on tilt/scroll | Stage 2 optional | Original |

### Stage 3 — Monetization

| # | Screen / Component | Recommendation | Phase | Trend Source |
|---|-------------------|----------------|-------|-------------|
| 3.1 | Search results | **Sponsored product cards** — subtle "Ad" badge (teal-on-white, meets single-accent rule) | Stage 3 | Original |
| 3.2 | Cart | **Cart injection ads** — brand shelf below cart total before checkout | Stage 3 | Original |
| 3.3 | Checkout | **Dynamic pricing transparency tooltip** — when ML adjusts delivery fee: "₹5 fee: 2× surge (high demand in your area near Sector 14)" with ℹ tooltip. Radical transparency builds trust. | Stage 3 | WEB §B.5 (2026 pricing transparency trend) |
| 3.4 | Checkout | **BNPL/Pay Later** option below payment methods for orders >₹499 | Stage 4 (Phase 4) | Original |

### Stage 4 — AI-Native

| # | Screen / Component | Recommendation | Phase | Trend Source |
|---|-------------------|----------------|-------|-------------|
| 4.1 | Home screen | **AI Shopping Assistant** — persistent FAB, opens chat sliding sheet. "What do you need?" | Phase 5 | Original |
| 4.2 | AI chat | **Transparent AI labeling** — sparkle icon + "AI suggests" prefix on AI-generated recommendations | Phase 5 (new pattern needed) | Original |
| 4.3 | PDP | **3D Product Viewing** for premium/gourmet items — `react-native-3d-model-view` or WebGL canvas. Swipe to rotate. Future: AR "View in kitchen" overlay for home/small appliances. | Phase 5 | WEB §B.3 (2026 3D/AR commerce trend) |
| 4.4 | Search | **Voice search** — on-device Whisper, Hinglish support. Microphone icon pulses during recording | Phase 5 (deferred) | Original |

---

## 2. delivery-app

### Stage 1 — MVP

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 5.1 | App-wide layout | 2026 rider apps adopt one-handed ergonomic zone (bottom 1/3) + safety-first patterns | **One-handed operation zone** — all interactive elements in bottom 1/3 of screen. Header area display-only. Tap targets minimum 48dp. Primary CTA always thumb-reachable. | WEB §D.1 (rider app trends 2026) |
| 5.2 | Dispatch offer card | Micro-map on dispatch card reduces decline rate on long routes (rider previews distance before accept) | **Navigation micro-map + urgency border** — 2"×2" mini tile map on dispatch card (store→delivery line). Border: amber if 6+ min, red if <3 min. Uses existing `color/status/*` tokens. | WEB §D.7 (rider UI research) + original S1.6 |
| 5.3 | Navigation screen | Dark mode default for night driving | **Dark mode default** — `[data-theme="dark"]` on first launch. Rider is always driving at night | Original |
| 5.4 | Navigation (background) | Do-not-disturb while riding is 2026 industry standard for courier safety | **DND while delivering** — auto-reply to dispatch offers when speed > 5 km/h on route: "Rider delivering — ETA 4 min." Location-triggered, not manual toggle. | WEB §D.4 (rider safety 2026) |
| 5.5 | Earnings tab | Compact density for data-dense screens | **Compact density mode** — density/compact for earnings list, stats grid | Original |
| 5.6 | App-wide | Proximity hover previews action target | **Proximity hover on dispatch buttons** — button previews destination store before accept | Original |
| 5.7 | Arriving ETA | "Arriving Soon" at 100m eliminates GPS jitter anxiety | **"Arriving Soon" at 100m** — countdown swaps to static text (Blinkit pattern) | Original |

### Stage 2 — Growth

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 6.1 | Navigation | Voice-first turn-by-turn is becoming standard in 2026 delivery apps — reduces visual distraction | **Voice-first TTS navigation** — on-device TTS (expo-speech) reads turns. No speaker needed. Hinglish support. Supplements visual map, doesn't replace it. | WEB §D.2 (rider app design 2026) |
| 6.2 | Earnings tab | Surge heatmap spatial view increases rider supply to high-demand zones (proven 2026 pattern) | **Transparent earnings breakdown + surge heatmap** — bar chart (fee + tip + surge vs platform fee). Below it, city heatmap overlay: "Go to Sector 14 — 2.5× surge now". Tappable → sets navigation target. | WEB §D.5 (earnings gamification) + original 6.1 |
| 6.3 | Home screen | Last-order-near-home suggestion for intelligent dispatch | **Last-order-near-home suggestion** — "You ended near Sector 14 yesterday. Go online there for ₹20 bonus" | Original |
| 6.4 | Shift scheduler / Earnings | Smart fuel/break suggestions reduce rider churn (2026 trend) | **Fuel / Break smart suggestions** — "Online 6h: nearest fuel station 2 min away". "Break suggested: 15 min rest improves acceptance rate by 12%." Consumes rider behaviour ML. | WEB §D.6 (rider retention trends) |
| 6.5 | Shift scheduler | Fatigue management is regulatory baseline + 2026 safety expectation | **Fatigue management UI** — 12h cumulative driving warning with crescent-moon icon. Auto-suggest break when >10h. | Original + WEB §D.6 |
| 6.6 | Navigation (background) | Crash detection with auto-emergency is 2026 courier safety differentiator | **Crash detection + auto-emergency** — accelerometer-based fall detection (sudden deceleration + no movement 30s). "Are you OK?" dialog with 15s countdown. Auto-dial emergency contact + share GPS. | WEB §D.3 (rider safety 2026) |

---

## 3. picker-packer-app

### Stage 1 — MVP

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 7.1 | Picklist screen | Ops app — warehouse lighting, always-on | **Dark mode default** — ops app, always on in warehouse | Original |
| 7.2 | Barcode scan | Haptic confirmation is standard but 2026 adds short-pick flow to prevent 30s freeze on missing items | **Haptic feedback + short pick flow** — scan success = impact(light). Item not found → auto-capture photo → manager queue → approve skip/substitution → logged for ML training. | WEB §P.2 (picker UX 2026) + original |
| 7.3 | Packing confirm | QR handoff animation for clear state transition | **QR handoff animation** — card slide-up with spring, QR code scales in | Original |

### Stage 2 — Growth

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 8.1 | Scan overlay | Barcode+voice hybrid confirm reduces mis-picks from wrong-item-in-right-slot (2026 warehouse trend) | **Barcode/voice hybrid scan** — after barcode scan, TTS reads back "Confirm: 3 × Amul Butter". Picker confirms by voice ("Yes") or tap. Falls back to tap-only when voice unavailable. | WEB §P.1 (picker UX 2026) |
| 8.2 | Picklist | Dynamic pick path is baseline; 2026 adds real-time re-routing for congestion avoidance | **Dynamic pick path with re-routing** — flow lines overlaying aisle layout, optimized by velocity. If item skipped, auto-recalculate route. If another picker enters zone, reassign items to avoid congestion. WebSocket-driven. | WEB §P.6 (dynamic routing) + original 8.1 |
| 8.3 | Picklist | Cold chain visibility prevents temperature abuse (2026 dark store best practice) | **Cold chain highlights** — items requiring refrigeration (dairy, frozen, meat) get blue left border + ❄ icon. Pick these LAST in route to minimize out-of-refrigeration time. | WEB §P.5 (warehouse UX 2026) |
| 8.4 | Substitution dialog | 1-tap substitution with price diff, accept/reject. V1 deterministic | **1-tap substitution cards** — show alternatives with price diff, accept/reject. V1 deterministic | Original |
| 8.5 | Dashboard | Picker performance leaderboard is 2026 gamification trend for warehouse retention | **Performance leaderboard** — per-shift stats: pick rate (items/min), accuracy %, calories. Store-wide ranking: "You're #3 today — 2 more picks to pass #2." Weekly top-performer bonus badge. | WEB §P.4 (picker gamification) |
| 8.6 | Default density | Compact for warehouse ops efficiency | **Compact density** already documented (UI_UX_SYSTEM §Density Axis) | Original |

### Stage 4 — Smart Commerce

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 9.1 | Substitution dialog | ML confidence badges on substitution suggestions | **ML confidence badge** — "90% match" on substitution suggestions. Agentic layer (V2) | Original |
| 9.2 | All screens | Hands-free mode with chest-mounted scanner / headset is 2026 warehouse automation trend | **Hands-free mode** — toggle: full-screen barcode POV (camera always on), voice commands ("next item", "skip", "confirm 2"), voice confirm as default interaction. Chest-mount / headset-optimized layout. | WEB §P.3 (warehouse hands-free 2026) |

---

## 4. kitchen-app

### Stage 4 — Smart Commerce (Micro-Kitchen)

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 10.1 | Order queue | 2026 KDS systems use 4-level urgency escalation (green → amber → red → flash red expedite) | **4-level urgency + expedite flash** — green (<3 min), amber (3-7 min), red (>7 min). When order exceeds 2× SLA: red pulse at 1Hz + "EXPEDITE" banner + distinct alert sound. Kitchen manager override. Prevents forgotten orders. | WEB §K.5 (KDS urgency 2026) + original 10.1 |
| 10.2 | Order queue | Voice readback of new orders is standard KDS feature — reduces misses in noisy kitchens | **Voice readback for new orders** — TTS announces: "New order: 2 × Butter Chicken, 1 × Naan — due in 12 min." Configurable: always-on or rush-hours only. | WEB §K.1 (KDS voice 2026) |
| 10.3 | Station view | Station routing with per-station time, supports multi-order batching for identical items | **Station routing + multi-order batching** — order flows through prep→cook→plate with progress bars. "Cook 2×" button when 2+ orders share an item: "Naan × 4 (2 orders)". Batch timer instead of per-order timer. | WEB §K.2 (KDS batching) + original 10.2 |
| 10.4 | Each line item | Allergen/dietary icons on every KDS line item are 2026 regulatory best practice for Indian dietary restrictions | **Allergen & dietary icons** — 🥜 nuts, 🥛 dairy, 🌾 gluten, 🥬 vegan, 🥩 non-veg. Uses existing color/status tokens for veg (green) / non-veg (red). Critical for Indian dietary restrictions. | WEB §K.3 (KDS allergen display) |
| 10.5 | Prep timer / Station | Burn-in protection prevents OLED/image retention on displays running 24/7 | **Burn-in protection** — UI elements shift position slightly every 30s on display | Original |
| 10.6 | Station view (new) | Video recipe integration for rotating menus (micro-kitchen Stage 4) | **Video recipe integration** — QR code on new/changed menu items → 15-30s recipe video. Scrollable step cards as fallback. For micro-kitchen when menu rotates weekly. | WEB §K.4 (KDS video recipes) |
| 10.7 | All screens | High-contrast mode for kitchen glare environment | **High-contrast mode** — text/primary always neutral/50 on neutral/950. WCAG AAA minimum | Original |

---

## 5. partner-app

### Stage 1 — MVP

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 11.1 | Sales dashboard | **Bento grid** — modular tiles: revenue, orders, ratings, top products |
| 11.2 | Order queue | **Skeleton row loading** — already spec'd in UI_UX_SYSTEM LEE matrix |

### Stage 3 — Growth & Monetization

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 12.1 | Catalog management | **AI enrichment suggestions** — "Add description" prompt with AI-generated draft (Phase 2.5 AI Gateway) |
| 12.2 | Settlements | **Settlement timeline** — visual bar showing pending→processing→settled with dates |

---

## 6. manager-app

### Stage 2 — Growth

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 13.1 | Multi-store dashboard | **Bento grid** — each store as tile with live metrics, color-coded health (green/amber/red) |
| 13.2 | Team scheduling | **Drag-and-drop shift blocks** — spring-animated reorder, haptic on drop |
| 13.3 | Inventory alerts | **Urgency badges** — color/status/warning for low stock, color/status/error for out-of-stock |
| 13.4 | All screens | **Dark mode default** — manager works 24/7, often on phone at night |

---

## 7. admin-app

### Stage 2 — Growth

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 14.1 | Fleet Ops Console (Eagle Eye Pro) | **Live map with H3 hex overlay** — rider density heatmap, surge zones in amber/red |
| 14.2 | Fleet list | **Compact density** — density/compact for rider table rows |
| 14.3 | All screens | **Dark mode default** — admin ops 24/7 |

### Stage 3 — Scale

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 15.1 | Fraud console | **Risk score gauge** — radial progress: green→amber→red based on fraud probability |
| 15.2 | Dispatch overrides | **Force-assign confirmation dialog** — double-confirm with neon red (`#FF073A`) WButton glow variant |

### Stage 4 — Autonomous Commerce

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 16.1 | Analytics | **Agentic experiment dashboard** — 7-agent pipeline status, experiment variants, significance badges |

---

## 8. support-agent-app

### Stage 1 — MVP

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 17.1 | Ticket queue | **Skeleton row loading** — already spec'd in LEE matrix |
| 17.2 | Refund flow | **1-click refund button** — single confirm dialog, green burst on success |

### Stage 2.5 — AI Foundation

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 18.1 | Reply composer | **AI-assisted reply cards** — "Suggest reply" button generates 3 options from ticket context. Sparkle icon |
| 18.2 | Ticket summary | **AI summary header** — generated ticket summary above chat history. "AI-generated" label |

---

## 9. supplier-app

### Stage 3 — Growth & Monetization

| # | Screen / Component | Trend Insight | Recommendation | Source |
|---|-------------------|---------------|----------------|--------|
| 19.1 | Inventory list | ML reorder suggestions with confidence badges | **ML reorder suggestions** — badge on items below forecast threshold: "Reorder recommended (confidence: 85%)" | Original |
| 19.2 | Inventory | B2B dark store shelf mirroring is 2026 supply chain UX trend — supplier sees real shelf placement | **Dark store shelf grid with stock heatmap** — render actual store shelves as grid overlay. Green (stocked) → amber (low) → red (out). Supplier sees where their products sit IRL. WebSocket-driven live view. | WEB §S.1 (B2B shelf mirroring 2026) |
| 19.3 | Settlement tab | Settlement timeline shared component | **Settlement timeline** — same component as partner-app §12.2, shared via `@faltu/ui` | Original |

### Stage 4 — Next Gen

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 20.1 | Pricing | **Dynamic pricing suggestions** — AI suggests price adjustments based on competitor data |

---

## 10. rider-onboarding-app

### Stage 2 — Growth

| # | Screen / Component | Recommendation |
|---|-------------------|----------------|
| 21.1 | KYC flow | **Step progress indicator** — stepper with spring fill animation between steps |
| 21.2 | Document upload | **Liveness detection UI** — face guide overlay with green border on success, red on retry |
| 21.3 | Training module | **Gamified progress** — module completion badges, progress ring per section |

---

## 11. Design System Additions (UI_UX_SYSTEM.md)

These gaps were identified across all research sources and are missing from the current design system:

### Motion Tokens (Missing Entirely)

```
motion/elevation/lift     — card lifts on hover: translateY(-2px) + shadow
motion/elevation/enter    — card slides up + fade in on mount (250ms spring)
motion/elevation/exit     — card fades out + scale down (200ms ease-out)
motion/drawer/slide       — bottom sheet slide-up (400ms spring)
motion/drawer/dismiss     — bottom sheet slide-down (250ms spring)
motion/list/stagger       — staggered children enter with 50ms delay each
motion/attention/pulse    — slow pulse for attention (1s cycle, 3 iterations)
```

Source: RESEARCH_2026-07-18 §Functional Micro-interactions, Figma design kits.

### Elevation / Shadow Tokens (Missing Entirely)

```
shadow/sm     — card default: 0 1px 2px rgba(0,0,0,0.05)
shadow/md     — raised card: 0 4px 6px rgba(0,0,0,0.07)
shadow/lg     — modal/sheet: 0 10px 25px rgba(0,0,0,0.1)
shadow/xl     — toast/alert: 0 20px 40px rgba(0,0,0,0.15)
```

Source: Figma Store Management Dashboard kits, GitHub OSS (native-mate, native-shadcn).

### AI Transparency Patterns (New)

```
ai/badge/icon         — sparkle icon prefix on AI-generated content
ai/badge/label        — "AI suggested" / "AI generated" micro-label
ai/confidence/bar     — confidence indicator bar (low/medium/high)
ai/hallucination/fallback — "I couldn't find that. Try searching manually."
```

Source: EC-7 (AI hallucination guardrails), PRD §Phase 5 AI Shopping Assistant, Gopuff Go pattern.

### Elderly / Simplified Mode (New Gap)

No existing token. Recommended additions:

```
accessibility/mode/elderly  — toggles: larger text (body → 18pt), increased spacing (density/comfortable), higher contrast, simplified navigation
accessibility/mode/simple   — reduced UI elements, hide non-essential cards, single-column layout
```

Source: Research Findings §39 (retention, elderly users), accessibility gap analysis.

### Component Loading State Additions

Current LEE states are defined per app but missing **per-component** loading variants:

| Component | Loading Variant | Current Status |
|-----------|----------------|----------------|
| `WButton` | Shimmer text placeholder or skeleton inline | Missing — add `variant="loading"` with spinner |
| `WCard` | Skeleton card shape (already exists as `WSkeleton` variant) | ✅ Exists |
| `WBadge` | Skeleton pill | Missing — add `WSkeleton variant="pill"` |
| `WHeader` | No loading state needed (static shell) | N/A |
| `WAvatar` | Circle shimmer (already exists) | ✅ Exists |
| `WToast` | No loading state (transient overlay) | N/A |

Source: LEE Matrix enforcement (UI_UX_SYSTEM §LEE States) — every screen must handle all 3 states but shared components lack loading variants.

### Safety & Emergency Tokens (New)

2026 courier safety trends demand dedicated emergency visual language:

```
color/safety/emergency     — #FF073A neon red for crash/emergency states (delivery-app)
color/cold-chain           — #00B4D8 ice blue for temperature-sensitive item highlights (picker-packer-app)
color/gamification/gold    — Tier 1 loyalty/leaderboard
color/gamification/silver  — Tier 2 loyalty/leaderboard
color/gamification/bronze  — Tier 3 loyalty/leaderboard
spacing/thumb-zone         — Bottom 1/3 of viewport constraint for one-handed mobile ops apps
```

Source: WEB §Design System Gaps, WEB §D.3 (crash detection), WEB §P.5 (cold chain).

### Voice Interaction Components (New)

On-device voice pattern across 3 apps (picker, kitchen, delivery) needs shared infrastructure:

```
component/WVoiceControl   — Voice recognition toggle + state indicator (listening/processing/idle)
hook/useVoiceInput         — TTS readback + voice command on-device, no cloud dependency
```

Source: WEB §X.2 (voice pattern), WEB §P.1, §D.2, §K.1.

### Gamification Components (New)

```
component/WGamificationBadge  — Tier badge (gold/silver/bronze) for loyalty/leaderboard
component/WStreakBar          — Streak counter bar with animated fill for buyer retention
component/WLeaderboardRow     — Rank row with avatar + stats for picker/rider leaderboards
```

Source: WEB §X.4 (gamification), WEB §B.2, §P.4.

### Safety Overlay Component (New)

```
component/WSafetyOverlay  — Crash detection → "Are you OK?" dialog (15s countdown) → auto-emergency contact + GPS share
```

Source: WEB §X.3, WEB §D.3.

### Dark Mode Default for Ops Apps

Current UI_UX_SYSTEM says dark mode is "fully defined" but does not specify which apps default to dark. Recommendation:

| App | Default Mode | Rationale |
|-----|-------------|-----------|
| delivery-app | Dark | Rider drives at night, glare reduction |
| picker-packer-app | Dark | Warehouse lighting, 24/7 operation |
| kitchen-app | Dark | Kitchen display, glare from hot surfaces |
| admin-app | Dark | 24/7 ops center |
| manager-app | Dark | After-hours management |
| buyer-app | System (light/dark follow OS) | Consumer preference |
| partner-app | System | Mixed use |
| support-agent-app | System | Office environment |
| supplier-app | System | Mixed use |

---

## Cross-App Pattern Library Recommendations

| Pattern | Apps | Stage | Token/Component |
|---------|------|-------|-----------------|
| **Urgency color on timers** | delivery, picker, kitchen, admin | 1 | Use existing `color/status/*` tokens |
| **Bento grid dashboard** | partner, manager, admin, supplier | 2 | New `WBentoGrid` component in `@faltu/ui` |
| **AI disclosure badge** | buyer, support-agent, partner | 2.5 | New `WAIBadge` component with sparkle icon |
| **Settlement timeline** | partner, supplier, delivery | 2 | New `WTimeline` component (reused) |
| **One-handed ergonomic zone** | delivery, picker (mobile ops) | 1 | Layout constraint: bottom 1/3 thumb zone, 48dp min targets |
| **Voice interaction pattern** | picker, kitchen, delivery | 2 | New `useVoiceInput` hook + `WVoiceControl` component (TTS readback + voice command, on-device) |
| **Gamification engine** | buyer, delivery, picker | 2+ | New `WStreakBar`, `WGamificationBadge`, `WLeaderboardRow` components |
| **Safety incident overlay** | delivery, picker | 2 | New `WSafetyOverlay` component (crash detection → "Are you OK?" → emergency) |
| **Spring physics on all interactions** | ALL | 1 | Already spec'd — enforce via linter |
| **Compact density for data screens** | delivery, picker, admin | 1 | Already spec'd — add to each app's default |
