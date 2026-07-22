# ADR-032: Platform Split — Mobile (Expo/React Native) + Web (React)

**Status:** Accepted **Date:** 2026-07-18 **Last Updated:** 2026-07-18 **Cross-reference:**
[apps/APP_ARCHITECTURE.md](../apps/APP_ARCHITECTURE.md), [UI_UX_SYSTEM.md](../UI_UX_SYSTEM.md)

## Context

WerOne has 8 applications serving different actor roles. These apps share UI components (`@faltu/ui`), design tokens,
API definitions (`@faltu/api`), and domain types (`@faltu/types`). However, each app has different platform requirements
— some are on-the-go mobile tools, others are desktop workstation interfaces. The platform choice must match the usage
context without fragmenting the shared code base.

## Decision

Split into two platform tracks — **Mobile** (Expo/React Native) and **Web** (React/Vite) — with a shared `@faltu/*`
package layer underpinning both:

| Track      | Framework                   | Apps                                                               | Rationale                                                                                                                           |
| ---------- | --------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile** | Expo (React Native)         | buyer-app, delivery-app, picker-packer-app, partner-app | Users are on-the-go: need GPS, camera, push notifications, offline mode, app store distribution.                                    |
| **Web**    | React (Vite + React Router) | admin-app, manager-app, support-agent-app, kitchen-app             | Users are at a desk/mounted tablet: need complex tables, multi-monitor workflows, auto-updates without app store, BFF-secured auth. |

### Mobile stack

- **Framework:** React Native 0.76+ with Expo SDK
- **Navigation:** React Navigation (native stack)
- **Real-time:** Firestore `onSnapshot` (Stage 1) → WebSocket push layer (Stage 2)
- **Auth:** Firebase Auth + `expo-secure-store` + DPoP sender-constrained tokens
- **Distribution:** iOS App Store + Google Play + EAS OTA updates
- **State / Data Fetching:** RTK Query (`@faltu/api`)

### Web stack

- **Framework:** React 19+ with Vite
- **Routing:** React Router (layout routes, nested outlets)
- **Real-time:** Native browser WebSocket API
- **Auth:** BFF session cookie — API Gateway terminates OAuth; browser holds only HttpOnly cookie
- **Distribution:** CDN (Cloudflare Pages / Vercel) + PWA manifest for tablet install
- **State / Data Fetching:** RTK Query (`@faltu/api`) — same interface as mobile

### Shared layer

| Package                  | Purpose                                                 | Cross-platform                                              |
| ------------------------ | ------------------------------------------------------- | ----------------------------------------------------------- |
| `@faltu/api`             | RTK Query API definitions, cache tags, auth middleware  | Identical — `fetchBaseQuery` works on both                  |
| `@faltu/ui`              | Shared UI components — responsive variants per platform | Same API, platform-aware rendering via `Platform` detection |
| `@faltu/types`           | Domain types                                            | Identical                                                   |
| `@faltu/analytics`       | Analytics event tracking                                | Identical — adapters per platform                           |
| `@faltu/firebase-config` | Firebase client SDK init                                | Mobile only; web uses BFF                                   |

## Consequences

- **Gain:** Each platform gets the right tool — mobile apps avoid web constraints (no camera/GPS on web) and web apps
  avoid mobile constraints (no complex tables/desktop UX on mobile).
- **Gain:** Shared `@faltu/*` packages prevent code duplication — API layer, types, and UI components are written once.
- **Gain:** Web apps auto-update on every deploy — no app store review for admin/support workflows.
- **Lose:** `@faltu/ui` must maintain responsive variants for both mobile and web — increases component complexity.
- **Lose:** Web apps cannot use Firebase Auth directly — rely on BFF proxy which adds a network hop.
- **Lose:** Team needs expertise in both React Native and React Web — however, the skill overlap is ~80%.

## Alternatives Considered

- **All Expo/React Native:** Kitchen-app (KDS) and admin-app suffer from desktop-unfriendly UX. No complex tables, no
  multi-monitor, no native browser DevTools for debugging dashboards.
- **All Web (PWA):** Buyer-app and delivery-app lose camera, GPS background, push notification reliability, and offline
  capability that PWAs cannot match.
- **Flutter:** Dart language learning curve for the team (TypeScript background), separate ecosystem that does not
  leverage existing JS/TS investments.
- **Kotlin Multiplatform:** iOS maturity concerns, smaller UI ecosystem, requires native UI development per platform.
- **Native Swift/Kotlin (separate):** ~2x development cost — every feature built twice, no code sharing, slower
  iteration.
