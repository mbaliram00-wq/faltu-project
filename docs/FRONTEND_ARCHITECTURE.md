# Web Frontend Architecture

**Last Updated:** 2026-11-21
**Status: Partial** — the draft application consolidation retains seven web workspaces. This document distinguishes target frontend technologies from the actual mix of React and existing Vite entry points; code and accepted build evidence remain authoritative.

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

Proposed retained web clients (7): `buyer-web`, `admin-web`, `restaurant-web`, `dark-store-web`, `manager-web`, `support-web`, `supplier-web`. Picker and rider execution remain mobile-first in `picker-mobile` and `delivery-mobile`; restaurant and dark-store also retain mobile clients. The six removed web/mobile clients remain proposed under draft PR #295 until [role parity](audit/APP_PORTFOLIO_PARITY_2026-11-21.md) and physical/browser acceptance pass. See [Swiggy/Faltu workflow review](audit/SWIGGY_FALTU_ECOSYSTEM_REFINEMENT_2026-11-21.md).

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
