# Client App Internals

**Last Updated:** 2026-07-25
**Status: Partial** — 12 client packages + `@faltu/api-client` land under `apps/` / `packages/`; UI runtimes (Expo/Vite) still Planned.

> **Shell pattern:** each app exports `createApp()` with role, screens, Stage 1 capabilities, and `bootstrap()` → `GET /health`.
> **Promote to Implemented:** first Expo (mobile) or Vite (web) host that renders screens.
> **Related:** [APP_ARCHITECTURE.md](./APP_ARCHITECTURE.md) · [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md) · [AUTHENTICATION.md](../AUTHENTICATION.md) · [API.md](../API.md)

---

## 1. Purpose

Define shared client internals: server state, navigation, auth session, offline queue, realtime, and testing so all Faltu apps stay consistent.

## 2. Target package layout

```text
apps/<app-name>/
  src/screens|components|hooks|navigation|providers|utils|types
  app.json | vite.config.ts
  .env.example
```

See APP_ARCHITECTURE for full tree.

## 3. State management (target)

| Concern | Library | Notes |
| --- | --- | --- |
| Server state | TanStack Query (`@faltu/api-client` Planned) | Align with ADR-004 evolution; avoid dual RTK+TQ |
| Client/UI state | Zustand | Ephemeral UI |
| Auth session | Secure store (mobile) / HttpOnly cookie BFF (web Planned) | Stage 1 API uses opaque Redis-backed bearer sessions and HttpOnly browser cookies |

## 4. Navigation

- Mobile: React Navigation stack + tabs
- Web: React Router

Deep links must carry order ids as UUIDs only.

## 5. Offline & retry

- Queue non-critical mutations; never dual-submit payments without idempotency keys.
- Payment confirm: same `gatewayTxId` on retry ([WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md)).

## 6. Realtime

- Stage 1 backend: ws-gateway + Redis pub/sub.
- Clients should abstract transport; Firestore listeners are historical/Planned per ADRs.

## 7. Feature flags & analytics

- [FEATURE_FLAGS.md](../FEATURE_FLAGS.md), [ANALYTICS_INSTRUMENTATION.md](../ANALYTICS_INSTRUMENTATION.md) — Planned.

## 8. Testing

- Unit: pure hooks/utils
- Component: React Testing Library
- E2E: Detox/Playwright when apps exist

## 9. References

- [CRASH_REPORTING.md](../CRASH_REPORTING.md)
- [ACCESSIBILITY.md](../ACCESSIBILITY.md)
- [LOCALIZATION.md](../LOCALIZATION.md)
