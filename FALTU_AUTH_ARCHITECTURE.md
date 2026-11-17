# Faltu Authentication Architecture — Superseded

**Status:** Historical reference; do not use as an implementation specification.

This older design note contains stale claims about JWTs, browser `localStorage`, dev-token paste flows and app-specific login paths. Those claims conflict with the current source implementation.

Use these canonical references instead:

- [Authentication guide](docs/AUTHENTICATION.md) — phone OTP, opaque Redis access sessions, refresh, logout, browser cookies and native storage.
- [Authorization guide](docs/AUTHORIZATION.md) — roles, resource ownership, Staff/store scope and operational boundaries.
- [Current authentication audit](FALTU_AUTH_AUDIT.md) — source-backed findings, Phase 1 remediation and remaining gaps.
- [Release readiness](FALTU_AUTH_RELEASE_READINESS.md) — production release gates and verification status.

## Current architecture summary

- Phone OTP proves control of a phone number; it does not grant a role or operational approval.
- Successful login creates a random opaque access session resolved from Redis, not a self-authenticating JWT.
- Refresh credentials are opaque, single-use and rotated server-side.
- Web uses HttpOnly session/refresh cookies and CSRF double-submit protection; native clients use bearer session tokens and platform storage where implemented.
- Backend authorization derives identity/role and outlet/staff scope from the database. Client role/store hints do not grant privileges.
- Buyer, partner, store staff, rider, support and admin journeys remain separate experiences with distinct provisioning and approval requirements.

Do not copy the recommendations in the historical sections below from git history into new code. Update the canonical guides when implementation changes.
