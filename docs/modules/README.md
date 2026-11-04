# Faltu domain module inventory

**Verified against:** `master` at commit `2d91edca5577db9f40a3914d9ff44b25ba86872e` (2026-11-04).
**Authority:** source imports and composition in `apps/backend/monolith/src/server.ts`; package manifests under `packages/modules/*`.
**Product scope:** restaurant delivery and grocery / quick commerce only.

> This file is a navigation index, not an implementation-status authority. For runtime status see [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md). Source code wins over this index. Historical REA documents are evidence snapshots, not current implementation truth.

## Runtime shape

Faltu currently composes its backend as a modular monolith:

- `apps/backend/monolith` is the HTTP composition root.
- `apps/backend/ws-gateway` handles authenticated real-time delivery through Redis.
- Domain packages live under `packages/modules/*`.
- Cross-domain orchestration belongs in the composition root; domain modules should not import sibling modules where the existing ADR boundary prohibits it.

Do not introduce microservices or duplicate role-specific business rules as part of cleanup.

## Domain packages

There are **23 package directories** under `packages/modules/*`. The monolith source currently imports **22** of those package namespaces. Importing a package does not automatically mean it owns an HTTP mount; some packages are libraries or injected capabilities.

| Package | Current evidence in composition root | Cleanup disposition |
| --- | --- | --- |
| `order` | Imported; `/orders` routes mounted | Keep — order lifecycle |
| `payment` | Imported; `/payments` routes mounted | Keep — payment, webhook and refund integrity |
| `inventory` | Imported; `/inventory` routes mounted | Keep — stock reservation and fulfilment |
| `catalog` | Imported; catalog routes composed | Keep — restaurant menus and grocery catalogue |
| `cart` | Imported; `/cart` routes mounted | Keep — checkout |
| `dispatch` | Imported; `/dispatch` routes mounted | Keep — shared rider allocation |
| `notification` | Imported; `/notifications` routes mounted | Keep — buyer, partner and rider notifications |
| `darkstore` | Imported; `/darkstore` routes mounted | Keep — grocery fulfilment |
| `supplier` | Imported; `/supplier` routes mounted | Keep backend receiving; supplier UI is a separate product decision |
| `ads` | Imported; `/ads` routes mounted | Freeze expansion; retain existing route until usage and economics are measured |
| `compliance` | Imported; `/compliance` routes mounted | Keep — operational and statutory controls |
| `payout-settlement` | Imported; `/payouts` routes mounted | Keep — partner and rider settlement |
| `returns` | Imported; `/returns` routes mounted | Keep — refunds and return lifecycle |
| `support` | Imported; `/support` routes mounted | Keep — customer and partner issue resolution |
| `map-match` | Imported; `/map-match` routes mounted | Keep only the required route/telemetry path; measure broker dependency |
| `eta` | Imported as a library/provider | Keep if used by order tracking and dispatch |
| `event-bus` | Imported as a library/consumer | Keep while active producers or consumers depend on it |
| `risk-engine` | Imported as a library | Keep required fraud/abuse rules; avoid speculative scoring layers |
| `moderation` | Imported; `/moderation` routes mounted | Keep only active support/content moderation workflows |
| `webhooks` | Imported; `/webhooks` routes mounted | Keep — partner/provider integration delivery |
| `images` | Imported by monolith | Keep required product and proof-image handling; verify each route and storage boundary |
| `config` | Imported; `/config` routes mounted | Keep — serviceability and operational configuration |
| `web-tokens` | Shared design-token package; consumed by buyer web/mobile and delivery mobile, with Metro package-export configuration | Keep — shared theme contract; not a monolith domain module |

### Important correction to previous documentation

The previous version of this index contradicted itself: it listed `supplier` and `ads` as live, then also described them as removed prototypes; it described the 23 package directories as prototype modules mounted only behind `ENABLE_PROTOTYPES`. The current composition root imports 22 domain packages and mounts the supplier and ads routes unconditionally. The old claims are not a safe basis for deletion.

The `web-tokens` directory is intentionally not imported as a backend domain module. It is actively consumed by frontend workspaces and must not be treated as dead code.

## Application surfaces

The repository tree contains 20 non-backend application workspaces:

- Buyer: `buyer-mobile`, `buyer-web`, `buyer-app`.
- Restaurant partner: `restaurant-mobile`, `restaurant-web`.
- Delivery partner: `delivery-mobile`, `delivery-app`.
- Store operations: `picker-mobile`, `picker-web`, `dark-store-mobile`, `dark-store-web`, `manager-mobile`, `manager-web`.
- Administration: `admin-mobile`, `admin-web`.
- Support: `support-mobile`, `support-web`.
- Supplier: `supplier-mobile`, `supplier-web`.
- Additional surface: `rider-web`.

This is an inventory, not a recommendation to keep every surface. See [Ecosystem cleanup plan](../cleanup/ECOSYSTEM_CLEANUP_PLAN.md) for the evidence gates and proposed dispositions. Do not delete a workspace based on file count alone.

## Product boundary

Keep only:
1. Restaurant discovery, ordering, partner operations and delivery.
2. Grocery discovery, stock, picking, packing, dispatch and delivery.
3. Shared platform capabilities required to operate those two verticals safely.

Do not add dine-in, table booking, events, travel, pharmacy, or unrelated commerce.

## Module change checklist

Before adding, splitting, moving or removing a domain package:

1. Search all source imports, package dependencies, scripts, tests, migrations and CI references.
2. Trace route mounts and injected composition-root dependencies.
3. Confirm persistent data ownership and migration/backfill consequences.
4. Update API/OpenAPI contracts and role permissions where applicable.
5. Add or update focused tests for affected consumer flows.
6. Update this index and [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md) only after code and tests establish the new state.
7. Run the repository's supported verification command, `pnpm verify`, in a real checkout.

Never remove a route or module solely because an old document labels it a prototype.
