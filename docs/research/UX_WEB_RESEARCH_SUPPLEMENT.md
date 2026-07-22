# UX Web Research Supplement — Fresh Findings (2026-07-19)

**Last Updated:** 2026-07-19

**Sources:** 4 targeted web searches for q-commerce buyer, delivery rider, warehouse picker, and KDS UI trends (2026)

**Purpose:** Captures patterns from latest internet research that are **not yet addressed** in UX_RESEARCH_SYNTHESIS.md or UX_ACTION_PLAN.md.

---

## 1. buyer-app — New Findings

| # | Pattern | Screen | Gap vs Existing Docs | Recommendation |
|---|---------|--------|---------------------|----------------|
| B.1 | **Smart Buy Button** | Home / PDP | Synthesis has "reorder-first" and smart chips but no one-tap smart checkout button | Add floating "Smart Buy" button below product cards: one tap orders with saved defaults (address, payment, substitution preference). Reduces cart→checkout from 3 steps to 0. |
| B.2 | **Streak & Tiered Loyalty** | Home / Profile | No gamification beyond basic rewards in existing docs | Add top-of-home streak bar: "🔥 7-day streak — ₹50 bonus tomorrow". Tier badges (Bronze→Silver→Gold) with progress ring. Reorder users 70% frequent → ideal for retention mechanics. |
| B.3 | **3D Product Viewing** | PDP | No mention of 3D or AR | For premium/gourmet items: `react-native-3d-model-view` or WebGL canvas. Swipe to rotate. "View in kitchen" AR overlay for home decor / small appliances (future). |
| B.4 | **Hyper-Contextual Home** | Home | Smart chips row (S2.1) mentions weather picks but not full contextualization | Time-of-day hero: morning→breakfast suggestions, afternoon→lunch combos, evening→snacks/dinner kits. Weekend vs weekday layout variant. Monsoon→rainy-day essentials. |
| B.5 | **Dynamic Pricing Transparency** | Checkout | No mention of explaining surge/pricing to buyer | When ML dynamic pricing adjusts (Stage 3): show "₹5 delivery fee: 2× surge (high demand in your area)" with info tooltip. Radical transparency builds trust. |
| B.6 | **Order Challenges** | Home / Orders | No gamification beyond basics | "Order before 10 AM for ₹20 cashback" — time-bound challenges appear as card on home screen. "Free delivery on next 3 orders". Consumed from campaign service. |

---

## 2. delivery-app — New Findings

| # | Pattern | Screen | Gap vs Existing Docs | Recommendation |
|---|---------|--------|---------------------|----------------|
| D.1 | **One-Handed Operation Zone** | All screens | Existing urgency colors (S1.6) but no ergonomic layout spec | Restrict all interactive elements to bottom 1/3 of screen. Tap targets minimum 48dp (exceeding 44dp minimum). Primary CTA always thumb-reachable. Header info-only (glanceable). |
| D.2 | **Voice-First Turn-by-Turn** | Navigation | Existing Blinkit "Arriving Soon" hack (S1.7) but no voice | On-device TTS (expo-speech or on-device Whisper) reads: "Turn left in 200 meters." No speaker needed — phone speaker or Bluetooth earpiece. Hinglish support. |
| D.3 | **Crash Detection + Auto-Emergency** | Navigation / Background | No safety features in existing docs | Accelerometer-based fall detection (sudden deceleration + no movement 30s). Auto-dial emergency contact + share GPS. "Are you OK?" dialog with 15s countdown before alert. |
| D.4 | **Do-Not-Disturb While Driving** | Navigation | No driver safety focus | Auto-reply to dispatch offers while riding: "Rider is delivering — ETA 4 min." Location-triggered: DND activates when speed > 5 km/h mapped to delivery route. |
| D.5 | **Surge Heatmap on Earnings** | Earnings tab | S2.6 has bar chart for earnings breakdown but no spatial view | Add heatmap overlay showing surge zones in city. "Go to Sector 14 — 2.5× surge right now". Tappable → sets navigation target. Increases rider supply to high-demand zones. |
| D.6 | **Fuel / Break Smart Suggestions** | Earnings / Schedule | Fatigue management (S2.8) warns but doesn't suggest | "You've been online 6h — nearest fuel station: Shell Sector 14 (2 min detour)". "Break suggested: 15 min rest improves acceptance rate by 12%." ML from rider behaviour data. |
| D.7 | **Navigation Micro-Map on Dispatch Card** | Dispatch offer | S1.6 urgency border but no route preview | Show mini tile map (2" × 2") on dispatch card: store location → delivery address. Rider previews route distance before accepting. Reduces decline rate on long routes. |

---

## 3. picker-packer-app — New Findings

| # | Pattern | Screen | Gap vs Existing Docs | Recommendation |
|---|---------|--------|---------------------|----------------|
| P.1 | **Barcode/Voice Hybrid Scan** | Scan overlay | S1.9 haptic feedback on scan but no voice | After barcode scan, TTS reads back: "Confirm: 3 × Amul Butter". Picker says "Yes" / voice confirmation or taps. Reduces mis-picks from scanning wrong item in right slot. |
| P.2 | **Short Pick Flow** | Picklist | S1.9 + 7.1–7.3 cover basic scan/pack but no item-not-found flow | Item-not-found → auto-capture photo → show to manager in queue → manager approves skip or substitution → logged for ML training. Prevent 30s freeze on missing item. |
| P.3 | **Hands-Free Mode** | All screens | No mention in existing docs | Toggle in settings: voice commands ("next item", "skip", "confirm 2"). Full-screen barcode POV (camera always on). Chest-mount / headset-optimized layout. |
| P.4 | **Performance Leaderboard** | Dashboard | No gamification for pickers | Per-shift stats: pick rate (items/min), accuracy %, calories burned. Store-wide leaderboard. "You're #3 today — 2 more picks to pass #2." Weekly top-performer bonus badge. |
| P.5 | **Cold Chain Highlights** | Picklist | No temperature awareness | Items requiring cold chain (dairy, frozen, meat) highlighted with blue left border + ❄ icon. Pick these LAST in route to minimize time out of refrigeration. |
| P.6 | **Dynamic Pick Path with Re-Routing** | Picklist | S2.5 has static flow lines but no real-time re-route | If picker skips an item (short pick), auto-recalculate remaining route. If another picker enters same zone, reassign items to avoid congestion. Real-time via WebSocket. |

---

## 4. kitchen-app — New Findings

| # | Pattern | Screen | Gap vs Existing Docs | Recommendation |
|---|---------|--------|---------------------|----------------|
| K.1 | **Voice Readback for New Orders** | Order queue | S4.3 urgency colors but no audio alert | TTS announces: "New order: 2 × Butter Chicken, 1 × Naan — due in 12 min." Configurable: always-on or only during rush hours. Reduces missed orders in noisy kitchen. |
| K.2 | **Multi-Order Batching** | Station view | No batch cooking UI | "Cook 2×" button when 2+ orders have same item. Batched quantity shown: "Naan × 4 (2 orders)". Timer shows per-batch not per-order. Saves prep time in high-volume kitchens. |
| K.3 | **Allergen & Dietary Icons** | Each line item | No allergen/dietary visibility on KDS | Icons on every line item: 🥜 (nuts), 🥛 (dairy), 🌾 (gluten), 🥬 (vegan), 🥩 (non-veg) — using the existing color/status tokens for veg/non-veg. Critical for Indian dietary restrictions. |
| K.4 | **Video Recipe Integration** | Station view (new) | No video/instruction support | QR code on new/changed menu items → opens short (15-30s) recipe video. "New item: Miso Ramen — tap for recipe." Scrollable step cards as fallback. For Stage 4 micro-kitchen when menu rotates. |
| K.5 | **Expedite / Double-Urgency Flash** | Order queue | S4.3 has green→amber→red but no escalation beyond red | When order exceeds red threshold (double the SLA): red background pulse at 1Hz + "EXPEDITE" banner + distinct alert sound. Kitchen manager override button. Prevents 15-min-old forgotten orders. |

---

## 5. supplier-app — New Findings

| # | Pattern | Screen | Gap vs Existing Docs | Recommendation |
|---|---------|--------|---------------------|----------------|
| S.1 | **Dark Store Shelf B2B Mirroring** | Inventory | No real-time shelf visualization | Render a grid view of actual dark store shelves with stock heatmap: green (well-stocked) → amber (low) → red (out). Supplier sees where their products sit IRL. WebSocket-driven. Stage 3. |

---

## 6. Cross-App — New Findings

| # | Pattern | Apps | Recommendation |
|---|---------|------|----------------|
| X.1 | **One-Handed Zone Design System Rule** | delivery-app, picker-packer-app (all Expo/RN mobile) | Add design system constraint: "All interactive elements in mobile ops apps must be within thumb zone (bottom 1/3 of screen). Header area is display-only." Enforce in code review. |
| X.2 | **Voice Interaction Pattern** | picker-packer-app, kitchen-app, delivery-app | Add `useVoiceInput` hook to shared hooks: TTS readback + voice command (on-device, no cloud). Picker confirms scan by voice, KDS announces orders by voice, rider gets turn-by-turn. |
| X.3 | **Crash/Safety Pattern** | delivery-app, picker-packer-app | Add safety incident reporting component: accelerometer-triggered fallback, emergency contact, auto-pause earnings timer. Shared via `packages/ui/src/components/WSafetyOverlay.tsx`. |
| X.4 | **Gamification Engine** | buyer-app, delivery-app, picker-packer-app | Leaderboard (picker, rider), streak (buyer), tiered loyalty (buyer). Shared via `packages/ui/src/components/WGamificationBadge.tsx`, `WStreakBar.tsx`, `WLeaderboardRow.tsx`. Stage 2+. |

---

## Design System Gaps (New, Not in Previous Synthesis)

| Token | Purpose | Apps |
|-------|---------|------|
| `color/safety/emergency` | #FF073A neon red for crash/emergency states | delivery-app |
| `color/cold-chain` | #00B4D8 ice blue for temperature-sensitive highlight | picker-packer-app |
| `color/gamification/gold/silver/bronze` | Tier colors for loyalty/leaderboard | buyer, delivery, picker |
| `spacing/thumb-zone` | Bottom 1/3 of viewport constraint value | delivery, picker (mobile ops) |
| `component/WGamificationBadge` | Tier badge component | buyer, delivery, picker |
| `component/WStreakBar` | Streak counter bar | buyer |
| `component/WLeaderboardRow` | Rank row with avatar + stats | delivery, picker |
| `component/WVoiceControl` | Voice recognition toggle + state indicator | picker, kitchen, delivery |
| `component/WSafetyOverlay` | Crash detection → "Are you OK?" → emergency | delivery, picker |

---

## Summary: What's New vs Previous Synthesis

| Document | Covers |
|----------|--------|
| UX_RESEARCH_SYNTHESIS.md | 75+ recommendations organized by app + phase, design system gaps (motion, elevation, AI patterns, LEE). Primarily from competitor analysis, PRD, and existing design system audit. |
| UX_ACTION_PLAN.md | 40+ concrete diffs organized by build stage, dependency map, quick-win priority. Same source base. |
| **UX_WEB_RESEARCH_SUPPLEMENT.md (this doc)** | **32 new findings** from 4 internet searches: ergonomic one-handed zone, voice/TTS across 3 apps, crash detection, smart buy button, gamification (streaks/leaderboard/badging), B2B shelf mirroring, video recipes, short-pick flow, cold chain highlights, multi-order batching, surge heatmap. |

### Priority Quick Wins (New)

| # | Item | Effort | Impact | Stage |
|---|------|--------|--------|-------|
| 1 | **D.1 — One-handed zone** | 1 dev-day per app | Rider safety + efficiency | 1 |
| 2 | **P.2 — Short pick flow** | 2 dev-days | Picker productivity, reduces freeze time | 1 |
| 3 | **K.5 — Expedite flash** | 0.5 dev-day | Prevents forgotten orders | 1 |
| 4 | **P.1 — Voice confirm on scan** | 1 dev-day | Pick accuracy | 2 |
| 5 | **B.6 — Order challenges** | 2 dev-days | Buyer retention (70% reorder → gamify) | 2 |
| 6 | **D.5 — Surge heatmap** | 3 dev-days | Rider supply efficiency | 2 |
