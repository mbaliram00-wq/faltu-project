# Staff and Rider Provisioning Gap Analysis

**Status:** Partial (audit reference)


## Current state

### What exists
- `User` model with `role` field (buyer, admin, support, supplier, partner, picker, packer, rider, kitchen, manager).
- `Staff` model linking `User` to `Store` with role and active flag.
- Partner registration: `POST /auth/partner/register` → OTP → creates `User(role=partner)` + `Store`.
- Store approval: `POST /stores/:storeId/approve` (admin only).
- Store assignment: `Staff` rows created via seed or admin catalog routes.
- Account deletion: `User.deletedAt` (DPDP compliance).

### What does NOT exist
- No invitation or approval API for riders, pickers, packers, kitchen, managers, or suppliers.
- No `Rider` model (rider is just a `User` with `role='rider'`).
- No `Invitation` model.
- No approval workflow for riders (rider can log in via OTP but cannot accept deliveries until approved — but there's no approval mechanism).
- No deactivation/suspension API for individual users (only `deletedAt` for self-deletion).
- No audit trail for role changes or provisioning.

### How privileged roles currently enter the system
1. **Partner:** Via `POST /auth/partner/register` (public, but requires OTP). Creates unapproved store.
2. **Picker/Packer/Kitchen/Manager/Supplier:** Via database seed or `pnpm mint-token`. No runtime provisioning.
3. **Rider:** Via database seed or `pnpm mint-token`. No runtime provisioning.
4. **Admin/Support:** Via database seed or `pnpm mint-token`. No runtime provisioning.

### Gap: OTP creates buyer only
- `POST /auth/otp/verify` with no role or `role: 'buyer'` creates a `User(role='buyer')`.
- Any other role for an unknown phone returns 403 `ROLE_MISMATCH`. No account created.
- This is correct — OTP proves phone ownership, not privileged authorization.

### Minimum viable provisioning workflow (not implemented)
1. Authorized admin creates an invitation (phone + role + store).
2. Invitation is single-use, time-limited, stored securely.
3. User accepts invitation via OTP (proves phone ownership).
4. System binds user to the invited role and store.
5. Admin approves the account.
6. Deactivation sets `Staff.active=false` or `User.deletedAt`.

### Blockers
- No `Invitation` model in schema.
- No invitation creation/approval endpoints.
- No audit trail for provisioning actions.
- No rider approval state separate from authentication.