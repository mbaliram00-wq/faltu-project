# Staff and Rider Provisioning Gap Analysis

**Status:** Partial (audit reference)


## Current state

### What exists
- `User` model with `role` field (buyer, admin, support, supplier, partner, picker, packer, rider, kitchen, manager).
- `Staff` model linking `User` to `Store` with role and active flag.
- Partner registration: `POST /auth/partner/register` → OTP → creates `User(role=partner)` + `Store`.
- Store approval: `POST /stores/:storeId/approve` (admin only).
- Store roster: partner/manager can add unlinked kitchen staff entries; admin can assign allowlisted roles or link an existing active account. This roster API does not invite staff or create login access.
- Account deletion: `User.deletedAt` (DPDP compliance).

### What does NOT exist
- No invitation or approval API for riders, pickers, packers, kitchen, managers, or suppliers.
- No `Rider`, `RiderApplication`, `RiderDocument` or KYC review model (rider is just a `User` with `role='rider'`).
- No `Invitation` model.
- No rider application/approval state or KYC document model. An existing `User(role='rider')` can sign in; `GET/POST /dispatch/availability` and `POST /dispatch/offers/:orderId/accept` currently check the rider role but do not check an approval record. The OTP flow will not create an unknown phone as a rider (it creates buyers only); existing rider identities are currently provisioned by seed or `pnpm mint-token`.
- No deactivation/suspension API for individual users (only `deletedAt` for self-deletion).
- No audit trail for role changes or provisioning.

### How privileged roles currently enter the system
1. **Partner:** Via `POST /auth/partner/register` (public, but requires OTP). Creates unapproved store.
2. **Picker/Packer/Kitchen/Manager/Supplier:** Via database seed or `pnpm mint-token`. No runtime provisioning.
3. **Rider:** Via database seed or `pnpm mint-token`. No runtime provisioning.
4. **Admin/Support:** Via database seed or `pnpm mint-token`. No runtime provisioning.

### Staff roster is not staff onboarding
- `POST /stores/:storeId/staff` creates only an operational `Staff` row. It does not create a `User`, issue OTP, send an invitation, or grant login access.
- Partner/manager callers can add kitchen entries only; admin can assign other supported operational roles and link an existing active user.
- Store operators may deactivate a staff row. Only admin may reactivate it or change role/account mapping.
- The mobile app must label unlinked records honestly and must not imply that a person can sign in.

### Gap: OTP creates buyer only
- `POST /auth/otp/verify` with no role or `role: 'buyer'` creates a `User(role='buyer')`.
- Any other role for an unknown phone returns 403 `ROLE_MISMATCH`. No account created.
- This is correct — OTP proves phone ownership, not privileged authorization.

### Minimum viable provisioning workflow (not implemented)
1. Authorized admin creates an invitation (phone + role + store).
2. Invitation is single-use, time-limited, stored securely.
3. User accepts invitation via OTP (proves phone ownership).
4. System binds the invitation to the verified identity; a rider applicant must remain non-dispatch-capable before approval.
5. An authorized reviewer approves the rider application; only then may the server provision/activate rider dispatch access after a safe migration/backfill.
6. Deactivation sets `Staff.active=false` or `User.deletedAt`.

### Blockers
- No `Invitation` model in schema.
- No invitation creation/approval endpoints.
- No audit trail for provisioning actions.
- No rider approval state separate from authentication.

## Rider KYC / dispatch gate audit (2026-10-31)

Verified against the current source:
- `packages/db/prisma/schema.prisma`: `User.role` is a single string role; no rider application, rider profile or KYC document model exists.
- `apps/backend/monolith/src/server.ts`: unknown phones requesting rider OTP verification are not created as rider users; generic OTP creates a buyer only.
- `packages/modules/dispatch/src/routes.ts`: rider availability and offer acceptance endpoints check `user.role === 'rider'`; no KYC approval state is read.
- `packages/modules/dispatch/src/service.ts`: offer ownership, expiry, CAS and unique assignment protections exist, but do not constitute KYC review.

**Important correction:** the previous statement that a rider could not accept deliveries until approved was not true in the current route implementation. Existing provisioned rider-role users can pass the role checks without a KYC approval record. Do not add a naive approval check until a schema migration, existing-rider backfill policy and safe treatment of active assignments are approved.

See [rider KYC policy and architecture gate](audit/rider-kyc-policy-and-architecture-gate-2026-10-31.md).
