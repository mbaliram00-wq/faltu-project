# 01 — Codebase audit

**Status:** Partial
**Date:** 2026-10-07
**Scope:** grocery / dark-store ops only. Restaurant, kitchen, chef, menu prep: out of scope. `docs/CONTEXT.md` still maps `restaurant` to this app name. That is doc drift, not a design target.

## CODEBASE_AUDIT

| Surface | What it is | Class |
|---|---|---|
| `apps/dark-store-mobile` | Expo. One `App.tsx`. JWT paste. Tabs: Home, Orders, Stock, Earnings, More | FACT |
| `apps/dark-store-web` | Vite vanilla twin. Same job, plus supply accept/reject | FACT |
| `apps/picker-mobile` | Separate Expo app. Floor pick/pack. Line progress stored on device | FACT |
| `packages/db` `Product` | name, brand, packSize, unit, mrpPaisa, pricePaisa, images. No barcode, GST, shelf | FACT |
| `StockSlot` | AVAILABLE / SOFT / HARD / CONSUMED. No bin | FACT |
| `PicklistItem.picked` | Column exists. Picker order read does not use it | FACT |
| `Store.isOpen` | Boolean. No BUSY / PAUSED | FACT |
| JWT roles in `scripts/mint-token.mjs` | partner, picker, packer, manager, admin, support, supplier. No owner, inventory_manager, store_staff | FACT |

Not in dark-store-mobile: React Navigation usage (deps may be installed, unused), NativeWind, FlashList, Firebase, barcode, secure store, Maestro. Locale table: `src/copy.ts`. Design kit: `src/ui.tsx` (comment says shared with kitchen mobile — do not grow restaurant UI here).

Firestore: not used. API is monolith + `@faltu/api-client`.

## P0–P3

| ID | Sev | Finding |
|---|---|---|
| R1 | P0 | No barcode, aisle, shelf. A scan UI would lie |
| R2 | P0 | Pick progress is device-local. Crash or second phone loses it. Schema flag unused |
| R3 | P0 | Pick/pack exists in two apps. Partner can also `startPick` / `markPacked` |
| R4 | P0 | Auth is pasted JWT in AsyncStorage. Shared device, no attributed PIN |
| R5 | P1 | Socket event refetches orders, products, inventory |
| R6 | P1 | Order list unpaginated in this console |
| R7 | P1 | Restock is +10/+50. Not a count |
| R8 | P1 | No pause/busy. Only `isOpen` |
| R9 | P1 | One nav for every role |
| R10 | P2 | Earnings tab often empty. Money on a shared handset |
| R11 | P2 | TalkBack labels partial. No device audit |
| R12 | P2 | No E2E |
| R13 | P3 | 8-char order id on a busy board |

Maps: `EXISTING_*.md` in this folder.
