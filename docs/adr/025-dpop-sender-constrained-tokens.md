# ADR-025: DPoP for Sender-Constrained Tokens

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-023](023-passkey-first-authentication.md), [ADR-024](024-bff-token-management.md) **Author:** Identity Team

## Context

WerOne issues bearer access tokens (Firebase ID tokens / custom JWTs). A stolen bearer token can be replayed by any
attacker until it expires. Industry has adopted DPoP (RFC 9449) as the standard mechanism for sender-constraining:
Bluesky requires it, FAPI 2.0 mandates it, OAuth 2.1 recommends it, and Spring Security 6.5 / Keycloak 26.4 / Auth0 all
ship production support.

## Decision

Adopt DPoP (Demonstrating Proof of Possession) per RFC 9449 to bind access tokens to client-held key pairs.

- **Key generation:** Client generates P-256 (ES256) key pair on first authentication. Private key stored in
  `expo-secure-store` (mobile) or BFF process memory (web). Public key sent to Token Service at token issuance.
- **Token binding:** Access token includes `cnf.jkt` (SHA-256 JWK thumbprint). Refresh token bound to same thumbprint.
- **Every API request:** Client signs DPoP proof JWT (`{jti, htm, htu, iat, ath}`) and sends in `DPoP` header with
  `Authorization: DPoP <token>`.
- **API Gateway verification:** Verify proof signature, `htm`/`htu` match request, `ath` matches access token hash,
  `jti` not replayed (Redis cache, 60s TTL), JWK thumbprint matches `cnf.jkt`.
- **Server nonces:** Optional — enable for high-security endpoints (payment, admin).
- **Library:** `jose` (Node.js) for DPoP proof generation and verification. No separate DPoP library needed — DPoP is
  standard JWT signing with an ephemeral key.

## Consequences

- **Gain:** Stolen token is inert without the matching private key — eliminates token replay as an attack vector.
- **Gain:** Composes with BFF pattern (BFF holds DPoP private key; browser never touches it).
- **Lose:** ~1-2ms additional verification overhead per request (signature verify + jti cache lookup).
- **Lose:** Key loss forces re-authentication. Mitigated by synced passkeys and account recovery flow.
