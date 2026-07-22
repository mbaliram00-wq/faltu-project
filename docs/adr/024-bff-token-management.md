# ADR-024: BFF Pattern for Token Management

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-023](023-passkey-first-authentication.md), [ADR-025](025-dpop-sender-constrained-tokens.md),
[ADR-027](027-session-manager.md) **Author:** Identity Team

## Context

WerOne's API Gateway (`:3000`) currently proxies authenticated requests with JWTs flowing through mobile apps and
browsers. IETF draft-ietf-oauth-browser-based-apps ranks BFF as the #1 most secure architecture for browser-based
applications. Storing tokens in browser localStorage or sessionStorage exposes them to XSS theft. Mobile apps with
`expo-secure-store` are lower risk but the API Gateway should still terminate OAuth flows server-side where possible.

## Decision

Adopt the Backend-for-Frontend (BFF) pattern:

- **Web apps** (buyer web, admin dashboard, partner portal): API Gateway acts as BFF — handles all OAuth flows, stores
  tokens server-side in Redis-backed session, proxies API calls with attached tokens. Browser holds only an HttpOnly,
  Secure, SameSite=Strict session cookie.
- **Mobile apps** (Expo/React Native): Continue using `expo-secure-store` for token storage (hardware-backed keystore).
  API Gateway validates tokens directly. No BFF proxy needed.
- **BFF session storage:** Redis cluster, TTL = session lifetime (24h absolute, 30min idle timeout).
- **CSRF protection:** Custom `X-CSRF-1` header required on all BFF-proxied requests.

## Consequences

- **Gain:** Tokens never reach browser JavaScript — eliminates persistent token theft via XSS
  (draft-ietf-oauth-browser-based-apps §5.1.2).
- **Gain:** Confidential client — prevents fresh token acquisition attack (§5.1.3); BFF holds client_secret that
  attacker cannot extract.
- **Gain:** Instant server-side session revocation.
- **Lose:** Additional infrastructure (Redis for session storage, session affinity or cookie-based routing).
- **Lose:** Added latency from BFF proxy hop (~1-2ms).
