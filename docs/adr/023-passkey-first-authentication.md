# ADR-023: Passkey-First Authentication

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-024](024-bff-token-management.md), [ADR-025](025-dpop-sender-constrained-tokens.md),
[ADR-027](027-session-manager.md), [ADR-038](038-firebase-auth-identity.md) **Author:** Identity Team

## Context

Firebase Auth with phone OTP provides basic authentication but remains phishable, subject to SIM-swap attacks, and
creates friction on every login. Industry has converged on WebAuthn passkeys as the 2026 default for consumer
authentication (FIDO Alliance: 5B+ passkeys, CISA: phishing-resistant MFA mandate, NCSC: passkeys as first choice).
WerOne's multi-app ecosystem is well-suited to a single cross-subdomain passkey.

## Decision

Adopt WebAuthn passkeys as the primary authentication method, with Firebase Auth as the fallback/registration path.

- Passkey registration happens via a one-time interstitial _after_ successful Firebase Auth (OTP/social)
- Subsequent logins attempt passkey first (Conditional UI autofill), falling back to Firebase Auth
- Relying Party ID (`rpID`) set to the parent domain (`faltu.app`) so passkeys work across all subdomains (buyer,
  partner, delivery, admin, etc.)
- Use `@simplewebauthn/server` (Node.js) + `@simplewebauthn/browser` (client) for WebAuthn ceremony
- Passkey credentials stored in PostgreSQL (credentialID, publicKey, counter, device metadata, aaguid)
- `userVerification: "preferred"` to avoid blocking users on devices without biometrics
- `residentKey: "required"` for discoverable credentials (username-less login)

## Consequences

- **Gain:** Phishing-resistant auth. Cross-subdomain single passkey. Eliminates password-reset support tickets.
- **Gain:** Conditional UI drives 30-50% passkey adoption from returning users with zero extra friction.
- **Lose:** rpID is immutable after first passkey registration — changing it invalidates all existing credentials.
- **Lose:** Account recovery is harder — must provide backup path (email magic link + recovery codes).
