# Faltu application portfolio

**Last Updated:** 2026-11-21  
**Status: Implemented** — portfolio decision recorded; builds, tests and device acceptance remain pending.

## Product boundary

Faltu serves two buyer-facing verticals only: restaurant food delivery and grocery / quick commerce. No dine-in, table booking, pharmacy, travel, events or unrelated marketplace verticals.

## What is publicly observable about Swiggy

| Fact | Public evidence | Faltu implication |
|---|---|---|
| The Swiggy customer product exposes food delivery and Instamart grocery/quick-commerce within its customer app. | [Swiggy — Our Businesses](https://www.swiggy.com/corporate/our-business/) | Keep one Faltu buyer app and one customer account/cart/checkout experience with clearly separated food and grocery fulfilment rules. |
| Swiggy publishes a dedicated Restaurant Partner App for business management, menu maintenance, performance insights and kitchen operations. | [Swiggy Partner App — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp&hl=en_IN) | Keep a dedicated Faltu Partner experience; do not mix kitchen work into the buyer app. |
| Swiggy publishes a Delivery Partner App which serves delivery work across food and Instamart. | [Swiggy Delivery Partner App — Google Play](https://play.google.com/store/apps/details?id=in.swiggy.deliveryapp&hl=en_IN) | Keep one Faltu rider app for restaurant and grocery deliveries, not separate food-rider and grocery-rider clients. |

### What is not established by public evidence

The sources above do not reveal Swiggy's internal application topology for dark-store associates, pickers, packers, support, managers or administrators. Faltu's role separation below is based on its own source code, operational requirements and app-maturity evidence—not on an assertion that Swiggy uses the same internal apps.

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

Shared code, not deployable apps: `apps/buyer-app` and `apps/delivery-app` remain domain packages used by client surfaces.

## Removed standalone client workspaces

| Removed workspace | Decision | Evidence-based reason |
|---|---|---|
| `apps/admin-mobile` | Remove | Thin admin shell; the substantive admin console is `admin-web`. |
| `apps/manager-mobile` | Remove | Thin shell, no committed Android project and no distinct mobile-only manager value demonstrated; retain `manager-web`. |
| `apps/support-mobile` | Remove | Thin, unintegrated shell; support case operations already have a substantive web console. |
| `apps/supplier-mobile` | Remove for now | Thin Phase-3/B2B intake surface. Supplier workflow is not part of the launch buyer product. |
| `apps/picker-web` | Remove | Thin web twin of the handheld picker workflow. Keep the mobile-first picker client. |
| `apps/rider-web` | Remove | Thin viewer duplicating the actual rider workflow in `delivery-mobile`; shared domain logic remains. |
| `apps/supplier-web` | Remove for now | Thin supplier intake surface; defer both supplier UIs until the B2B workflow has a complete product, operations and authorization plan. |

## What this change does not remove

- No backend module, HTTP route, database table, API contract, inventory logic, supplier capability or role is deleted.
- The supplier backend module remains available for controlled internal workflows and a later supplier portal project.
- The manager, admin, support, partner, picker and rider responsibilities remain distinct. Their screens are not collapsed into one broad staff application.
- No user, order, financial or operational data migration is required by this client-workspace reduction.

## Verification and acceptance

This consolidation updates workspace manifests, lockfile importers, Make targets, current setup/workspace documentation, coverage policy, test catalog and GitHub Actions app matrices. It does not prove the resulting code has built.

Required before merge/release:

1. `pnpm install --frozen-lockfile`
2. `pnpm check:workspace`, `pnpm check:docs`, `pnpm check:monorepo`
3. `pnpm verify` and the PostgreSQL/Redis integration suite
4. Build all five retained Android debug APKs and inspect artifacts
5. Install and verify buyer, partner, rider, dark-store and picker apps on representative Android devices

A generated workflow, an authored test or a source diff is not a successful execution result. Record the exact commit SHA and runner logs before calling any gate passed.
