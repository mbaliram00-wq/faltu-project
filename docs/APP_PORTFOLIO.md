# Faltu application portfolio

**Last Updated:** 2026-11-23  
**Status:** Partial — [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295) was merged on 2026-11-22; exact-head CI, browser, database and device acceptance remain unverified.

## Product boundary

Faltu serves two buyer-facing verticals only: restaurant food delivery and grocery / quick commerce. No dine-in, table booking, pharmacy, travel, events or unrelated marketplace verticals.

## What is publicly observable about Swiggy

**Source review date: 2026-11-21.** These are public product/listing observations, not Swiggy's private system architecture.

| Observed or documented fact | Public evidence | Faltu implication / design choice |
|---|---|---|
| Swiggy presents food delivery and Instamart within its main buyer product, **and also markets a standalone Instamart app**. | [Swiggy — Our Businesses](https://www.swiggy.com/corporate/our-business/); [Swiggy — standalone Instamart announcement](https://www.swiggy.com/corporate/press-release/swiggy-instamart-expands-to-75-cities-to-launch-a-parallel-standalone-app/) | Keep **one Faltu buyer app** initially to reduce acquisition, engineering and maintenance cost. This is a Faltu launch choice, not a claim that Swiggy has no separate Instamart app. |
| Swiggy publishes a dedicated restaurant partner app for restaurant operations. | [Swiggy Partner App — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp&hl=en_IN) | Keep dedicated Faltu restaurant partner experiences; do not mix kitchen work into buyer screens. |
| Swiggy publishes both a general Delivery Partner App **and a separate Instamart Delivery Partner App**. The public listings do not prove identical dispatch or onboarding workflows. | [Delivery Partner — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.deliveryapp&hl=en_IN); [Instamart Delivery Partner — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.deliveryapp.instamart&hl=en_IN) | Keep **one Faltu rider app for both verticals** only while its actual dispatch, pickup, COD and proof-of-delivery flows are verified for both order types. This is a deliberate low-cost Faltu simplification. |
| Swiggy publicly lists an Instamart dark-store operations app, and publicly describes the picker role. | [IM Retails Tasks — Google Play](https://play.google.com/store/apps/details?id=com.swiggy.swiggyvendorapp); [Swiggy Instamart store jobs](https://storejobs.swiggy.com/) | Preserve dark-store and picker operations in Faltu. The listings do not establish how Swiggy divides all internal picker/packer/manager functions across apps. |

### What is unknown or inferred

The public sources above do not establish Swiggy's full internal app count, codebase boundaries, privileged admin and support tools, or database/deployment topology. No such private internals are inferred here. Faltu's retained roles are selected based on Faltu's own code, operational workflows, security separation and launch economics. Research does **not** authorize copying Swiggy assets, exact screens, source code or branding.

## Retained Faltu applications

| Surface | Workspace | Why it remains |
|---|---|---|
| Customer | `apps/buyer-mobile` | The primary native buyer experience for food and grocery. |
| Customer web | `apps/buyer-web` | Existing buyer web experience; useful browser fallback and acquisition surface. |
| Restaurant partner / kitchen | `apps/restaurant-mobile`, `apps/restaurant-web` | Real partner workflows: order intake, accept / prep / ready, menu and outlet management; mobile and desktop/tablet usage differ. |
| Rider | `apps/delivery-mobile` | The actual rider app. One rider workflow can serve orders from both verticals. Shared rider domain logic stays in `apps/delivery-app`. |
| Dark-store operations | `apps/dark-store-mobile`, `apps/dark-store-web` | Store-scoped operational console for order visibility, inventory, dispatch and supply tasks. |
| Picker / packer | `apps/picker-mobile` | Handheld fulfilment workflow, distinct from store manager/partner operations. |
| Support | `apps/support-web` | Substantive support case console; support staff do not need a second thin native shell today. |
| Manager | `apps/manager-web` | Existing facility-level manager console. This remains separate from the central admin surface. |
| Admin | `apps/admin-web` | Existing central operations and privileged administration console. |
| Supplier receiving | `apps/supplier-web` | Retain until a reviewed replacement exists: its replenishment request/receipt flows are absent from other retained clients. The merged source replaces the misleading token input with role-bound OTP/cookie login, disables stale/cross-store receipt actions and keeps server authorization/idempotency authoritative. Browser and stock-reconciliation acceptance are pending. |

Shared code, not deployable apps: `apps/buyer-app` and `apps/delivery-app` remain domain packages used by client surfaces.

## Removed standalone client workspaces

The six clients below were removed from the source tree by merged PR #295. Their removal is **not** evidence of operational parity: unique role actions and fallback journeys still require verification on retained clients.

| Removed workspace | Source disposition | Outstanding acceptance and rationale |
|---|---|---|
| `apps/admin-mobile` | Removed; parity unverified | This is a real privileged native operations client with order, refund, dispatch and configuration actions—not merely a placeholder. Admin Web exposes overlapping APIs; validate action-level parity and safe access before release. |
| `apps/manager-mobile` | Removed; parity unverified | Five-tab facility operations UI without a committed Android project. Manager Web has overlapping order, stock, dispatch and configuration actions; confirm no unique staff flow is lost. |
| `apps/support-mobile` | Removed; parity unverified | This client contains substantive order, refund, case, welfare and alert screens. Support Web covers related core actions, but parity of escalation, refund safety and offline/retry behavior requires explicit acceptance. |
| `apps/supplier-mobile` | Removed; parity unverified | A functional native supplier surface with orders/pricing/statements; its supporting web client is retained because it includes the essential replenishment and receiving operations. Validate role-parity and device usage before retiring native. |
| `apps/picker-web` | Removed; parity unverified | A working picker web client exists, but handheld picking and scanning are prioritized in the richer picker mobile client. Confirm all critical fallback, substitution and scan/reconciliation workflows. |
| `apps/rider-web` | Removed; parity unverified | Existing web offers/earnings/welfare UI is superseded by the retained rider mobile client. Verify offer actions, earnings provenance, GPS, and welfare/notification coverage before retiring web. |

## What this change does not remove

- No backend module, HTTP route, database table, API contract, inventory logic, supplier capability or role is deleted.
- The supplier backend module and supplier-web receiving console both remain. Replacing the console requires reviewed request/receipt idempotency, stock reconciliation and role authorization, not a direct stock adjustment shortcut.
- The manager, admin, support, partner, picker and rider responsibilities remain distinct. Their screens are not collapsed into one broad staff application.
- No user, order, financial or operational data migration is required by this client-workspace reduction.

## Verification and acceptance

The per-role evidence and unresolved parity checks are recorded in [the application portfolio acceptance audit](audit/APP_PORTFOLIO_PARITY_2026-11-21.md). The dated [Swiggy/Faltu delivery workflow benchmark](audit/SWIGGY_FALTU_ECOSYSTEM_REFINEMENT_2026-11-21.md) identifies documented public competitor features, repo-backed Faltu code, missing acceptance and adopt/test/ignore decisions.

This consolidation updates workspace manifests, lockfile importers, Make targets, current setup/workspace documentation, coverage policy, test catalog and GitHub Actions app matrices. It does not prove the resulting code has built.

Required before release (the source change has already merged):

1. `pnpm install --frozen-lockfile`
2. `pnpm check:workspace`, `pnpm check:docs`, `pnpm check:monorepo`
3. `pnpm verify` and the PostgreSQL/Redis integration suite
4. Build all five retained Android debug APKs and inspect artifacts
5. Install and verify buyer, partner, rider, dark-store and picker apps on representative Android devices
6. Prove that eliminated web/mobile clients do not contain unique launch-critical workflows: compare privileged admin/refund guards, manager inventory actions, support case resolution, rider offers and picker scan/reconciliation. Independently test supplier-web replenishment creation, receipt retries/deduplication, stock reconciliation and supplier-role isolation against retained clients and API controls

A generated workflow, an authored test or a source diff is not a successful execution result. Record the exact commit SHA and runner logs before calling any gate passed.
