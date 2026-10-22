# Implementation Roadmap (Faltu — Food Delivery + Quick Commerce only)

**Status:** Historical — superseded 2026-10-22 by [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md). Code wins over this file; this file wins over nothing.
Stage logic: fix correctness first, then reliability, then operations/differentiation. Each stage has exit criteria that can be run (`pnpm verify`, `pnpm test:integration`, `pnpm demo:e2e`). No stage adds a new vertical.

> Stage 0 (R1–R3) and Stage 1 (R4, R6, R7, J1–J3) are landed in code — see the
> blockquotes in [FALTU_RECOMMENDATIONS.md](FALTU_RECOMMENDATIONS.md) and
> [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md) below. The remaining
> open items are credential/product decisions, not next builds: R5's Android
> full-screen intent, R8 scan-pick (no barcode data exists), R10–R13 only if
> volumes justify. Do not re-run Stage 0.

## Stage 0 — Hygiene & correctness (P0, ~1–2 weeks of focused work)

1. **R1 inventory hold fix** — per-reservation SOFT holds (Schema change: `StockSlot` unique key or new `StockHold` rows) + concurrent-carts race test.
2. **R2 payment prod guard** — refuse mock PSP in production; PSP startup self-check log; duplicate-webhook idempotency test.
3. **R3 DB status enums** — Prisma enums for `Order.status`, `StockSlot.status`, `ReturnRequest.status` via expand/contract migration.
4. Doc-drift quick fix: AGENTS.md module count; `IMPLEMENTATION_STATUS.md` temporal-worker section nulled (matches disk).

**Exit criteria:** `pnpm verify` green; F1/F2/F8 integration tests pass; mock PSP blocked in prod mode; docs pass `pnpm check:docs`.

## Stage 1 — Core reliability (P1, ~2–4 weeks)

1. **R4 Refund ledger** (`Refund` model + engine writes + finance report). — **Done 2026-10-22**:
   `Refund` rows keyed by the PSP idempotency key (ADR-045), written on every refund path,
   `GET /payments/refunds` (rows + window rollup, admin/support).
2. **R5 Partner alarm posture** — FCM high-priority new-order channel + Android alarm/fullscreen intent; partner app receives even when closed. — **Already live**: the store leg of the order-status reaction pushes
   `priority: 'high'` to the partner's registered devices on `PAYMENT_CONFIRMED` (menu stores only —
   dark stores auto-accept). The Android fullscreen-intent half needs a real FCM project.
3. **R6 Dispatch stuck-assignment watchdog** + escalation tests. — **Done 2026-10-22**:
   `reofferStuckOrders` (30s sweep, `3 × OFFER_TTL` threshold, 5-min escalation dedupe) + unit tests.
4. **R7 Support state machine** + refund linkage. — **Done 2026-10-22**: `SUPPORT_CASE_TRANSITIONS`
   enforced in `updateCase`; support-role refunds require a linked open refund-intent case through
   the injected `supportRefunds` gate (ADR-013 kept: payment never imports support).
5. **E2E_TEST_PLAN** journeys J1–J3 landed as integration suites. — **Done 2026-10-22**:
   `apps/backend/monolith/src/journeys.integration.test.ts` (live HTTP journeys).

**Exit:** J1/J2 pass in staging against real PG/Redis; refund ledger queryable; no stuck assignments > X min in soak run.
**Status 2026-10-22:** J1/J2/J3 pass against a live monolith + PG/Redis; refund ledger queryable; watchdog live in the monolith.
Remaining for the full exit: the soak run (no stuck assignment > X min) and the Android fullscreen intent.

### Wave log (2026-10-22, one session)

| Wave | Scope | Result |
|---|---|---|
| W1 | Tree hygiene — Stage 0 committed in 3 clean commits (inventory holds, PSP guard, status enums) + the research audit | 3 commits, `pnpm verify` green |
| W2 | Stage 1 core reliability: R4 refund ledger (ADR-045) + `GET /payments/refunds`, R7 support case machine + support-gated refunds, R6 dispatch watchdog, J1–J3 journey suites | 2 commits, 2357 unit tests, 5 integration files |
| W3 | Grocery seam — J2 (dark-store journey: auto-accept → picklist → pick → pack → assign → deliver) | in W2 |
| W4 | Payment integrity: late payment → auto-refund (F3), captured-amount guard, payment-before-items ordering, buyer-app session fix | 3 commits |
| W5 | Dispatch hardening: offline-rider sweep (F5) + escalation, reassignment telemetry, golden ranking baseline | 1 commit, 2370 tests |
| W6 | Security pass: add-items ownership IDOR (service layer), rider-scoped dispatch queue, live access probe with six identities, static route sweep | 1 commit + the order fix (42d2f32) |
| W7 | Support/admin surfaces: case timeline over authoritative order events, `/ops/alerts` money exceptions, contract updated | 1 commit, 2377 tests |
| W8 | Polish where the flows are real: the admin console renders the money exceptions, the support console renders the case timeline (extracted renderer + tests). App-side a11y/perf polish left to the buyer's in-flight area |

On-device (moto g85, buyer-mobile debug build): the full grocery journey was tracked live
(`#5a1339d6`: store accepted → picking → packing → packed → assigned → out for delivery →
delivered), and the non-assigned rider's status patch was refused with 403. Details + screenshots
in [E2E_TEST_PLAN.md](E2E_TEST_PLAN.md#on-device-verification-moto-g85-2026-10-22).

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
