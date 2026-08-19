# Faltu Modules

**Last Updated:** 2026-07-25
**Status: Implemented**

> Stage 1 is a **modular monolith**. Domain packages live under `packages/modules/*` and are mounted on `@faltu/monolith`.
> Standard: [../standards/module-documentation.md](../standards/module-documentation.md) · Layout: [../BACKEND_CANONICAL.md](../BACKEND_CANONICAL.md) · Live map: [../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md)

---

## How modules fit

```mermaid
flowchart TB
  subgraph edge [apps/backend]
    M[monolith :3000]
    W[ws-gateway :3001]
  end
  subgraph domain [packages/modules]
    O[order → /orders]
    P[payment → /payments]
    I[inventory → /inventory]
    N[notification → /notifications]
    X[dispatch → /dispatch]
    C[catalog → /stores + /catalog/search]
    K[cart → /cart]
    F[config → /config]
  end
  subgraph shared [packages]
    U[utils]
    D[db]
    T[types]
  end
  M --> O & P & I & N & X & C & K & F
  O & P & I & X & C --> D & U & T
  N --> U & D
  K & F --> U
  M --> U & D
  W --> U
```

**Composition rule (Stage 1):** modules do not import each other. Monolith injects stock hooks + `onStatusChange` (notifications/WS). Payment→order advance is wired at the payment composition root.

---

## Domain modules (HTTP)

| Module | Package | Mount | Doc | One-liner |
| --- | --- | --- | --- | --- |
| Order | `@faltu/modules/order` | `/orders` | [order.md](./order.md) | Create/list/get + status machine + OrderEvent |
| Payment | `@faltu/modules/payment` | `/payments` | [payment.md](./payment.md) | Checkout + idempotent confirm + webhook |
| Inventory | `@faltu/modules/inventory` | `/inventory` | [inventory.md](./inventory.md) | Level GET; reserve/release/consume internal |
| Notification | `@faltu/modules/notification` | `/notifications` | [notification.md](./notification.md) | Durable inbox; order status writes |
| Dispatch | `@faltu/modules/dispatch` | `/dispatch` | [dispatch.md](./dispatch.md) | Manual assign + PACKED queue |
| Catalog | `@faltu/modules/catalog` | `/stores`, `/catalog/search` | [catalog.md](./catalog.md) | Stores + Postgres product search |
| Cart | `@faltu/modules/cart` | `/cart` | [cart.md](./cart.md) | Redis cart + checkout |
| Config | `@faltu/modules/config` | `/config` | [config.md](./config.md) | Feature flags, cities, serviceability, promos |

## Shared packages (no mount)

| Package | Doc | One-liner |
| --- | --- | --- |
| `@faltu/utils` | [utils.md](./utils.md) | JWT, env, AppError, Pino, Zod validate |
| `@faltu/db` | [db.md](./db.md) | Prisma client + schema |
| `@faltu/types` | [types.md](./types.md) | `OrderStatus`, paisa helpers |

## Prototype modules (ENABLE_PROTOTYPES-gated unless noted; docs are skeletal)

| Module | Package | Mount | Doc |
| --- | --- | --- | --- |
| Supplier | `@faltu/modules/supplier` | `/supplier` | [supplier.md](./supplier.md) |
| Kitchen | `@faltu/modules/kitchen` | `/kitchen` | [kitchen.md](./kitchen.md) |
| Pharmacy | `@faltu/modules/pharmacy` | `/pharmacy` | [pharmacy.md](./pharmacy.md) |
| Subscriptions | `@faltu/modules/subscriptions` | `/subscriptions` | [subscriptions.md](./subscriptions.md) |
| Gourmet | `@faltu/modules/gourmet` | `/gourmet` | [gourmet.md](./gourmet.md) |
| Private labels | `@faltu/modules/private-labels` | `/private-labels` | [private-labels.md](./private-labels.md) |
| Retail media | `@faltu/modules/retail-media` | `/retail-media` | [retail-media.md](./retail-media.md) |
| Shopping assistant | `@faltu/modules/shopping-assistant` | `/assistant` | [shopping-assistant.md](./shopping-assistant.md) |
| SCIM | `@faltu/modules/scim` | `/scim/v2` (`SCIM_TOKEN`) | [scim.md](./scim.md) |
| Pickpath | `@faltu/modules/pickpath` | `/pickpath` | [pickpath.md](./pickpath.md) |
| Robotics | `@faltu/modules/pickpath` (robotics leg) | `/robotics` | [pickpath.md](./pickpath.md#robotics) — AMR fleet (AmrFleetService), tier planning, predictive maintenance |
| Map-match | `@faltu/modules/map-match` | `/map-match` | [map-match.md](./map-match.md) |
| BNPL | `@faltu/modules/bnpl` | `/bnpl` | [bnpl.md](./bnpl.md) |
| DR | `@faltu/modules/dr` | `/dr` | [dr.md](./dr.md) |
| Dark store | `@faltu/modules/darkstore` | `/darkstore` | [darkstore.md](./darkstore.md) |
| Experiments | `@faltu/modules/experiments` | `/experiments` | [experiments.md](./experiments.md) |
| Passkey | `@faltu/modules/passkey` | `/auth/passkey` | [passkey.md](./passkey.md) |
| ETA | `@faltu/modules/eta` | library | [eta.md](./eta.md) |
| Risk engine | `@faltu/modules/risk-engine` | library | [risk-engine.md](./risk-engine.md) |
| Event bus | `@faltu/modules/event-bus` | library | [event-bus.md](./event-bus.md) |
| Trusted OTP | `@faltu/modules/trusted-otp` | library | [trusted-otp.md](./trusted-otp.md) |
| Web tokens | `@faltu/modules/web-tokens` | library | [web-tokens.md](./web-tokens.md) |

## End-to-end Stage 1 path

```text
1. POST /orders                 → CREATED (+ HARD reserve when wired)
2. POST /payments/checkout      → PENDING
3. POST /payments/:id/confirm   → CONFIRMED → order PAYMENT_CONFIRMED (monolith hook)
4. PATCH /orders/:id/status     → ops path → DELIVERED (consume) or RETURNED (release)
5. GET /notifications           → buyer ORDER_STATUS rows (also Redis → ws-gateway)
6. GET /inventory/:store/:product
```

Or: `pnpm demo:e2e` / `pnpm ws:smoke`. Demo IDs: [../ONBOARDING.md](../ONBOARDING.md) · [../API.md](../API.md).

## Beyond the spine (no dedicated doc page — prototypes)

40 packages live under `packages/modules/*`; only the 8 above have full doc pages (Stage 1 spine + config). The rest are
🧪 prototypes (in-memory `mem*Kv`, heuristic seams) — mounted only with `ENABLE_PROTOTYPES=true`, documented per-row in
[../IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md): `returns`, `compliance`, `payout-settlement`, `eta`,
`event-bus`, `map-match`, `moderation`, `darkstore`, `trusted-otp`, `webhooks`, `passkey`,
`risk-engine`, `scim`, `policy`, `shopping-assistant`, `experiments`, `dr`, `pickpath`, `images`,
`supplier`, `kitchen`, `pharmacy`, `subscriptions`, `gourmet`, `bnpl`, `retail-media`, `private-labels`
(removed 2026-08: `ads`, `partners`, `private-label`, `web-tokens`, `feature-flags`, `mcp-gateway` — zero consumers).
Do not invent paths for picker / user / search / fraud services — none exist.

## Adding a domain module (this repo)

1. Scaffold `packages/modules/<name>` with layering files + `exports` → `dist`.
2. Covered by `pnpm-workspace.yaml` glob `packages/modules/*`.
3. Export `*Routes` from `index.ts`.
4. `app.use('/<path>', *Routes)` in monolith `server.ts`.
5. OpenAPI + API.md + matrix + `pnpm check:api-contract`.
6. Write `docs/modules/<name>.md` using the Faltu outline.
7. List in this index + IMPLEMENTATION_STATUS + MONOREPO.
