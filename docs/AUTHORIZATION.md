# Authorization Guide

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 owner-or-admin Implemented; full RBAC/ABAC/ReBAC Planned (ADR-026).

> **AuthN:** [AUTHENTICATION.md](./AUTHENTICATION.md) · **API:** [API.md](./API.md) · **Code:** module `routes.ts` files under `packages/modules/*`

> **Important freshness note (2026-10-29):** this guide's Stage 1 resource matrix below is historical and is not a complete description of current authorization. Current behavior includes route-specific role allowlists, database-backed store ownership/staff checks, and proof-gated delivery. Verify against the mounted route and service code before relying on any older matrix row. The role allowlist is not a role-grant mechanism: OTP sign-in only accepts the role already stored for the user.

---

## 1. Stage 1 model

| Concept | Implementation |
| --- | --- |
| Role strings accepted by dev-login | `buyer`, `rider`, `picker`, `packer`, `partner`, `store`, `ops`, `manager`, `admin`, `supplier`, `kitchen`, `pharmacy`, `pharmacist`, `finance`, `support` (server `ALLOW_ROLES`) |
| Default role | `buyer` if claim missing when token parses |
| Helpers | `requireRole(...roles)` exists in `@faltu/utils/auth` (available; routes primarily use ownership checks) |
| Ownership | Resource `buyerId` / payment owner must match `user.sub` unless `admin` |

## 2. Resource matrix (live HTTP)

| Resource | Action | Rule |
| --- | --- | --- |
| Order create | `POST /orders` | Authenticated; `buyerId` forced to `user.sub` |
| Order get | `GET /orders/:id` | Owner **or** `admin`; else **404** (not 403) |
| Order list | `GET /orders` | Non-admin: only own; admin: optional `buyerId` query |
| Order status | `PATCH /orders/:id/status` | Owner **or** `admin`; else **404**. `actorId` = `user.sub` on `OrderEvent` |
| Payment checkout | `POST /payments/checkout` | Authenticated; `userId` set from `user.sub` |
| Payment get / confirm | `GET` / `POST …/confirm` | Owner (`payment.userId`) **or** `admin`; else **404** |
| Inventory read | `GET /inventory/:storeId` / `.../:productId` | Any JWT |
| Inventory restock | `POST .../restock` | admin or partner with matching `storeId` claim |

**Important:** failed ownership on get/list/status often surfaces as `404 NOT_FOUND` (not 403) to avoid leaking existence.

**Known Stage 1 gaps (track in SECURITY / backlog):**

1. Inventory read is not store-scoped by partner role.
2. Status transitions are not role-gated by lifecycle actor (buyer vs picker vs admin) — only owner-or-admin.
3. No fine-grained ReBAC (ADR-026 Planned).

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
- **Partner:** store ops (`STORE_ACCEPTED`…`ASSIGNED`) when JWT `storeId` matches; lists store orders.
- **Picker:** `PICKING`, `PACKED` for matching store.
- **Rider:** `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `FAILED_DELIVERY` for matching store.
- **Kitchen:** `STORE_ACCEPTED`, `PICKING`, `PACKED` for matching store.
- **Manager:** store ops edges including cancel/deliver + restock for matching store.
- **Support:** list all orders/payments; cancel / refund; refund-advice.
- **Supplier:** restock + inventory/products for JWT storeId.
- **Admin:** any legal transition.
- **List filter:** optional `?status=` on `GET /orders`.

## Authorization audit update — 2026-10-29

- **Payout creation is admin-only.** Support retains settlement/reconciliation visibility but cannot initiate a payout through `POST /payouts/payout`; money movement is a separate privilege from support case handling.
- **Settlement recipient is authoritative.** When a payout includes `settlementId`, caller-supplied `payeeId` or `payeeType` must match the settlement. Mismatch returns 409 `PAYOUT_PAYEE_MISMATCH` before a payout ledger row or PSP request is created.
- **Role vocabulary caveat:** dark-store site recommendations accept `admin` and `ops`, but `ops` is absent from the older canonical role table. OTP `acceptRoles` only constrains sign-in to the role already stored on the existing account; it does not grant `ops`. Confirm the provisioning path and add a documented role assignment procedure before treating `ops` as a generally available role.
- **Remaining payout release blocker:** the route still accepts `accountSnapshot` from the caller. This change narrows who can initiate payouts and prevents settlement/payee mismatch, but does **not** prove that the Razorpay fund-account ID is tied to a verified beneficiary record. Do not enable real PSP payouts until that binding is enforced server-side and covered by integration tests.
- **Live PSP payout is fail-closed until verified beneficiary mapping exists.** The request may not supply `razorpayFundAccountId`; service returns 409 `PAYOUT_DESTINATION_UNVERIFIED` before creating a payout ledger row.


## Ops authorization boundaries — 2026-10-29

This is a **scoped** source-backed matrix for sensitive operational surfaces, not the complete mounted-route matrix tracked in issues #25 and #32.

| Surface | Current source-enforced boundary | ops behavior |
| --- | --- | --- |
| GET /darkstore/recommendations | Requires authentication; route allowlist is admin, ops. | Allowed |
| /map-match/status, /tracks/:riderId, /track/:trackId, POST /match | The route guard allows only admin and ops. Track reads and replays are platform-wide in the current module. | Allowed |
| GET /dispatch/queue | Allowlist is admin, partner, manager, support, plus rider; ops is not included. | Denied today; do not widen without an explicit scope decision |
| WebSocket ops:fleet | Role allowlist is admin, ops, support, manager. | Allowed |
| WebSocket ops:* (including ops:orders) | Role allowlist is admin, ops, manager, support, picker, store, kitchen, partner, supplier. | Allowed |

### Role provisioning is not role granting

- ALLOW_ROLES is a vocabulary check, not a privilege-grant mechanism. OTP acceptRoles constrains sign-in to the role already stored for the account.
- /auth/dev-login is hidden unless devLoginEnabled permits a non-production, explicitly opted-in environment. It verifies any supplied role hint against the database role; it does not promote an account.
- /me profile edits only accept name and email. No production route for self-service ops/finance role grants was found in the inspected monolith routes.
- The trusted provisioning/lifecycle process for ops and finance remains **unverified / undocumented**. Until a reviewed workflow exists, privilege assignment must remain restricted to a trusted, audited operator process; never accept a role grant from a client request.

### Cross-store realtime metadata risk

apps/backend/ws-gateway/src/gateway.ts authorizes ops:orders by role and channel name only; it does not compare the session's store scope to an event's store scope. apps/backend/monolith/src/order-reactions.ts publishes { orderId, from, to } on that channel, and partner/supplier appear in OPS_CHANNEL_ROLES. Therefore a partner or supplier session can receive order identifiers and lifecycle transitions from other stores. The observed payload is limited to those fields in this path; this finding does **not** claim that full order contents or buyer PII are broadcast.

**Risk decision:** Treat cross-store order metadata exposure as a tenant-boundary gap to resolve before broad third-party partner onboarding. Do not simply remove partner roles from the channel without a replacement: partner/store boards currently depend on the shared realtime refresh channel. The safer follow-up is a store-scoped broadcast/authorization contract with regression coverage for cross-store tokens, plus an intentional polling/reconciliation fallback.

Regression coverage is being added on branch audit/ops-role-boundaries-2026-10-29. CI must pass on the resulting PR before these tests are considered verified. The full mounted-route × role × resource matrix remains open.
