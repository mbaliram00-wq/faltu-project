# REA API Surface Audit — Faltu (2026-10-28)

## Executive summary

This is a repository-grounded reverse-engineering audit of Faltu's **implemented API surface** and selected user-facing parity patterns inspired by public food-delivery / quick-commerce products. It does not claim access to Swiggy's private backend, internal API schemas, credentials, or production traffic. Private endpoints and undocumented mechanisms are not inferred.

The backend is a modular monolith: Express route composition in `apps/backend/monolith/src/server.ts`, module routers under `packages/modules/*/src/routes.ts`, and supporting WebSocket gateway at `:3001`. Human API documentation is `docs/API.md`, the Stage 1 route inventory is `docs/API_CONTRACT_MATRIX.md`, and the machine contract is OpenAPI 3.1 in `docs/openapi.yml` / `docs/openapi.json`, served by `GET /openapi.yaml` and `GET /openapi.json`.

## API topology

| Surface | Responsibilities | Contract / source |
|---|---|---|
| REST monolith :3000 | Auth, profile, catalog, cart, orders, payments, inventory, notifications, dispatch, support, returns, compliance, payouts, partner operations | `apps/backend/monolith/src/server.ts`; `docs/API_CONTRACT_MATRIX.md` |
| WebSocket gateway :3001 | Authenticated live events / order status fan-out | `apps/backend/ws-gateway/*`; separate from OpenAPI HTTP contract |
| OpenAPI | Machine-readable route and schema contract | `docs/openapi.yml`, `docs/openapi.json` |
| API contract gate | Detects contract / source / matrix drift | `docs/scripts/check-api-contract.mjs`; command `pnpm check:api-contract` |

## Domain map

| Domain | Examples of implemented routes | Main controls to verify |
|---|---|---|
| Identity | `POST /auth/otp/send`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout` | OTP attempt/resend limits, single-use refresh, revocation, account state, cookie CSRF |
| Catalog and partner operations | `GET /stores`, `GET /stores/:storeId/products`, `PATCH /stores/:storeId/intake`, add-ons, categories, staff, reports, support cases | Store ownership verified against DB, payload type/range validation, role separation |
| Orders / fulfillment | `POST /orders`, `PATCH /orders/:id/status`, delivery proof endpoints, COD ledger, returns | State machine, ownership, assigned-rider check, proof gate, idempotency and inventory coupling |
| Payments / financial operations | `POST /payments/checkout`, `POST /payments/webhook`, refunds, payouts and reconciliation | Webhook signature, amount from trusted server state, idempotent ledgers, restricted staff roles |
| Inventory | `GET /inventory/:storeId`, restock/count/reserve/release/consume | DB-backed store authorization, atomic stock updates, durable operation journal and idempotency |
| Notifications / support | `/notifications/*`, `/support/*`, `/returns/*` | Object ownership, state transitions, private message data, limited operational access |
| Observability | `GET /health`, `GET /healthz`, `GET /readyz`, `GET /metrics` | Liveness vs readiness separation; ensure metrics access matches deployment threat model |

Treat `docs/API_CONTRACT_MATRIX.md` and source code as the working route inventory. Before adding a client endpoint, confirm the method/path is actually mounted; roadmap material and older app specifications are not proof of a live endpoint.

## Findings

### F1 — Boolean request coercion could invert operator intent (fixed in this branch)

**Evidence:** `packages/modules/catalog/src/routes.ts` used JavaScript `Boolean(value)` on client-supplied values for add-on `active`, staff `active`, category `listed`, and `rushHourActive`. In JSON, the string `"false"` is truthy, so a client accidentally sending a string can enable a setting instead of disabling it.

**Change:** These mutation endpoints now require actual JSON booleans and return a validation error for strings/numbers/null. The patch also bounds category `sortOrder` to an integer from -10000 to 10000 and `rushHourExtraMinutes` to an integer from 0 to 180.

**Regression tests:** `packages/modules/catalog/src/routes.auth.test.ts` covers string-boolean rejection, an explicit `false` add-on update, and out-of-range rush-hour duration.

### F2 — Role and tenant boundaries must be enforced server-side (partially evidenced as implemented)

**Evidence:** `packages/modules/catalog/src/routes.ts` has `canManageCatalogStore` and verifies partner ownership from `Store.partnerId`; manager access uses an active persisted `Staff` mapping. `packages/modules/inventory/src/routes.ts` similarly uses DB-backed partner ownership and persisted staff mapping in `canManageStore`. Do not rely on a client-provided `storeId` claim alone for tenant authorization.

**Remaining review:** Continue table-driven tests for every route family (add-on IDs, staff IDs, store support-case IDs, reports, inventory mutations) using an owner, unrelated partner, unassigned staff member, inactive staff member, and admin. Assert both response code and that no mutation query runs on denial.

### F3 — Human-readable API docs need continuous synchronization

**Evidence:** `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`, and `docs/openapi.yml` are separate artifacts. The repository provides `pnpm check:api-contract` and `bash docs/scripts/check-docs.sh` to reduce drift. The route matrix is the best starting point for an inventory, but any contradictory legacy paragraphs should be corrected rather than treated as live API truth.

**Action:** Run the contract check with this change and update OpenAPI schemas for any newly tightened request-field constraints where those operations have schemas. Keep client examples in sync.

## Public product-pattern mapping (not private API cloning)

For a food-delivery / quick-commerce product, user-visible workflows map into Faltu domains as follows:

| User-visible pattern | Faltu implementation boundary | Recommended API behavior |
|---|---|---|
| Browse store/menu/product | Catalog | Bounded pagination, availability and serviceability explained by backend, listed items only for customer reads |
| Partner accepts / pauses orders | Catalog + Order | Partner must own outlet; explicit boolean/enum validation; server chooses legal state transitions |
| Picker substitute / short-pick | Order + Inventory | Same-category/range checks, auditable change, total/payment consistency, idempotent stock writes |
| Rider picks up / delivers | Dispatch + Order proof | Assigned rider only; order lifecycle is server-enforced; DELIVERED requires verified proof |
| Payment / refund / COD | Payment + Order COD ledger | PSP/webhook verification, replay-safe ledger, no client-controlled authoritative totals |
| Support / return | Support + Returns | Case and order ownership checks; constrained state transitions; audit trail |

These are product/API behavior mappings based on the repository. They are not assertions about Swiggy's private route names or server design.

## Verification

Run from the repository root:

```bash
pnpm check:api-contract
pnpm --filter @faltu/modules/catalog exec vitest run src/routes.auth.test.ts
pnpm typecheck
pnpm test
pnpm test:integration
```

This audit was performed through the connected repository source. The commands above are the expected local/CI verification sequence; they are not represented as having run locally from this audit environment. Use the linked CI run to verify the pushed changes.

## Next priorities

1. Apply the strict request-type and range validation changes in F1.
2. Expand tenant-isolation tests over each route family, especially object-ID routes and support-case mutations.
3. Make the contract check catch more request-schema drift, not just path/operation-id drift.
4. Add API contract tests for common negative cases: missing auth, wrong role, foreign tenant, malformed enum/UUID, malformed booleans/numbers, idempotency replay, and invalid order state.
5. Only expose privileged financial and identity mutations in production after the deployed configuration, provider setup, and step-up controls have been verified.
