# ADR-027: Dedicated Session Manager Service

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[ADR-023](023-passkey-first-authentication.md), [ADR-024](024-bff-token-management.md),
[ADR-026](026-authorization-rbac-abac-rebac.md) **Author:** Identity Team

## Context

WerOne has no centralized session management. Sessions are implicitly managed via Firebase ID token expiry (1h) and
`expo-secure-store` persistence. There is no server-side session state, no way to force-logout all devices, no idle
timeout, and no device binding. For the BFF pattern (ADR-024), server-side sessions are required. For security, session
revocation and device tracking are mandatory.

## Decision

Create a dedicated Session Manager service (port :3028) with this contract:

- **Session creation:** After successful auth (passkey or Firebase), create session in Redis:
  - `session:{sessionId}` →
    `{userId, role, storeIds[], orgId, deviceId, issuedAt, lastActivityAt, expiresAt, idleTimeout, tokenFamilyId}`
  - `user:{userId}:sessions` → `Set<sessionId>`

**Concurrent Session Limits:**

| Role | Max Concurrent Sessions | Enforcement |
|---|---|---|
| Buyer | 5 | Reject new session, prompt "Log out other device?" |
| Rider | 2 | Reject new session (1 phone + 1 wearable) |
| Partner | 3 | Reject new session |
| Manager | 3 | Reject new session |
| Admin | 5 | Warn on 5th, hard limit at 10 |
| Support Agent | 2 | Reject new session (1 web + 1 mobile) |
| Supplier | 3 | Reject new session |

When limit is exceeded, the new login attempt is rejected with a `SESSION_LIMIT_EXCEEDED` error (HTTP 429) and a user-friendly message: "You have active sessions on other devices. Please log out from one before continuing."

- **Session validation (every request):** Check session exists in Redis, not expired (absolute + idle), deviceId
  matches. Update `lastActivityAt` (async, debounced 60s).
- **Lifetimes:** Absolute 24h max; idle timeout 30 min (admin: 15min, buyer: 60min). Configurable per role.
- **Revocation:**
  - Single session: `DEL session:{sessionId}`
  - All user sessions: iterate `user:{userId}:sessions`, `DEL` each
  - Device-specific: iterate by deviceId, `DEL` matches
  - Token family: revoke entire `tokenFamilyId` (refresh rotation theft detection)
- **Refresh token rotation:** On refresh, invalidate old token, issue new. If old token reused (theft), revoke entire
  token family, force re-auth.
- **Storage:** Redis cluster (replicated, persistent). No PostgreSQL — sessions are ephemeral, high-write.

**Stage 1 commitment:** Session Manager (:3028) ships alongside API Gateway. Stage 1 must support force-logout and device binding — without which incident response is impossible.

| Capability | Stage 1 | Stage 2 |
|---|---|---|
| Redis-backed sessions | ✅ | ✅ |
| Device binding | ✅ | ✅ |
| Idle timeout | ✅ | ✅ |
| Force-logout (single + all) | ✅ | ✅ |
| Token family revocation | — | ✅ |
| Concurrent session limits | — | ✅ |
| Session audit events | — | ✅ |

**Session Audit Events** (emitted to Redpanda `session.events` topic):

| Event | Payload | Trigger |
|---|---|---|
| `session:created` | {sessionId, userId, role, deviceId, ip, userAgent, createdAt} | Session creation after auth |
| `session:refreshed` | {sessionId, lastActivityAt, ip} | Sliding window refresh (every 5 min) |
| `session:terminated` | {sessionId, terminatedBy (userId/system/adminId), reason, terminatedAt} | Logout, force-kill, TTL expiry |
| `session:limit_exceeded` | {userId, role, activeCount, maxAllowed, attemptedFrom} | Concurrent limit hit |

Retention: 90 days in Redpanda, then archived to S3.

## Consequences

- **Gain:** Instant revocation force-logout across all devices. Device binding prevents session hijacking.
- **Gain:** Token family revocation stops refresh token theft cascades.
- **Lose:** Adds Redis read on every request (~1ms). Mitigated by pipeline/async idle timeout updates.
- **Lose:** Session affinity or cookie-based routing needed for web BFF (avoid Redis lookup on every BFF request).
