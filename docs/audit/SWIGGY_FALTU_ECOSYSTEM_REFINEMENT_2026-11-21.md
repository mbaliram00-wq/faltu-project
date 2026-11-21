# Faltu versus Swiggy — delivery ecosystem workflow review

**Last Updated:** 2026-11-21  
**Status:** Partial — public-source benchmark and GitHub source inspection only; no private Swiggy inspection, REA run, local build or device execution.

## Decision

**Keep exactly two customer verticals: grocery / quick commerce and restaurant food delivery.** Preserve one customer mobile app, one customer website, one rider app shared by those verticals, and role-specific operational surfaces selected by workflow. Do not add Dineout, table booking, event ticketing, travel, pharmacy, Instamart-style standalone app or a duplicate rider app to mimic Swiggy's published portfolio.

Swiggy operates at a different scale. Copy the **user job and safety properties**, not its exact number of clients, confidential architecture, branding, screens or proprietary implementations.

## Research method, evidence and limitations

Public sources inspected on **2026-11-21**. A Play listing or official company statement is *documented public product information*, not evidence that a particular function worked in an instrumented live session.

| Benchmark and source | Evidence class | Documented public capability | Faltu implication |
| --- | --- | --- | --- |
| [Swiggy Our Businesses](https://www.swiggy.com/corporate/our-business/) | Documented | Food: discover restaurants, menus, pay, track delivery; Instamart: groceries processed through dark stores | Separate food preparation from grocery picking and stock constraints throughout the order lifecycle |
| [Swiggy consumer website](https://www.swiggy.com/) and [Instamart website](https://www.swiggy.com/instamart/) | Observable public website | Food and grocery discovery have distinct entry points | One buyer shell, explicit Food/Grocery switch, relevant categories/search and a serviceability gate |
| [Swiggy standalone Instamart announcement](https://www.swiggy.com/corporate/press-release/swiggy-instamart-expands-to-75-cities-to-launch-a-parallel-standalone-app/) | Documented | Instamart is also marketed as a standalone app | **Ignore a separate Faltu grocery app** without local retention/GMV evidence justifying a second install and support burden |
| [Swiggy Partner App, Google Play](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp&hl=en_IN) (listing updated Nov 18, 2026) | Documented listing | Restaurant order/business and menu/photo management | Preserve restaurant partner/kitchen mobile and web workflows |
| [Swiggy Delivery Partner](https://play.google.com/store/apps/details?id=in.swiggy.deliveryapp&hl=en_IN) and [Instamart Delivery Partner](https://play.google.com/store/apps/details?id=in.swiggy.deliveryapp.instamart) | Documented listings | Publicly distinct rider app listings; Instamart listing emphasizes a single pickup point | Preserve one Faltu rider app **conditionally**; verify both pickup types, COD, expiry, GPS and handoff; no claim of common Swiggy dispatch internals |
| [IM Retails Tasks, Google Play](https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp) | Documented listing | A dark-store operations app | Keep dark-store console and handheld picker distinct while validating their work handoffs |
| [Swiggy multilingual partnership, April 8 2026](https://www.swiggy.com/corporate/press-release/swiggy-partners-with-sarvam-to-bring-indias-first-multilingual-voice-led-commerce-to-food-delivery-instamart-and-dineout/) | Documented announcement | Indic language-driven food/grocery discovery and ordering are a product direction | **Test**, not automatically launch, Hindi/Bhojpuri/Maithili voice intents; require price/quantity confirmation and safe fallbacks |
| [Swiggy Builders Club](https://mcp.swiggy.com/builders/developers/) | Public developer documentation | External commerce integration examples and tools | **Ignore** an external agent-commerce/MCP checkout integration until transaction integrity, support capacity and measured adoption justify it |

**Unknown:** Swiggy's precise internal admin/support applications, database schemas, dispatch algorithm, API topology, exclusive role authorizations, warehouse staff allocation and engineering organization. No reverse engineering of private systems was performed.

## Faltu source truth

Current proposed branch `cleanup/app-portfolio-consolidation`, draft [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295):

- **Customer:** `buyer-mobile`, `buyer-web`; shared `buyer-app` domain library. Buyer web has a Food/Grocery mode switch, search, checkout quotes, PSP and order views; existence of code does not mean real customer UAT passed.
- **Restaurant:** `restaurant-mobile`, `restaurant-web`; restaurant preparation/acceptance and menu availability are distinct from grocery inventory.
- **Grocery fulfilment:** `dark-store-mobile`, `dark-store-web`, `picker-mobile`. `packages/modules/inventory` owns physical stock, reservations and release; not catalog product search.
- **Delivery:** `delivery-mobile` and shared `delivery-app`; `packages/modules/dispatch` coordinates rider offers/routing while the canonical order state graph remains `packages/modules/order/src/state-machine.ts`.
- **Operations:** `admin-web`, `manager-web`, `support-web`, `supplier-web`; `packages/modules/supplier/src/routes.ts` and `service.ts` implement replenishment receipt IDs, authorization and inventory application.
- **Backend:** the single Express monolith under `apps/backend/monolith`, Prisma/PostgreSQL durable truth, Redis ephemeral/session coordination, WebSocket gateway. All operational backend domains remain; no microservice decomposition proposed.
- Six removed standalone clients are **proposed removals**, not approved role-parity results. See [portfolio parity audit](APP_PORTFOLIO_PARITY_2026-11-21.md).

Source review included `AGENTS.md`, root scripts and dependency versions, frontend and operational callers, supplier route/receipt state transitions, OTP helpers and browser-cookie auth, and the Prisma schema. Cross-domain invariants were **not changed**.

## Critical journey and failure-state acceptance matrix

| Journey | Owner / existing source | Mandatory checks before release | Acceptance evidence |
| --- | --- | --- | --- |
| Food discovery and checkout | Serviceability + Buyer; `buyer-mobile`, `buyer-web`, `catalog` and `cart` | Only eligible restaurant menus; clear unavailable/closed states, address/fees/quote freshness, payment re-entry without duplicate order | Android low-end device and browser E2E; paid/COD order plus quote expiry/retry integration |
| Grocery discovery and checkout | Serviceability + Inventory + Buyer | Store within serviceable locality, available vs reserved qty, substitutions, no stale stock sold, cart mode boundary | Store A/B and out-of-stock tests, quote/checkout serviceability guard, network retry |
| Restaurant order preparation | Order Lifecycle + Restaurant; `restaurant-mobile`/`restaurant-web` | Accept/reject, ready/handoff, timeout, stale order versions; no illegal state advancement | Kitchen device flow + canonical state-machine test |
| Grocery pick, pack and receipt | Commerce Fulfilment; `picker-mobile`, `dark-store-*`, supplier routes | Barcode error, missing item, substitution, pending receipt retry, no double stock credit, **store-scoped** receipt identity | Physical scan/receipt, offline and duplicate/retry integration, stock ledger reconciliation |
| Rider offer through drop-off | Dispatch + Order Lifecycle + Mobile; `delivery-mobile` | Offer race/expiry, permission denied, stale GPS, process death, pickup/handover, food and grocery, proof, COD replay | Two-mode native device tests, dispatch race+COD/reconciliation integration |
| Support/refunds | Support + Payments + Order; `support-web`, `admin-web` | Case ownership, no double refund, permission revocation, provider uncertainty, customer communication | Role/case denial, idempotency, ledger reconciliation and audit-history tests |
| Supplier staff authentication | Security + Fulfilment; `supplier-web`, shared OTP client | Server-derived role/store, cookie+CSRF, OTP fail states, logout/revocation; no fake JWT box; receipt actions disabled on stale queue | Browser OTP success/denial, store A/B role matrix, offline/retry/duplicate receipt tests |

Every flow needs *loading, empty, failure, permission denied, offline/recovery, localization and accessible controls*. A screenshot or API method name is not test evidence.

## Adopt / test / ignore decisions

| Priority | Decision | Scope and metric | Cost/risk gate |
| --- | --- | --- | --- |
| P0 | **Adopt:** reliable two-mode quote, inventory/serviceability gates and fulfilment recovery | Track order completion, checkout failure rate, substitution rate, refund rate | No extra system, only existing monolith/contracts; test money/order/inventory invariants |
| P0 | **Adopt:** operable role-specific partner, picker, rider and supplier journeys | Track pick time, restaurant acceptance latency, dispatch-to-pickup, safe receipt retries | Preserve real business-role permissions; no duplicate clients without proven need |
| P0 | **Adopt:** transparent delivery promises; never unconditional ten-minute claim | Promised-versus-actual delivery delta, cancellation due to delay | Conservative serviceable radius and capacity guard |
| P1 | **Test:** Hindi first with optional Bhojpuri/Maithili assisted search | Search-to-add, no-result rate, comprehension/accessibility | No expensive hosted inference or voice checkout without reliable ASR, explicit cart confirmation and privacy review |
| P1 | **Test:** web fallback and connectivity recovery for low-cost Android devices | Crash-free sessions, p95 cold-start, offline retries, support contacts per 1,000 orders | Small APK/memory budgets; verify real hardware on mobile data |
| P2 | **Test:** lightweight reorder and saved grocery lists | Repeat purchases/order, retention and net contribution margin | Must not increase expensive suggestions, discount burn or out-of-stock substitutions |
| Not now | **Ignore:** standalone grocery/rider apps, dining/events, checkout bots, subscriptions and AI infrastructure | No launch KPI yet warrants these costs | Revisit only after positive incremental margin and support evidence |

**Economic priority:** contribution margin per delivered order after fulfilment, rider pay, discounts, PSP fees, returns and support cost—not vanity app count or headline delivery speed. Instrument the above KPIs using existing analytics before launching optional intelligence.

## Changes committed in this refinement

1. Root `package.json` now defines `pnpm eco` using the already present `scripts/eco.js`; `eco health` returns a failing exit code if either monolith or WebSocket probe fails. Added an isolated CLI behavior suite using a fake curl executable.
2. Retained `supplier-web` no longer offers a nonfunctional “Supplier JWT” text box. Instead it uses shared `sendLoginOtp`/`verifyLoginOtp` against existing server-derived roles, HttpOnly cookie API sessions and CSRF-protected logout. Bearer access is kept in memory for WebSocket only.
3. Supplier receiving now checks store/receipt/quantity eligibility, asks for physical receipt confirmation, persists a retry ID **before** sending a stock write, handles storage failures without sending a write and pauses writes if the receipt queue cannot be refreshed.
4. The supplier's notification action handlers are reattached after each re-render. Source-authored regression cases cover unauthed UI, OTP request and store/quantity/pending-retry receipt constraints.
5. The generated `docs/TEST_CATALOG.md` is updated for these suites.

6. An additional source-level account isolation pass added `authEpoch` to reject in-flight supplier, supply order and receipt queue responses belonging to an earlier staff session or store. On an expired/unrecognized session and successful sign-out the UI clears its operational state; the server still controls authorization.

These are **proposed source changes**, not runtime-verified behavior. The frontend checks are affordances; backend store authorization, Postgres receipt locks and idempotent stock posting remain the authority.

## Release owners, test plan and blockers

- `frontend-web-engineer`: supplier OTP screens, empty/error/permission states, keyboard accessibility; test cookie login on real browser and stale-scope failures.
- `security-reviewer`: role enumeration, OTP response handling, CSRF and HTTP cookie behavior, logout and cross-tenant leakage. Verify no tokens in persistent web storage.
- `commerce-fulfillment-engineer`: receipt claim/commit semantics, retry ID retention, stock reconciliation; require duplicate receipt and role denial integration.
- `order-lifecycle-engineer`, `payments-ledger-engineer` and `dispatch-routing-engineer`: unchanged canonical money/order/dispatch behaviors, no downgrade of existing tests.
- `mobile-platform-engineer`, `mobile-ux-engineer`, `localization-accessibility-reviewer` and `test-automation-engineer`: five APKs, two-mode physical-device flow, network loss, RTL/Indic text rendering, touch targets and foreground/background recovery.
- `devops-observability` + `qa-reliability`: exact-head `pnpm install --frozen-lockfile`, `pnpm verify`, isolated integration, Docker smoke, catalog freshness, CI runner verification and final PR diff review.

Agent profiles exist under `.opencode/agents` but were **not launched** in this GitHub-only session. The REA harness was **not run**: no authorized local runtime/MCP verification was performed. The previously observed GitHub Actions runner-allocation failure is tracked in [issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54); preserve PR #295 as draft until actual runner-backed and physical-device acceptance is recorded. Avoid reporting these authored tests as passing.

### Follow-up release checklist

1. Validate OTP sign-in/refresh/sign-out for supplier, manager, partner and admin, plus forbidden buyer or cross-store roles. Confirm browser cookie same-site deployment topology and CSRF.
2. Inject receipt API timeouts, lost responses, pending claim retries, storage-disabled browser and duplicate receipt IDs; verify **exactly one** durable stock increase or an explicit pending failure.
3. Validate Food/Grocery checkout, pickup, order tracking and support flows on low-memory Android and slow mobile data; enforce state-machine, ledger and stock invariants.
4. Run actual CI tests, document exact head SHA, failing step/issue, rollout/rollback plan and residual risks; only then consider merging.
