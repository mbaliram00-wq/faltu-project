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
| Auth (target) | BFF session cookie (ADR-024); Stage 1 API is JWT Bearer |
| UI | `@faltu/ui` + design tokens |
| Errors | Sentry (Planned) |

## 2. Apps

Live: `apps/*-web` (9) — buyer, admin, partner, support, picker, rider, kitchen, manager, supplier. Planned depth for the remaining role surfaces (admin/manager/support/kitchen) — see `docs/apps/*`.

## 3. BFF boundary

Browsers should not hold long-lived JWT in `localStorage` in production designs. Prefer BFF that exchanges session cookie for upstream JWT. Stage 1 can use Bearer tokens for internal tools only over trusted networks.

## 4. Folder conventions

Mirror APP_ARCHITECTURE web structure; shared packages for API client and UI.

## 5. Performance & a11y

- [APP_PERFORMANCE.md](./APP_PERFORMANCE.md)
- [ACCESSIBILITY.md](./ACCESSIBILITY.md)
- [PERFORMANCE_BUDGET.md](./PERFORMANCE_BUDGET.md)

## 6. References

- [apps/APP_INTERNALS.md](./apps/APP_INTERNALS.md)
- [SECURITY.md](./SECURITY.md)
