# FALTU_AUTH_ARCHITECTURE.md

## Recommended Authentication and Authorization Design

### Core Principles
- Keep `apps/backend/monolith` OTP. Do not add Firebase, DPoP, or a session microservice for these bugs.
- One canonicalizer at `normalizePhone` (call `toPhoneE164`).
- One refresh contract: `{ token }`.
- Logout deletes the refresh row and deny-lists `jti` for the refresh lifetime (7 days).
- Refresh refuses a revoked `jti`.
- OTP consume becomes one Redis op (HMAC + GETDEL).
- Do not add Firebase or rewrite working auth components.

### Per-App Matrix
- **Buyer mobile**: OTP. Fix phone normalization. Fix refresh body. Fix token TTL assumption.
- **Buyer web**: Dev login + passkey. Not the OTP screen.
- **Restaurant web + mobile**: OTP, `role=partner`, `toPhoneE164`. Keep approval gate.
- **Delivery mobile**: OTP, `role=rider`, E.164.
- **Rider web**: Dev login or pasted JWT in `localStorage`.
- **Admin, manager, picker, supplier, dark-store webs**: Pasted JWT in `localStorage`.
- **Picker, support, dark-store, manager, supplier mobiles**: Dev login or token paste.

### Staff & Admin
- Stay token-paste until a real employee is the user. Building OTP for admin-web now is scope the need does not justify.
