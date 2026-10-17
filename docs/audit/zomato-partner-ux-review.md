# Zomato Restaurant Partner — features & UI/UX review vs Faltu

**Status:** Historical — evidence-backed review snapshot, 2026-10-17.

Evidence corpus: `/tmp/opencode/zomato-shots/shot-1..8.png` (Play/App Store listing shots, updated by Zomato Sep 2026) + listing copy cited per item. Faltu state audited against `apps/restaurant-web/src/main.ts`, `apps/restaurant-mobile/App.tsx`, and the module routes as of `65351a1`.

## 1. Role model as Zomato ships it

- Two login roles: **Owner** and **Manager** — the owner grants managers per-permission from a "User access" screen (shot-5: "Give permissions — To your managers" / "Your permissions"). Staff add/delete/invite is part of Outlet management (Play Store listing).
- There is **no separate kitchen persona** in the shipped app — the Orders tab is shared by owner/manager/staff-with-permissions. Faltu's explicit `kitchen` role is a superset decision: same order flow, KPI/finance blind (house rule: swallowed 403s never render as zeros; KPI renders `—`).
- Zomato's "Rush hour" gives kitchens extra prep time during rush; Faltu ships the same idea directly — intake Pause (stops new orders) **and** a live Rush-hour toggle (+N min KPT) via `patchStoreRushHour`, consumed on web (Intake card) and mobile. Correction 2026-10-17: an earlier read of this doc claimed pause was the only knob.

## 2. Evidence map (what each shot shows)

| Shot | Feature | Zomato behaviors worth stealing |
| --- | --- | --- |
| shot-1/2 | Orders tab | Multi-outlet header "All restaurants (5)" + "3/5 online" pill; lane chips **with counts** (Preparing 2 / Ready 2 / Out for delivery 1); ticket: #id + copy, print, speaker (TTS), overflow; **"Samarth's 7th order"** = buyer name + ordinal on ticket; item lines with veg badge + `EXTRA / 2 x Ketchup` sub-line; "Don't send cutlery" callout; collapsible Total bill; "3 riders nearby, assigning one soon"; CTA embeds the clock: **Order Ready (2:40)**; bottom nav Orders/Inventory/Feedback(badge)/Hyperpure + "To Hub" |
| shot-3 | Owner's Hub | My feed / Sales / Quick / Funnel / Kitchen tabs; Total sales ₹18.21k + orders 210 + **Live** pill; hourly bar chart; quick-links grid (Hyperpure, Zomato manager, Outlet info, User access) |
| shot-4 | Finance | Store-localized header; Payouts / Invoices & taxes / Contract details; "Current cycle" est. payout + order count + payout window + payout date; past cycles with date-range picker + "Get report" export |
| shot-5 | Grow | Ads card (2 active, 2 scheduled) + Offers card (2 active); permission grant screens |
| shot-6 | Feedback tab | Complaints (1) / Reviews (12) chips; 4.4★ 1,056 ratings • 181 reviews + **"View dish ratings"** per-dish drill; review search + filters; review card: order #, buyer name/avatar, **"1 order with you"**, call button, stars + dt, reply affordance |
| shot-7 | Menu editor | Tabs All items / **Add-ons**; per-category stock toggle + "All items in stock" summary; item card with veg badge, desc, photo, **"2 Variants — all in stock"** + toggle; View details / Edit |
| shot-8 | Spark | Full-screen assistant: "How can I help you today?", suggestion chips ("Show my last month's p…", "Why do I increase my orders?", "Suggest growth st…"), "Ask me anything" (+ attach/mic), "AI generated, use discretion" disclaimer |

Listing copy adds (Play/App Store, cited above): inventory stock updates, category timings, variants, payouts & business metrics (delivered orders, sales, AOV, bad orders, customer funnel, dish trends), offers & ads creation, outlet info (FSSAI/bank), staff, rush hour, help centre, scheduled leaves, multi-outlet switching.

## 3. Faltu parity snapshot (as of `65351a1`)

Already parity-grade:
- **Ticket**: collapsible order details/bill with folded `+₹` mods and the add-on fold feeding one charge source (`0cdf9d7`); ordinals from true history (`GET /stores/:storeId/customer-counts` → `Order #n`, `65351a1`); OS-dialog ticket print (`acf278e`); kitchen note (`Kitchen: …`) **and** ♻ Don't-send-cutlery callout **on both surfaces** (correction 2026-10-17 — an earlier read claimed web lacked them; web also already renders the veg badge per ticket line); delay-band urgency pills; KPT prep-minute drafts (`prepDrafts`).
- **Menu**: items + variants + category timings (P1), add-on CRUD (P2/3), stock toggles/86'd.
- **Feedback**: score aggregate + stars/q search + merchant replies (P2) ↔ shot-6 reviews; complaints ≈ help-centre support-cases (P1, mobile; **missing on web**).
- **Hub/Spark**: report with byHour/byDay + deltas (consumed on mobile KPIs; **web never calls `/report`**); Spark grounded assistant (P3) ≈ shot-8 (card, not full screen).
- **Roles**: `CONSOLE_ROLES` signpost for foreign roles; store-less admin read-only; payee-scoped statements (partner only); friendlyError names the role (`Not permitted for the {role} role`).

## 4. Gaps, ranked (evidence → Faltu state → soution)

1. **Multi-outlet aggregation (shots 1–3)** — single-store-by-JWT everywhere; mobile has Outlets→switch, web has *no* outlet switcher (`listMyStores` unconsumed) and no cross-store board. Zomato's answer: one login, all-outlet board + "3/5 online" rollup. Cost: `listMyStores` + per-store fetch loop + rollup card; rollup of online counts is trivial off `isOpen`.
2. **Lane-first board (shots 1–2)** — Zomato's primary nav is chips with counts; Faltu web board is a table with status badges (mobile has the right model: action/preparing/ready/delayed tabs). Cheap: render mobile's lanes as chip filters with counts on web.
3. **Ticket audio + TTS (shot-1 speaker)** — chime/ringer exist; no read-aloud. ~20 lines: `speechSynthesis` over the ticket summary (`ticketLines`), guarded by an explicit mute.
4. **Rider context on the ticket ("3 riders nearby, assigning one soon")** — web shows `waiting for rider` muted text (`main.ts:649`) only; no dispatch facts on the partner surface. Reuse dispatch state for "rider assigned · ETA 6 min" / "assigning soon" lines.
5. **Dish ratings drill (shot-6)** — store agg only. Per-product ratings need an orderItems join (same shape as `topProducts`), then a `View dish ratings` entry on the feedback card.
6. **Grow screen (shot-5)** — ad campaign CRUD routes exist (`/ads/campaigns`, partner/admin) and ads are consumed buyer-side (`65351a1`), but partners have no campaign manager UI. Offers remain cut (money semantics).
7. **Permission matrix (shot-5)** — staff list + roles shipped (P1 mobile); no per-permission grants; **web has no staff UI at all**. Faltu's `kitchen` role already encodes the "limited ops" case; a granular matrix is a bigger joint than 1–5.
8. **Cosmetics worth one line each**: CTA-embedded countdown; ordinal phrasing "Samarth's 7th order" (needs buyer first name — deliberate privacy omission today). (Veg badge + cutlery callout were later found already shipped on both surfaces — removed from the gap list.)

## 6. Addendum — filled in the next batch (2026-10-17)

- **(2) Lanes**: web board now has countdown lane chips *New / Preparing / Ready / Out for delivery* with live counts; the board loads the superset of live buckets (`READY`, `HANDED_OFF` included).
- **(4) Rider line**: expanded tickets lazily resolve `GET /dispatch/assignments/:orderId` (one fetch per ticket, cached) → "Rider … — on the way / assigned"; `READY` rows say "Waiting for a rider — assigning one soon" (Zomato's microcopy) instead of the old muted "waiting for rider". Note found while wiring: that route's authz is role-only (no store-scope check) — pre-existing.
- **(3) TTS**: 🔊 Speak on the expanded ticket reads lines + kitchen note + cutlery + bill via `speechSynthesis` (kitchen included; KPI-blind rule unaffected).
- **(1, lite) Web outlets**: partner/admin console gets an Outlets card (`listMyStores`) → `switchStore` mint + console reload, mirroring mobile. **The rollup/cross-outlet aggregate board remains cut** — still needs the product call.
- **(5) Dish ratings**: `GET /stores/:storeId/dish-ratings` (catalog, partner/manager/admin/support) — rated-orders probe (≤250) × items, unit-weighted avg, names hydrated; drill shown inside the Feedback card on web + mobile.
- **(6) Grow**: partner/admin campaign manager on both surfaces — list + Pause/Activate + create (₹ → integer-paisa bid) over the existing `/ads/campaigns` routes; `listAdCampaigns`/`createAdCampaign`/`setAdCampaignStatus` added to the api-client. Offers still cut (money semantics).
- **Spark chips**: 4 suggestion chips on web + mobile (shot-8) prefilling the ask.
- **Discovered, still open**: `GET /stores/:storeId/metrics` (AOV, bad orders, funnel, dish trends — openapi'd) exists but is consumed by NO partner UI; natural next facing if the Hub gets built out.
- Still cut: (7) permission matrix + web staff UI; mobile TTS (needs a native `expo-speech`); aggregation board; offers.

## 5. Recommendation order

Smallest complete steps first: (2) lane chips w/ counts on web + (8) cosmetics → (4) rider line → (3) TTS → (1) web outlet switch + rollup → (5) dish ratings → (6) Grow (ads manager UI) → (7) permission matrix. Requires an explicit product decision: multi-outlet board vs per-outlet tabs before building (1).**Filled 2026-10-17:** (2), (3), (4), (5), (6), (1-lite without the rollup) — see §6.
