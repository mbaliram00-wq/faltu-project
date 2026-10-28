# Privileged Operation Authorization and Step-Up Matrix

**Status:** Partial (audit reference)


## Protected operations

| Operation | Route | Required Role | Scope Check | MFA/Step-up | Status |
|---|---|---|---|---|---|
| Refund issuance | `POST /payments/:id/refund` | admin or support (with case) | Payment owner or admin | None | BLOCKED — no MFA |
| Payout changes | `POST /payouts/*` | admin | Global | None | BLOCKED — no MFA |
| Role changes | N/A (no endpoint) | N/A | N/A | N/A | NOT IMPLEMENTED |
| Dispatch overrides | `POST /dispatch/*` | admin, partner, manager | Store scope | None | BLOCKED — no MFA |
| Store approval | `POST /stores/:id/approve` | admin | Global | None | No step-up |
| Account deletion | `DELETE /auth/account` | buyer (self) | Own account | None | No step-up |
| Intake mode change | `PATCH /stores/:id/intake` | partner, manager | Store scope | None | No step-up |
| Store open/close | `PATCH /stores/:id/open` | partner, manager | Store scope | None | No step-up |
| Order status override | `PATCH /orders/:id/status` | admin, support, store staff | Store/buyer scope | None | No step-up |
| Inventory restock | `POST /inventory/:id/restock` | admin, partner, manager, supplier | Store scope | None | No step-up |

## MFA status

No MFA library installed. No TOTP provider. No secret encryption facility. No enrollment/verification/recovery endpoints.

**Decision:** Privileged operations that require MFA are not implemented. They remain blocked until a genuine TOTP or equivalent step-up mechanism is added.

## Required step-up mechanism (not implemented)

- TOTP (RFC 6238) with 30-second window.
- Encrypted secret storage (AES-256-GCM with key from env).
- Enrollment: QR code + verification code.
- Recovery codes (single-use, hashed).
- Rate limiting: 5 attempts per 15 minutes.
- Replay protection: store last used code timestamp.
- Step-up token: short-lived (5 min), bound to user + session + operation.
- Audit: log step-up attempt (success/failure) without recording codes.

## Dependencies

- `otplib` or equivalent TOTP library.
- `crypto` for secret encryption (available in Node.js).
- Database migration: `MfaSecret` table (userId, encryptedSecret, recoveryCodes, enabled, createdAt).
- Environment variable: `MFA_ENCRYPTION_KEY` (≥32 chars).