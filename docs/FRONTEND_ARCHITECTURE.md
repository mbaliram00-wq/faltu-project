# Web Frontend Architecture

**Last Updated:** 2026-08-14
**Status: Partial** — 9 Vite role UIs live (`apps/*-web`, :5173–:5181). **buyer-web** is a real React UI (vanilla `main.ts` = actions). Other role UIs remain thin. This doc is still the target-stack reference for planned depth.

> **Related:** [apps/APP_ARCHITECTURE.md](./apps/APP_ARCHITECTURE.md) · [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md) · [AUTHENTICATION.md](./AUTHENTICATION.md) · [API.md](./API.md)

---

## 1. Target stack

| Layer | Choice |
| --- | --- |
| Framework | React + Vite |
| Routing | React Router |
| Server state | TanStack Query |
| Authentication | Browser: HttpOnly session/refresh cookies with CSRF double-submit. Native/internal clients: opaque Redis-backed bearer sessions. No upstream JWT exchange. |
| UI | `@faltu/ui` + design tokens |
| Errors | Sentry (Planned) |

## 2. Apps

Live: `apps/*-web` (9) — buyer, admin, partner, support, picker, rider, kitchen, manager, supplier. Planned depth for the remaining role surfaces (admin/manager/support/kitchen) — see `docs/apps/*`.

## 3. BFF boundary

Browsers must not persist bearer credentials in `localStorage`. The current monolith issues HttpOnly session and refresh cookies for browser clients and enforces CSRF double-submit on unsafe cookie-authenticated requests. Native and explicitly bearer-based clients use opaque Redis-backed sessions. The browser cookie is resolved by the same monolith; it is not exchanged for an upstream JWT.

## 4. Folder conventions

Mirror APP_ARCHITECTURE web structure; shared packages for API client and UI.

## 5. Performance & a11y

- [APP_PERFORMANCE.md](./APP_PERFORMANCE.md)
- [ACCESSIBILITY.md](./ACCESSIBILITY.md)
- [PERFORMANCE_BUDGET.md](./PERFORMANCE_BUDGET.md)

## 6. References

- [apps/APP_INTERNALS.md](./apps/APP_INTERNALS.md)
- [SECURITY.md](./SECURITY.md)
