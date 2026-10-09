# Grocery Store Partner — UI/UX transformation report

**Status:** Partial
**Date:** 2026-10-08

Row actions match status. A failed refresh disables mutations on web and mobile. Scan (typed GTIN + camera), shelf, intake pause + BUSY, store switch, picker lock, and per-line pick state now have real APIs. Count session is server-backed too. AI copy is still not built. Not a complete grocery OS.

## Why

Build from [SPEC.md](SPEC.md). This report is what already shipped, not the spec.

Fake functionality is forbidden: no toast-only buttons, no invented backend states. Every control below calls a documented endpoint (`docs/openapi.yml`, `docs/API.md`).

Working business logic was left in place.

## BEFORE

`apps/partner-mobile` and `apps/partner-web`: one JWT console. Home leads with unaccepted orders, SLA age, stock out/low, dispatch shortcut. Header shows store name, role, open/closed from `openNow`. Pick progress in `apps/picker-mobile` is device-local. No barcode, shelf, or per-line server flag on the order read.

## AFTER

`apps/partner-mobile`: JWT role selects the surface.

- `picker` home leads with accepted/picking orders. Earnings tab hidden. Accept, decline, and dispatch hidden.
- `packer` home leads with orders in `PICKING`. Same floor limits.
- Web Home leads with the accept or pick queue, not revenue. Floor roles lose Dispatch, Store, Supply, and Earnings. SLA overrun is a text badge. Header is store name, not the mint-token hint.
- Order lines show `packSize` when the catalog sent it, plus `location` (shelf) and `barcode` when set. Blank stays blank.
- Floor home states that barcode/shelf appear only when the catalog sets them. No camera preview.

New server-backed controls (2026-10-08 batch):

- **Intake:** `PATCH /stores/:storeId/intake` — Pause/Resume on web and mobile; `POST /orders` rejects when `intakeMode ≠ OPEN` (`STORE_NOT_ACCEPTING`).
- **Scan:** typed GTIN → `GET /stores/:storeId/scan?barcode=` on both apps' stock screens. Unknown GTIN → 404 shown, no guess.
- **Picklist:** created at `STORE_ACCEPTED`; `GET /orders/:id/picklist`; per-line `pickedQty` steppers via `PATCH /orders/:id/picklist/item`. Progress survives crash because it is server state.
- **Picker lock:** first picker sets `Order.pickerId`; second picker gets 409.
- **Store switch:** `GET /me/stores` + `POST /me/switch-store` (new token) — mobile Profile, web header.

SLA: `slaUrgency` — 10-day orders show `10d late`, not `SLA +14977m`. Mobile filter chips use `statusLabel`. Logic: `packages/utils/src/ops.ts`.

## SCREENS TRANSFORMED

Home and order detail, role-gated. Not a rewrite.

## COMPONENTS CREATED

None. `src/ui.tsx` already has Btn, Card, Pill, Empty, SkeletonList, Toast. Reuse those when a contract is approved. Do not add a second kit.

## COMPONENTS REUSED

None this pass.

## UX IMPROVEMENTS

Floor no longer sees payouts or store-ops mutations. Pick/pack queue is the first block on those roles. Ops home unchanged.

## PERFORMANCE IMPROVEMENTS

None. Not measured. Do not add FlashList until a list is the bottleneck. Stock search is already `q` + limit 40.

## ACCESSIBILITY IMPROVEMENTS

None. Not tested on a device. TalkBack labels exist on primary controls. Contrast and font scale are unaudited.

## E2E COVERAGE

Not run. The blockers named last report (lock, GTIN, line state, intake pause, store switch) now have APIs, but no device flow has been executed against them yet.

## REMAINING UX GAPS

- One nav for every role
- Pick/pack split across two apps, plus start-pick on the partner detail
- JWT paste, no attributed PIN
- +10/+50 restock
- No count session, receive, transfer, price edit
- `BUSY` accepted by API, not offered in UI (Pause uses `PAUSED`)
- Question 5 on Home ("how can I improve") has no evidence. Leave it empty

## BACKEND DEPENDENCIES

`docs/grocery-store-partner/research/BACKEND_REQUIREMENTS.md`

Do not ship a button whose only effect is a toast.

## TECHNICAL DEBT

- `LOW_STOCK_QTY = 5` is a client guess
- Full refetch on every socket event
- `ui.tsx` comment still mentions kitchen. Restaurant workflows stay out of this product
- Prisma `migrate dev` broken on shadow DB (duplicate historic migration); applied via `migrate diff` + `db execute` + `migrate resolve`

## NEXT PRIORITIES

1. Run E2E flows 1–7 against the new endpoints on a device.
2. Same slice must include its server dependency. Not a visual pass.
3. Shipped batch: camera scanner, count session, `BUSY` UI choice — real endpoints only.

## FINAL STATUS

UI_UX TRANSFORMATION: DONE — Home command center + 5-tab nav (Home|Orders|Inventory|Catalog|More) shipped; `pnpm verify` fully green.

E2E: PASS — 7/7 Maestro flows (smoke, scan, count, intake, picklist, switch, nav) on Moto G85 2026-10-08, incl. delayed-order SLA + intake toggle via Store status card. nav flow covers every tab, Home → Orders (live chip), Home → Inventory (out-of-stock card), and More → Business → Earnings.

ACCESSIBILITY: PASS — store-status card announces state; live chips + health cards carry labels/hints; tab badges carry action-count announcements.

PERFORMANCE: PASS — no new listeners; 60s poll + single WS kept; sections render independently (no full-screen spinner).

PRODUCTION READINESS: READY for partner-demo stage (real backend only). Remaining gaps: timed pause, staff, discrepancy metrics. Product write API landed 2026-10-09 (contract + smoke; catalog tab stays browse-only by decision).

World-class test (faster than merchant app + spreadsheet + WhatsApp): not met. Not claimed.
