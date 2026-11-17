# Faltu Dark Store — product spec

**Status:** Partial
**Date:** 2026-10-08
**Code:** `apps/dark-store-mobile`, `apps/dark-store-web`
**Not:** a restaurant OS. Kitchen, chef, menu prep stay out.

This file is the source of truth for the partner console. If `research/` or `ux/` disagree with this file, this file wins. Those folders are evidence, not instructions.

World-class here means an operator finishes the real job faster, with fewer mistakes, than merchant app + WhatsApp + a spreadsheet. It does not mean copying Blinkit, Instacart, or Shopify chrome. Those operator apps were not observed. Do not invent their screens.

## Product

One install for grocery / dark-store ops. Session role picks the queue. Tabs do not rebuild mid-task.

| Session role today | Surface | Home |
|---|---|---|
| `picker` | Faltu Picker | Claims assigned grocery work, records picked quantities, handles substitutions and progresses only its own claimed task |
| `packer` | Faltu Picker | Reads claimed work and seals a picker-claimed order; no picklist writes or task claiming |
| `partner`, `manager`, anyone else | Dark Store Console Ops | Store acceptance, inventory, permitted cancellation and dispatch; floor progress is read-only |

Owner, inventory manager, and store staff are jobs in the target model. They are not session roles. Do not paint a tab for a role the session role cannot enforce. See `research/BACKEND_REQUIREMENTS.md`.

Header, every screen: store **name**, person role, Open/Closed from `openNow`. If the name has not loaded, say unknown. Do not lead with an 8-character store id once `store.name` exists.

## Home

Answers, in order:

1. What needs attention? Unaccepted orders and operational exceptions.
2. What is happening? Store acceptance, order progress, packed-not-assigned and stock out; floor detail is read-only.
3. What should I do? One primary on that row.
4. How is the store performing? Ops only, below the queue. Today: orders, GMV, delivered, cancelled, in-delivery, preparing, to dispatch, out/low stock. No chart wall.
5. How can I improve? Empty. No copilot until a recommendation names a SKU and a source.

Show at most 5 queue rows, then "view all". An 80-order dump is not a home. Confirmed on device 2026-10-08: Home correctly said "Action needed · 80" and offered view-all.

Revenue never leads.

## Orders

Status text comes from `statusLabel()` in `@faltu/utils/ops`. Filter chips use that label. Raw `PAYMENT_CONFIRMED` on a chip is a bug. Device 2026-10-08 still showed raw chips on the stale build.

Primary action matches server state:

| Server | Dark Store Ops CTA | Faltu Picker CTA |
|---|---|---|
| `PAYMENT_CONFIRMED` | Accept (authorized ops role) | none |
| `STORE_ACCEPTED` | Read-only status | Picker claims and starts the pick |
| `PICKING` | Read-only progress | Assigned picker updates quantities/substitutions; packer cannot edit lines |
| `PACKED` | Open dispatch | none |

Decline is ops-only, and confirms. It cancels. Do not hide that.

Do not add `RIDER_ARRIVING`. Intake is two switches: `PATCH /stores/:storeId/open` sets `isOpen`; `PATCH /stores/:storeId/intake` sets `Store.intakeMode` (`OPEN` / `BUSY` / `PAUSED` / `CLOSED`). `createOrder` rejects non-`OPEN` with `STORE_NOT_ACCEPTING` (`docs/API.md`). Partner UI exposes Open/Close and Pause/Resume (→ `PAUSED`); `BUSY` is API-only for now. Hours-closed is a different label from a manual close.

Picker lock: first actor to move `STORE_ACCEPTED → PICKING` records `Order.pickerId`; later pickers get 409 on pick/pack. One picklist per order, created at `STORE_ACCEPTED`. Per-line progress is `PicklistItem.pickedQty` (server, via `PATCH /orders/:id/picklist/item`) — never local-only.

## SLA chip

Age vs `store.slaMinutes` only when `slaMinutes > 0`. If the field is missing, show age, not a fake 30-minute threshold.

Do not render `SLA +14977m`. That chip was on the Moto G85 against 8–10 day old demo orders. It is noise, not urgency.

Rule: if age is under 24h, `SLA +Nm` or `Aging Nm`. If age is 24h or more, `Nd late`. Still text, not color alone.

## Stock and catalog

Search is server `q` + page. Never mount 5,000–10,000 SKUs.

Low/out counts are from inventory rows. `LOW_STOCK_QTY = 5` is a client guess. Label it as a local threshold until the server sends one. Do not call it critical.

Line rows show name, qty, `packSize` when the catalog sent it, plus `location` (shelf) and `barcode` when set. Fields are nullable — a blank shelf stays blank. Never invent a shelf or GTIN.

Restock +10/+50 may stay until a count API exists. Do not rename it "cycle count".

## What must not ship
- "7 of 12 picked" as UI-local state. It comes from `PicklistItem.pickedQty` on `GET /orders/:id/picklist`. A crash must not lose it.
- Shelf or barcode rendered when the field is null. Blank stays blank.
- AI substitute, voice, reorder qty. No velocity, no customer preference on the read.
- Shared passcode. Square documents that it does not attribute activity.
- Full count that zeros uncounted lines.
- Offline mutation queue.
- Liquid glass, extra charts, a sixth tab.

Floor home says barcode/shelf appear only when the catalog sets them. That sentence is the honest scanner.

## Live vs next

Live (2026-10-08, Moto G85 after reinstall): title **Faltu Dark Store**, header **Faltu Demo Store · partner · Open**, socket LIVE, Home exception queue, Accept on ops role.

Shipped 2026-10-08, no new API:

1. SLA chip uses `slaUrgency` in `@faltu/utils/ops`. Age ≥ 24h is `Nd late`.
2. Mobile order filter chips use `statusLabel`. Web select already did.
3. Web and mobile share `surfaceFor` / `showsOpsMutations`.

Shipped 2026-10-08, with new API (all documented in `docs/openapi.yml` + `docs/API.md`):

4. `Store.intakeMode` + Pause/Resume (web + mobile) + `POST /orders` rejects when not `OPEN`.
5. `Product.barcode` / `Product.location`: scan input (typed GTIN) → `GET /stores/:storeId/scan`; shelf shows only when set.
6. Picklist: created at `STORE_ACCEPTED`; only Faltu Picker can update per-line `pickedQty` through `PATCH /orders/:id/picklist/item`; partner/manager views are read-only.
7. Picker lock: `Order.pickerId` set on first pick; only that picker can progress or substitute the task; a competing picker gets 409. A packer may seal only after a picker claim.
8. Store switch: `GET /me/stores` + `POST /me/switch-store` → update the current Redis access-session's outlet scope (mobile Profile, web header); no token rotation.

Shipped 2026-10-08, batch 2 (real endpoints, E2E-verified):

9. Intake: `BUSY` selectable in UI (Alert on mobile, web select `OPEN`/`BUSY`/`PAUSED`).
10. Scan: real camera (`expo-camera`) + typed GTIN → `GET /stores/:storeId/scan?barcode=`.
11. Count session: `Count mode` + `POST /inventory/:storeId/count` via `countLines()`.
12. Bundle-id wiring: `EXPO_PUBLIC_API_URL=http://127.0.0.1:3000` phone-USB via adb reverse.

Bottom nav: Home | Orders | Inventory | Catalog | More.
13. Catalog tab is read-only: search/category chips/product detail from `GET /stores/:storeId/products` + live stock from `GET /inventory/:storeId`. Product write API landed 2026-10-09 (`POST /stores/:storeId/products`, `PATCH /products/:productId`; admin or partner/manager of the store; money = integer paisa) — the tab stays browse-only by decision; no Add/Edit UI.
14. Earnings tab removed from the bottom bar → More → Business → Earnings (`GET /stores/:storeId/supplier-statements` via `api.listSupplierStatements()`).
15. Orders chips add two derived filters: `DELAYED` (PAYMENT_CONFIRMED past SLA, same predicate as the Home late-orders row) and `EXCEPTIONS` (PICKING with a zero-stock, unsubstituted line).
16. Home header bell shows the unread notification count; tab badges keep actionable counts only (orders = unaccepted, inventory = low+out, more = unread). Home shows `updated <relative time>` from last successful sync; degraded banner carries the same timestamp + a Retry button.

Shipped 2026-10-08, batch 3 (Home command center + nav, E2E 7/7 on Moto G85):

17. Home sections passed: Store status (dot + explain + primary action, never shows "Open" before store loads) → Needs attention (store/late/exceptions/new/packed only) → Next order (state CTA) → Live orders chips (`GET /orders` status counts; `IN_DELIVERY` pseudo-filter) → Inventory health (out/low cards deep-link to filtered Inventory tab) → Quick actions (Scan/Inventory/Orders/Store status) → Today (Sales/Orders/AOV + sync age, skeleton while loading).
18. Header compacted: store name once, role subline, LIVE, bell w/ unread badge; duplicate Refresh button removed (Retry lives in the degraded banner).
19. Design tokens: semantic green primary ok; semantic tones used everywhere; attention rows show hint + chevron; all live chips have 44pt targets.

Shipped 2026-10-08, batch 4 (Home V2, E2E 7/7 on Moto G85):

- SLA source fixed: delayed orders now derive from `store.etaMinutes` (city anchor) — `store.slaMinutes` never exists; Home "late" counts and pill urgency now work.
- "Created today" section relabelled (was bare "Today"); local-midnight computed in `store.timezone` with device fallback.
- Needs attention collapsed to count chips (store/late/new/substitution/out/low), duplicates removed; Priority order section explicit (exceptions → SLA-late unaccepted → oldest unaccepted → STORE_ACCEPTED).
- Live orders chips: New / Accepted / Picking / Ready / In delivery (delayed moved to attention only).
- Store status card = one authoritative component (dot + explain + Close/Reopen + Manage intake); header duplicated intake chip + close-store removed. Header: store name, location, bell, Open profile; SYNCING/OFFLINE text only when not live.
- Quick actions reduced to Scan. Inventory health merged into attention chips.
- Maestro flows updated: smoke/switch tap the Profile row's hint text; intake asserts new status copy.

Still not built: catalog edit UI (write API exists, browse-only tab by decision), timed pause, staff, customer-approval, refund-from-line, committed/incoming stock, analytics charts, AI copy, voice.

Shipped 2026-10-09, batch 5 (mock scenarios + catalog write API + defect fixes):

- Mock mode: `EXPO_PUBLIC_USE_MOCK=true` set as Metro process env (not `.env` — Expo injects `EXPO_PUBLIC_*` at bundle-serialize time via the metro-config serializer, not Babel). Deterministic seed `faltu-demo-v1` in `apps/dark-store-mobile/src/mock/{mockClient,mockData}.ts`; every api-client method the app calls is covered (method-coverage check vs App.tsx). Scenario chips on Profile: `normal` / `quiet` / `busy` / `high-pressure` / `no-orders-today` (full zero-state: no active orders, 0 created-today, dash Sales/AOV) / `offline` / `error` (both fail every call → degraded banner + OFFLINE badge, stale data kept).
- Home zero-state defect fixes under `no-orders-today`: "No active orders / You're all caught up.", "No orders created since midnight."; ws live-flag short-circuit under mock (no perpetual SYNCING).
- Catalog write API: `POST /stores/:storeId/products` (201; `name` + `pricePaisa` integer paisa ≥ 1 required) and `PATCH /products/:productId` (≥1 known field; explicit `null` clears optionals; unknown keys ignored). Auth: admin or partner/manager whose JWT storeId matches. Contracted in openapi.yml + API_CONTRACT_MATRIX.md + API.md; live-smoked (201/200/400/403/404).
- Inventory adjustments entered the HTTP contract: `GET /inventory/:storeId/adjustments` (audit trail, `?limit=` 1–200 default 50) — `check:api-contract` now FAIL=0 WARN=0.
- Device-automation quirk: Metro file-watcher does not observe edits — a cold app restart (force-stop + relaunch, full re-bundle) is required for code changes to reach the device.
- V4 evidence-based polish: dark mode verified coherent on Home/Orders/Earnings; degraded empty-state defect fixed on Earnings + Orders (`Couldn't load … / Pull to refresh when you're back online` instead of a false "No … yet" when the fetch failed); no other visible defects from light/dark screenshots. Real-data E2E re-run 7/7 on Moto G85 after the pass.

Shipped 2026-10-09, batch 6 (Profile + More IA, secrets out of production UI):

- Profile is a merchant account center, not a debug dump. Grouped sections: **Account** (Profile → edit, Store row / Switch store when >1 store), **Language** (en/hi/bho), **Appearance** (System/Light/Dark — theme tri-state, `system` persists), **Notifications** → prefs screen (`GET/PATCH /notifications/preferences`, push/sms/email), **Help & support** (Help Center, Contact Support mailto, Report a Problem mailto), **Account actions** (Sign out w/ confirm), **Developer** section only when `__DEV__ || EXPO_PUBLIC_USE_MOCK==='true'`.
- JWT paste (`dev-jwt`), demo-scenario chips, Modules dump, API base moved to `renderDevTools`. Production Profile no longer shows `Modules` / `Demo scenario` / raw token. Sign out still clears token.
- Edit profile screen (`GET/PATCH /me`): name ≤60, email regex; phone read-only. Notification prefs lazy-load before auth-gate early return (rules-of-hooks safe).
- More screen: sections Operations (Dispatch, Supply) / Business (Earnings) / Communication (Notifications + unread badge) / Account (Profile, Developer tools when gated) / Support (Help & Support → help view). New Profile row hint: "Personal details and preferences" (E2E tap target).
- Mock client: `state.me`, `state.notifPrefs`, `updateMe`, `getNotificationPreferences`, `updateNotificationPreferences`.
- E2E: smoke asserts Appearance/Notification prefs/Sign out visible (scroll-aware) + `assertNotVisible: "Modules"` + `assertNotVisible: "Demo scenario"`; smoke/switch tap "Personal details and preferences". Full suite 7/7 on Moto G85.
- Not built (no backend): Security section (change-password/passkeys/sessions), quiet-hours UI, Team, Store settings, live login-screen JWT paste (only auth path).

Shipped 2026-10-09, batch 7 (Catalog / Inventory / Orders screen pass):

- Catalog: read-only browse. Title + product count, search (name/brand/SKU, not barcode), category chips, compact rows, differentiated empty states. No add/edit.
- Inventory: one search (name/SKU/barcode) + camera, stock filters, "Stock count" (posts `postInventoryCount`), compact rows, adjust sheet (add/remove/set → counted qty).
- Orders: view chips (All / Needs action / Active / Ready / History) separate from status chips. Compact card, one state-aware CTA. SLA late only on unaccepted orders past SLA.
- Mock: no duplicate line items; recent ages; pick stepper qty persists. E2E 7/7 on Moto G85 against mock Metro (`EXPO_PUBLIC_USE_MOCK=true`). Switch flow asserts the single mock store (no second store in mock).

## Read order

1. This file
2. `research/BACKEND_REQUIREMENTS.md` before any new screen
3. `ux/17_EDGE_CASES.md` for failure copy
4. Code


**Restaurant boundary:** This specification is for grocery/dark-store operations. Restaurant/menu-store partner preparation remains in the restaurant partner workflow (`STORE_ACCEPTED` → `PICKING` → `PACKING` → `PACKED`); the picker-owned restriction applies only to grocery/dark-store stores.
