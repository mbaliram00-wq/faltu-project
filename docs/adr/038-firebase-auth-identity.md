# ADR-038: Firebase Auth as Identity Foundation

**Status:** Proposed **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-023](023-passkey-first-authentication.md), [ADR-024](024-bff-token-management.md), [SECURITY.md](../SECURITY.md)

## Context

We need an authentication system supporting phone OTP (primary auth method for buyers and riders), JWT issuance for
service-to-service and client-to-service auth, and passkey-first integration (WebAuthn) as described in ADR-023.
Requirements include fast time-to-market, built-in phone OTP support without building SMS infrastructure, and
compatibility with the BFF token management pattern (ADR-024).

## Decision

Adopt Firebase Auth as the initial identity foundation. Firebase Auth provides built-in phone OTP authentication, JWT
issuance with custom claims for role-based access, and integration with Google/Apple SSO for buyers. Passkey-first auth
is layered on top via `@simplewebauthn` (ADR-023), and token management is handled by the BFF layer (ADR-024) rather
than direct client-to-Firebase interaction.

- **Phone OTP:** Firebase Authentication phone provider — automatic SMS delivery, reCAPTCHA verification, rate limiting
- **JWT:** Firebase-issued ID tokens validated by the API Gateway and backend services
- **Custom claims:** Role, tenant ID, and permissions encoded in JWT via Firebase Admin SDK
- **Passkey overlay:** `@simplewebauthn` library for WebAuthn registration and authentication, bridging to Firebase
  custom tokens
- **BFF token management:** BFF issues paired access/refresh tokens to clients, manages Firebase token lifecycle
  server-side (ADR-024)
- **User profile sync:** Firebase Auth webhook triggers user profile creation in PostgreSQL via Identity Service

## Consequences

- **Gain:** Fast time-to-market — phone OTP works out of the box, no need to build SMS gateways or OTP generation
  infrastructure.
- **Gain:** Built-in phone OTP with reCAPTCHA abuse protection and automatic rate limiting.
- **Lose:** Vendor lock-in for auth — migrating away from Firebase Auth requires re-implementing phone OTP, JWT
  issuance, and user management.
- **Lose:** Firestore dependency for session state if using Firebase session management — mitigated by BFF token
  management (ADR-024) using Redis instead.

## Alternatives Considered

- **Auth0:** Cost scales with active user count — expensive at q-commerce scale with millions of users. Different vendor
  lock-in, same migration burden.
- **Keycloak:** Self-hosted ops overhead (Java runtime, database, clustering). No built-in phone OTP — requires custom
  SMS provider integration.
- **Custom auth (SMS gateway + JWT issuance):** Security audit burden for SOC 2 compliance — building OTP generation,
  storage, verification, and rate limiting in-house is high risk and slow to market.
