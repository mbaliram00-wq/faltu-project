# Authorization Guide

**Last Updated:** 2026-11-17
**Status: Partial** — Stage 1 owner-or-admin Implemented; full RBAC/ABAC/ReBAC Planned (ADR-026).

> **AuthN:** [AUTHENTICATION.md](./AUTHENTICATION.md) · **API:** [API.md](./API.md) · **Code:** module `routes.ts` files under `packages/modules/*`

> **Important freshness note (2026-10-29):** this guide's Stage 1 resource matrix below is historical and is not a complete description of current authorization. Current behavior includes route-specific role allowlists, database-backed store ownership/staff checks, and proof-gated delivery. Verify against the mounted route and service code before relying on any older matrix row. The role allowlist is not a role-grant mechanism: OTP sign-in only accepts the role already stored for the user.

---

## 1. Stage 1 model

| Concept | Implementation |
| --- | --- |
| Role strings accepted by dev-login | `buyer`, `rider`, `picker`, `packer`, `partner`, `store`, `ops`, `manager`, `admin`, `supplier`, `kitchen`, `pharmacy`, `pharmacist`, `finance`, `support` (server `ALLOW_ROLES`) |
| Session model | Random opaque bearer token resolved through Redis; the role is revalidated against the current account record. |
| Helpers | `requireRole(...roles)` exists in `@faltu/utils/auth` (available; routes primarily use ownership checks) |
| Ownership | Resource `buyerId` / payment owner must match `user.sub` unless `admin` |

### Current HTTP session entitlement check

The monolith's authenticated-request guard loads the current `User.deletedAt` and `User.role` from PostgreSQL. If the current role differs from the role bound to the opaque Redis session, the request is rejected with 401 and the login's session family is revoked. Role changes therefore require re-authentication; a stale access or refresh credential cannot retain or silently refresh the prior privilege context.

Store-scoped roles additionally require an active Staff assignment for the session's exact store. Partner access requires current `Store.partnerId` ownership for the selected outlet. Client role/store hints never grant access.

## 2. Resource matrix (live HTTP)

| Resource | Action | Rule |
| --- | --- | --- |
| Order create | `POST /orders` | Authenticated; `buyerId` forced to `user.sub` |
| Order get | `GET /orders/:id` | Owner **or** `admin`; else **404** (not 403) |
| Order list | `GET /orders` | Non-admin: only own; admin: optional `buyerId` query |
| Order status | `PATCH /orders/:id/status` | Owner **or** `admin`; else **404**. `actorId` = `user.sub` on `OrderEvent` |
| Payment checkout | `POST /payments/checkout` | Authenticated; `userId` set from `user.sub` |
| Payment get / confirm | `GET` / `POST …/confirm` | Owner (`payment.userId`) **or** `admin`; else **404** |
| Inventory read | `GET /inventory/:storeId` / `.../:productId` | Admin; owning partner (`Store.partnerId`); active manager/supplier Staff assignment for the exact store. |
| Inventory writes | Restock, count, reserve/release, consume/promote, soft-hold, adjustments, summary and reconciliation | Admin; owning partner; active manager/supplier Staff assignment for the exact store. Each route calls the DB-backed `canManageStore` guard. |

**Important:** failed ownership on get/list/status often surfaces as `404 NOT_FOUND` (not 403) to avoid leaking existence.

**Remaining authorization work:**

1. Complete and continuously test the mounted-route × role × resource matrix; this guide is a summary, not a substitute for route guards.
2. Full fine-grained ReBAC / relationship policy remains planned under ADR-026.
3. Keep privileged role provisioning, cross-store realtime scope and financial operations behind explicit, audited server-side checks.

## 3. Forbidden response

When `requireRole` fails:

```json
{ "error": { "code": "FORBIDDEN", "message": "Insufficient permissions" } }
```

HTTP **403**.

## 4. Planned multi-app roles

Target roles (product/docs — not all enforced in Stage 1 code):

| Role | Surfaces (Planned) |
| --- | --- |
| buyer | buyer-app |
| rider | delivery-app |
| picker / packer | picker-packer-app |
| partner | partner-app |
| manager / admin | manager-app, admin-app |
| support | support-agent-app |
| supplier | supplier-app |

Full ReBAC: [ADR-026](./adr/026-authorization-rbac-abac-rebac.md).

## 5. Enforcement points

```text
HTTP → expressAuth → requireAuth → route handler → service/repository
```

Add new checks **in the route or service**, never only in the client.

## 6. Audit

Order transitions append `OrderEvent` with `actorId` ([ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md)). Prefer recording the authenticated `sub` as actor.

## 7. Testing authorization

| Case | Expect |
| --- | --- |
| No token on `/orders` | 401 |
| Buyer A reads buyer B order | 404 |
| Admin reads any order | 200 |
| Wrong role for future admin-only routes | 403 via `requireRole` |

## 8. References

- [SECURITY.md](./SECURITY.md)
- [CONTEXT.md](./CONTEXT.md) (role vocabulary)
- [PRIVACY.md](./PRIVACY.md)


## Stage 1 order transitions

- **Buyer:** may only `PATCH` to `CANCELLED` when the state machine allows.
- **Partner:** for restaurants/menu stores, accept/prep/ready transitions; for grocery/dark stores, permitted acceptance, cancellation and dispatch/ops actions only — no floor transitions (`PICKING`, `PACKING`, `PACKED`).
- **Picker:** may claim `STORE_ACCEPTED → PICKING`; only the picker recorded in `Order.pickerId` may progress that order or write its picklist quantities/substitutions.
- **Packer:** may complete the packing transition only after a picker has claimed the order; cannot start a pick or edit picklist quantities.
- **Rider:** `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `FAILED_DELIVERY` through the assigned-delivery and proof gates.
- **Kitchen:** restaurant/menu-store accept and preparation workflow; no grocery dark-store floor actions. Restaurant partners retain the corresponding menu-store prep transitions; this exception does not apply to grocery stores.
- **Manager:** store acceptance, permitted cancellation, inventory and dispatch/ops actions for the matching store; floor progress is read-only.
- **Support:** list all orders/payments; cancel / refund / refund-advice. A confirmed-payment cancellation and an explicit refund require a refund-intent support case linked to the exact order and in OPEN or RESOLVED state; the server validates the case.
- **Supplier:** store-specific inventory and replenishment actions only with an active Staff assignment for the exact store; the session `storeId` is not sufficient authorization proof.
- **Admin:** any legal transition.
- **List filter:** optional `?status=` on `GET /orders`.

## Authorization audit update — 2026-10-29

- **Payout creation is admin-only.** Support retains settlement/reconciliation visibility but cannot initiate a payout through `POST /payouts/payout`; money movement is a separate privilege from support case handling.
- **Settlement recipient is authoritative.** When a payout includes `settlementId`, caller-supplied `payeeId` or `payeeType` must match the settlement. Mismatch returns 409 `PAYOUT_PAYEE_MISMATCH` before a payout ledger row or PSP request is created.
- **Role vocabulary caveat:** dark-store site recommendations accept `admin` and `ops`, but `ops` is absent from the older canonical role table. OTP `acceptRoles` only constrains sign-in to the role already stored on the existing account; it does not grant `ops`. Confirm the provisioning path and add a documented role assignment procedure before treating `ops` as a generally available role.
- **Remaining payout release blocker:** the route still accepts `accountSnapshot` from the caller. This change narrows who can initiate payouts and prevents settlement/payee mismatch, but does **not** prove that the Razorpay fund-account ID is tied to a verified beneficiary record. Do not enable real PSP payouts until that binding is enforced server-side and covered by integration tests.
- **Live PSP payout is disabled at the code boundary until verified beneficiary mapping exists.** The request may not supply `razorpayFundAccountId`; service returns 409 `PAYOUT_DESTINATION_UNVERIFIED` before creating a payout ledger row. The payout route has no PSP injection, and the shared Razorpay payment provider no longer exposes `createPayout`.


## Ops authorization boundaries — 2026-10-29

This is a **scoped** source-backed matrix for sensitive operational surfaces, not the complete mounted-route matrix tracked in issues #25 and #32.

| Surface | Current source-enforced boundary | ops behavior |
| --- | --- | --- |
| GET /darkstore/recommendations | Requires authentication; route allowlist is admin, ops. | Allowed |
| /map-match/status, /tracks/:riderId, /track/:trackId, POST /match | The route guard allows only admin and ops. Track reads and replays are platform-wide in the current module. | Allowed |
| GET /dispatch/queue | Allowlist is admin, partner, manager, support, plus rider; ops is not included. | Denied today; do not widen without an explicit scope decision |
| WebSocket ops:fleet | Global GPS is restricted to admin, ops, support; store-scoped managers must not receive global rider GPS. | Allowed for global operational roles only |
| WebSocket ops:orders | Admin/ops/support receive global order events. The scoped allowlist (manager, picker, kitchen, partner, supplier) must present a server-issued storeId and only receive events whose payload storeId matches. Legacy `store` role tokens are denied shared order events until their scope is backed by a live DB assignment. | Scoped by token storeId |

### Role provisioning is not role granting

- ALLOW_ROLES is a vocabulary check, not a privilege-grant mechanism. OTP acceptRoles constrains sign-in to the role already stored for the account.
- /auth/dev-login is hidden by default and can be enabled only when `NODE_ENV=development` and `AUTH_DEV_LOGIN=1`. Test, staging and production must keep it disabled. It verifies any supplied role hint against the database role; it does not promote an account.
- /me profile edits only accept name and email. No production route for self-service ops/finance role grants was found in the inspected monolith routes.
- The trusted provisioning/lifecycle process for ops and finance remains **unverified / undocumented**. Until a reviewed workflow exists, privilege assignment must remain restricted to a trusted, audited operator process; never accept a role grant from a client request.

### Cross-store realtime metadata risk

The earlier source review found that ops:orders subscriptions were role-only and exposed order identifiers/lifecycle transitions across stores. On this branch, the mitigation adds storeId to status/substitution event payloads and filters ops:orders fan-out by the authenticated token storeId for store-scoped roles. Admin/ops/support retain global visibility. The WebSocket fleet channel has also been narrowed to admin/ops/support; store-scoped manager sessions no longer receive global rider GPS. This is an implementation on the PR branch, **not yet a verified release** until latest-head CI passes.

**Risk decision:** Keep PR #48 in draft pending CI. Follow-ups remain: ensure every producer sending to ops:orders carries a server-derived storeId; ensure partner and store consoles have the expected polling/reconciliation fallback; decide whether store-scoped roles need scoped GPS rather than global fleet access; and complete the mounted-route × role × resource matrix. The inspected order-event path exposes order IDs and lifecycle metadata, not full order contents or buyer PII.


### Legacy `store` role and realtime scope

The role vocabulary still accepts `store` for compatibility, but the shared authentication policy does not classify it as `STORE_SCOPED_ROLES`, and current OTP/dev-login issuance does not attach a DB-verified `storeId` for that role. The WebSocket gateway therefore does **not** allow `store` sessions onto shared `ops:orders` events, even if an old session presents a `storeId` claim. The session may still use its own `user:{sub}` channel. Re-enable shared order events only after defining and testing a canonical, database-backed store assignment for this role.


## Grocery floor ownership (2026-11-02)

The dark-store partner/manager console is an operations surface, not a substitute picker app. It may display order status, timeline and server-reported pick progress, but it does not start picks, change picked quantities, substitute products or mark orders packed. Those actions belong to the dedicated Faltu Picker workflow.

- A picker claims a `STORE_ACCEPTED` order through the status transition that records `Order.pickerId`. A second picker cannot progress that task.
- Picklist writes require role `picker`, status `PICKING`, and `Order.pickerId === auth.sub`. The service also enforces the same ownership before returning substitution candidates or applying a substitution.
- A packer can seal a claimed floor order through the permitted packing transition, but cannot claim an order or write pick quantities. An unclaimed order cannot be packed by a packer.
- Partner and manager sessions may continue permitted store acceptance, cancellation, inventory and dispatch work; they cannot perform floor-stage transitions.
- These checks are enforced in the order access/service layer. Hiding controls in a client is supplementary UX, not the authorization boundary.
## WebSocket live entitlement enforcement — 2026-11-02

- The gateway resolves the opaque access-session record, checks the shared session-family revocation key, and verifies that the database role still matches the session role before opening a socket.
- Store-scoped roles require a current active Staff assignment for the exact token store. Partner sockets require current ownership of the exact store. Deleted users, missing sessions, changed role/store claims, revoked session families, malformed records and database/Redis failures are denied.
- Established sockets are revalidated on a bounded interval (3 seconds by default). A missing session id, denied entitlement, or authorization timeout removes the socket from fan-out and closes it with policy code 4001. Reconnect is checked again; a stale socket cannot regain access with an old token.
- The gateway fails closed when the entitlement query times out or its dependencies fail. It does not trust a browser-provided store id; it compares the persisted session to the DB-backed account and Staff/store ownership records.
- Verification includes deterministic unit cases and isolated Postgres + Redis integration tests for Staff deactivation and partner outlet-ownership removal. CI must pass on the current PR head before release.


## Supplier replenishment authorization audit — 2026-11-04

The current route-level policy is store-scoped. These endpoints are operational stock controls and are not buyer/rider surfaces.

| Route | Allowed | Required source check |
| --- | --- | --- |
| `GET /supplier/replenishments` | Admin globally; partner, manager or supplier for one specified store | Database-backed partner ownership or active Staff mapping via inventory `canManageStore` |
| `POST /supplier/replenishments` | Admin; partner for their own store | Same store check; product must belong to the requested store |
| `POST /supplier/receipts` | Admin, owning partner, or active store manager/supplier | Resolve request/receipt store server-side, then check `canManageStore` before stock mutation |

The current mounted routes enforce store scope before listing, requesting or receiving goods. Non-admin list requests must name a store and pass `canManageStore`; replenishment creation is limited to admin/partner with server-side store authorization; receipt handling resolves the store from the persisted request/receipt before checking the caller's current entitlement. Keep the route tests in `packages/modules/supplier/src/routes.receipt-idempotency.test.ts` and `packages/modules/inventory/src/access.test.ts` in the required CI gate.

The receipt resolver must check an existing `receiptId` first, because an idempotent replay returns the existing receipt regardless of the new requestId field. Authorization must therefore be performed against the store of the receipt that will actually be returned. Missing resolver or authorization dependencies fail closed.


## Dispatch escalation tenant scope — 2026-11-06

The shared Redis escalation log is not itself an authorization boundary. Partner and manager access to `GET /dispatch/escalations` is filtered by each event's target order and the persisted target-store entitlement. The `POST /dispatch/escalations/:id/resolve` and `POST /dispatch/escalations/:id/reassign` routes must verify that same target order before mutating the escalation or assigning a rider. Missing target-store authorization fails closed. Admin/support retain global dispatch access. A session `storeId` or client-supplied store identifier is not proof of escalation ownership.

## 3. Trusted role provisioning (P0 #32)

Roles are **database-backed**, not client-granted. There is no self-service or
client-supplied role elevation endpoint.

| Mechanism | Who sets the role | Notes |
| --- | --- | --- |
| Database seed / migration | Operator (infra) | Seeds demo/ops accounts with a fixed role. |
| `POST /auth/dev-login` | Local dev only (`AUTH_DEV_LOGIN=1`) | Requires the user to already exist in `User`; role comes from the DB row, never from the request body. |
| OTP `acceptRoles` | Caller hint | Constrains which stored role may sign in; never sets or upgrades the role. |
| Store staff roster | Partner/admin | Creates `Staff` rows scoped to a store; does not change `User.role`. |

`ALLOW_ROLES` (monolith) is the exhaustive set of valid role strings. Any role
not in this set is rejected at dev-login. In production, only the seeded/admin-set
DB value is authoritative; the session is revalidated against `User.role` on
every request (see §1).

### Route-role matrix (live HTTP)

The exhaustive per-route role allowlist is maintained in
[`API_CONTRACT_MATRIX.md`](./API_CONTRACT_MATRIX.md). Ownership and store-scope
checks are enforced per handler via `requireAuth` + `requireRole` or DB-backed
guards (`canManageStore`, `ownsStore`, active `Staff` assignment). Failed
ownership typically surfaces as `404` (not `403`) to avoid existence leaks.

### Planned vs implemented

| Control | Status |
| --- | --- |
| Role strings allowlist | Implemented |
| Session role revalidation | Implemented |
| Store-scoped staff assignment | Implemented |
| Partner store ownership | Implemented |
| MFA / step-up for privileged ops | Not implemented (see PRIVILEGED_OPERATION_MATRIX.md) |
| Self-service role provisioning | Not implemented (intentional) |
