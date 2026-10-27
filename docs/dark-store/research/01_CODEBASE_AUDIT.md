# 01 — Codebase audit

**Status:** Partial
**Date:** 2026-10-07
**Scope:** `apps/dark-store-mobile`, twin `apps/dark-store-web`, related `apps/picker-mobile`, order state machine, Store/Product/StockSlot schema.
**Code modified:** yes (display name + ops loop).

Product name **Faltu Dark Store** is applied in the apps and in `docs/CONTEXT.md`. Package paths stay `apps/dark-store-mobile` and `apps/dark-store-web`.

## CODEBASE_AUDIT

Two surfaces, one job:

| App | Stack | What it is |
|---|---|---|
| `apps/dark-store-mobile` | Expo 54, RN 0.81, `App.tsx` + `src/ui.tsx` + `src/copy.ts` | Dark-store ops console. JWT paste. Also starts pick, packs, and replaces while `PICKING`. |
| `apps/dark-store-web` | Vite vanilla TS, `src/main.ts` | Same console, slightly richer (accept-all, supply accept/reject). |
| `apps/picker-mobile` | Separate Expo app | Floor pick/pack. Already owns start-pick, pack, substitution sheet. |

`docs/IMPLEMENTATION_STATUS.md` already says dark-store-web/mobile is a dark-store ops console, not a restaurant OS. Store scope comes from JWT only.

Not present: React Navigation usage (deps installed, unused), NativeWind, FlashList, Firebase, barcode, NetInfo, secure store, Maestro/E2E, unit tests (`vitest --passWithNoTests`). Locale is a small table in `src/copy.ts` (en/hi/bho), not a full i18n framework.

## EXISTING_SCREEN_MAP

No router. `tab` + `moreView` + `selected` order.

| Screen | Entry | Primary action |
|---|---|---|
| Boot | token load | spinner |
| Sign-in | no token | paste JWT |
| Home | tab `dashboard` | Accept on `PAYMENT_CONFIRMED` |
| Orders list | tab `orders` | filter, search, open detail |
| Order detail | `selected` set | accept, start pick, mark packed, replace, decline, timeline, return complete if admin/support |
| Stock | tab `inventory` | server search `q` + limit 40, All/Low/Out on that page, restock +10 / +50 |
| Earnings | tab `statements` | read-only; empty if API missing |
| More | tab `more` | links |
| Dispatch | more `dispatch` | offer, assign, auto-assign |
| Supply | more `supply` | read-only on mobile |
| Alerts | more `alerts` | mark read |
| Profile | more `profile` | theme, sign out, token replace |

dark-store-web tabs (comment in `main.ts`): JWT, Orders, Dispatch, Inventory, Store, Supply, Statements, Notifications. Dashboard render exists.

## EXISTING_ROUTE_MAP

In-app routes: none. Custom tab bar, not `@react-navigation/bottom-tabs`.

Tabs (`App.tsx`): Home, Orders, Stock, Earnings, More.

HTTP used (via `@faltu/api-client`): `me`, `listOrders`, `listStoreProducts`, `listStoreInventory`, `listDispatchQueue`, `listDispatchLoads`, `getStore`, `listSupplyOrders`, `listSupplierStatements`, `listNotifications`, `transitionOrderStatus(STORE_ACCEPTED)`, `cancelOrder`, `completeOrderReturn`, `getOrderTimeline`, `assignDispatch`, `createDispatchOffers`, `autoAssignDispatch`, `restockInventory`, `markNotificationRead`, `markAllNotificationsRead`.

Live: `connectOpsSocket` + 60s poll + foreground wake. Every event calls full `load()`.

## EXISTING_COMPONENT_MAP

`src/ui.tsx`: `ThemeProvider`, `useOpsTheme`, `Press`, `Btn`, `Card`, `SectionTitle`, `Pill`, `Kpi`, `Empty`, `SkeletonList`, `Toast`, `LiveDot`.

App-local: `orderCard`, `short`, `toneOf`, `friendlyError`, `useNow`.

Shared logic: `@faltu/utils/ops` (`summarizeOrders`, `stockAlerts`, `statusLabel`, `sortOrdersForOps`, `statusTone`). Money format: `paisa()`. Threshold `LOW_STOCK_QTY = 5` duplicated in web and mobile.

## EXISTING_DATA_FLOW

1. JWT in AsyncStorage key `faltu_partner_token`.
2. `api.me()` → `storeId` from token. No storeId → warning, no catalog/stock.
3. Parallel fetch of orders, products, inventory, dispatch, store. Supply/statements/notifications best-effort.
4. Mutations then `load({ quiet: true })` or inventory-only refresh on restock.
5. WS `order.status` → announce "New order received" only for new `PAYMENT_CONFIRMED`, then full reload.

No client cache. No offline queue. No conflict UI beyond `STALE_ORDER_VERSION` string.

## EXISTING_ROLE_MODEL

| Role signal | Behavior |
|---|---|
| JWT `role` | shown on header. Not used to change nav. |
| `storeId` claim | hard scope. No switcher. |
| `admin` / `support` | only extra action: complete return on `RETURN_REQUESTED`. |
| partner token | accept, decline (cancel), dispatch, restock. |
| picker / packer | **not this app**. `picker-mobile` `floorJob()`: `packer` else `picker`. |

Prisma `Store.partnerId` is payout owner, not an in-app role. No OWNER / STORE_MANAGER / INVENTORY_MANAGER split in UI.

## EXISTING_DESIGN_SYSTEM

Local ops theme in `ui.tsx`. Dark default. Light via AsyncStorage `faltu_partner_theme`. Feather icons. `@faltu/web-tokens` is a dependency; mobile screens do not import it. dark-store-web imports `tokens.css` + `components.css`.

Status color is never the only signal: `Pill` has text label. SLA uses text (`SLA +Nm`, `Aging Nm`) plus border color.

## UX_TECHNICAL_RISKS

| ID | Sev | Risk |
|---|---|---|
| R1 | P0 | No barcode, aisle, shelf, bin. `picker-mobile` states this in code. A scan/walk OS would lie. |
| R2 | P0 | No per-line picked flag. Cannot show "7 of 12 picked" truthfully. |
| R3 | P0 | Pick/pack already live in `picker-mobile`. Rebuilding them here duplicates and splits the floor. |
| R4 | P0 | Auth is pasted JWT in AsyncStorage. Shared device = stolen session. No logout-on-handoff PIN. |
| R5 | P1 | Every WS event refetches all orders/products/inventory. Will not hold 30 live orders × 10k SKUs. |
| R6 | P1 | `listOrders()` unfiltered. Client filters. No pagination seen in this console. |
| R7 | P1 | SLA chip uses `store.slaMinutes` or **30**. City default in config is 10–12. 30 mis-ranks urgency. |
| R8 | P1 | Decline = `cancelOrder`. Allowed client-side through `PACKED`. No confirm sheet on mobile accept path for decline (detail). Accept is one tap, no confirm. |
| R9 | P1 | Restock is +10/+50 only. No count, receive, transfer, damage, expiry. |
| R10 | P1 | `Store.isOpen` exists. Partner UI has no pause/reopen. |
| R11 | P1 | Supply accept/reject exists on web, not mobile. |
| R12 | P2 | Earnings/supply often empty ("Available on partner web"). Dead ends. |
| R13 | P2 | No i18n. English only. |
| R14 | P2 | TalkBack: labels on main controls; toast announced. No font-scale, reduced-motion, or 44dp audit. |
| R15 | P2 | No tests, no E2E. Regression gate is empty. |
| R16 | P3 | `@react-navigation/*` installed, unused. |
| R17 | P3 | Order id shown as 8-char prefix. Collision risk on a busy board; not a customer-facing code. |

## Agent notes (0A–0J)

- **0A Navigation:** 5 tabs + More stack. Dispatch buried. Picker work not linked.
- **0B Screens:** 12 states listed above. No pick, pack, scan, shelf, handover, catalog edit, price edit, pause.
- **0C Components:** 11 primitives. Enough for a console. Not a floor OS kit.
- **0D State:** one React tree, no store library. Server is source of truth. Good. Reload-all is the cost.
- **0E Design system:** local, not shared with buyer. Status tones from `ops.ts`. Reuse those. Do not fork labels.
- **0F Performance:** FlatList on orders/stock/alerts. Home is ScrollView. Full reload on socket. P1.
- **0G A11y:** partial labels + live announce. Not WCAG-audited.
- **0H E2E:** none in this app.
- **0I Roles:** one console for whoever holds the partner JWT.
- **0J Offline:** none. Errors are toasts. 401 clears session. 403/404 mapped. No queue, no stale banner beyond live dot.

## Classification summary

P0 blockers to a "grocery OS" claim: R1, R2, R3, R4.
P1 before any density increase: R5–R11.
Rename is not a P0. It is a string change and stays blocked with the rest until the gate in doc 29 is explicitly reopened for a smaller slice.
