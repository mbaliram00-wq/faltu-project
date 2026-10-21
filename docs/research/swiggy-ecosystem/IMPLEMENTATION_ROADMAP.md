# Implementation Roadmap (Faltu — Food Delivery + Quick Commerce only)

**Status:** Implemented
Stage logic: fix correctness first, then reliability, then operations/differentiation. Each stage has exit criteria that can be run (`pnpm verify`, `pnpm test:integration`, `pnpm demo:e2e`). No stage adds a new vertical.

## Stage 0 — Hygiene & correctness (P0, ~1–2 weeks of focused work)

1. **R1 inventory hold fix** — per-reservation SOFT holds (Schema change: `StockSlot` unique key or new `StockHold` rows) + concurrent-carts race test.
2. **R2 payment prod guard** — refuse mock PSP in production; PSP startup self-check log; duplicate-webhook idempotency test.
3. **R3 DB status enums** — Prisma enums for `Order.status`, `StockSlot.status`, `ReturnRequest.status` via expand/contract migration.
4. Doc-drift quick fix: AGENTS.md module count; `IMPLEMENTATION_STATUS.md` temporal-worker section nulled (matches disk).

**Exit criteria:** `pnpm verify` green; F1/F2/F8 integration tests pass; mock PSP blocked in prod mode; docs pass `pnpm check:docs`.

## Stage 1 — Core reliability (P1, ~2–4 weeks)

1. **R4 Refund ledger** (`Refund` model + engine writes + finance report).
2. **R5 Partner alarm posture** — FCM high-priority new-order channel + Android alarm/fullscreen intent; partner app receives even when closed.
3. **R6 Dispatch stuck-assignment watchdog** + escalation tests.
4. **R7 Support state machine** + refund linkage.
5. **E2E_TEST_PLAN** journeys J1–J3 landed as integration suites.

**Exit:** J1/J2 pass in staging against real PG/Redis; refund ledger queryable; no stuck assignments > X min in soak run.

## Stage 2 — Operational quality (P2, ~4–6 weeks, feature-flagged)

1. **R8 scan-first picking MVP** — barcode confirm + expiry/qty photo QC behind `scan_pick` flag; picker-web upgraded; model extension: pickline techniques + reason codes.
2. **R9 cycle counts & shrink report** over `InventoryAdjustment`.
3. **R10 attendance clock-in gate**.
4. **R11 POD capture standard** implemented in rider `delivery-app` shell + crop guidance.
5. **R12 full doc/item reconciliation** and module tests catalog in `docs/TEST_CATALOG.md`.
6. **R13 consent/data-sharing surfaces** (buyer + staff) wired to compliance module.
7. Accessibility + i18n baseline on buyer-web/buyer-mobile (RTL-safe, localized strings table pattern parity with Swiggy's locale tables).

**Exit:** store ops measurable (pick accuracy, adjustment deltas visible); staff permissions gated at check-in; POD used in dispute flow.

## Stage 3 — Optional differentiators (P3, mandate-gated; default: postpone)

- Membership/tier engine (One/BLCK analog), UPI mandate rails, partner self-serve ads screen, extended payment rails breadth — each needs product to produce a clear unit-economics case first.
- Explicit non-goals remain: Dineout/Scenes/events, train food, B2B distribution, content commerce/reels, the four retired Swiggy experiments.

## Sequencing guardrails

- Stage 0 has no UI changes → low regression risk, immediate money-safety wins.
- Stage 1 touches payment + notification → dual-run migrations, ids for webhook idempotency stay.
- Stage 2 ships only behind feature flags (`scan_pick`, attendance gating toggle) per config module pattern.
- Money integer check, order-state SCREAMING_SNAKE, and module-boundary lint (`pnpm verify`) stay in effect after every stage.
