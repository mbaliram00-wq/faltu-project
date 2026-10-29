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
