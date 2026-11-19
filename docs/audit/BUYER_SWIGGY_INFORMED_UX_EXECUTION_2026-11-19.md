# Buyer UI/UX Implementation — Evidence and Change Log

**Branch:** `feat/buyer-swiggy-informed-ux-20261119`  
**Date:** 19 November 2026  
**Status:** Research contract committed; native screen implementation and runtime verification not yet completed.

## Repository and access

- Repository: `mbaliram00-wq/faltu-project`
- Visibility: private
- Default branch: `master`
- GitHub connector permission: admin/push confirmed
- Work isolated on `feat/buyer-swiggy-informed-ux-20261119`
- No buyer-targeted open PR was present in the current open-PR list. Open work in other roles remains out of scope.

## Baseline

- Native buyer app: `apps/buyer-mobile`
- Buyer web app: `apps/buyer-web`
- Native nav: 24 registered screens (previous screen inventory; recheck against current branch at implementation time).
- Web: 9 routes plus shared navigation/cart/modal/toast/error chrome (previous inventory).
- Native package baseline verified from package manifest: Expo ~58.0.25, React Native 0.88.1, React 19.3.1, TypeScript ~6.0.3, Vitest ~4.1.10.
- Theme, locale, navigation, state providers and screen code are separate runtime consumers; `docs/UI_UX_SYSTEM.md` is a design reference, not a runtime contract.

## Public Swiggy research

Verified facts:
- Swiggy public business page describes Food discovery, menus, ordering, payment and tracking.
- It describes Instamart grocery/household browse and dark-store fulfilment.
- Apple Developer interview dated 1 Sep 2026 reports Swiggy prioritized Home and Search during the Instamart native transition and identified slow loads, hangs on large SKU lists, memory pressure and animation inconsistency as issues. Swiggy's team reports performance and engagement benefits from native delivery/unified design system.

Inference:
- Prioritize the first-fold buyer journey and search response time.
- Share primitives, not service-mode content hierarchy.
- Treat catalog list performance and media budget as release-quality concerns, especially for low-end Android.
- Preserve server-backed transaction truth and location-aware delivery promises.

Unknown:
- No proprietary Swiggy systems/designs/experiments were accessed.
- Third-party and App Store screenshots can be historic/marketing captures.
- No live Swiggy app build was instrumented by this repository task.

References:
- https://developer.apple.com/news/?id=o5spbekm
- https://www.swiggy.com/corporate/our-business/
- https://www.screenspo.com/apps/swiggy

## Existing repository evidence and caution

The current screen inventory and remediation history are documented in:
- `docs/audit/BUYER_ALL_SCREENS_UI_UX_AUDIT_2026-11-11.md`
- `docs/audit/BUYER_ALL_SCREENS_REMEDIATION_2026-11-11.md`
- `docs/buyer-app-visual-review.md`

The historical remediation record says checkout destination, privacy false-empty states, favourites, address activation, store media and web trust issues were implemented in earlier changes but runtime verification was pending. The localization issue remained partial. Do not reapply the same fixes without reading current `master` source and tests. Historical screenshots in the visual review are dated October 2026 and are not evidence for this branch's current UI.

## Screen families covered by the benchmark

1. Home Food and Home Grocery
2. Search and voice search
3. Category discovery
4. Restaurant detail and menu
5. Grocery store detail
6. Product detail
7. Cart
8. Checkout and authentication continuation
9. Order success
10. Orders and order detail
11. Order tracking
12. Address picker and address book
13. Profile and settings
14. Notification inbox and preferences
15. Favourites
16. Offers
17. Returns and support
18. Privacy and security

Detailed service-specific requirements and acceptance criteria are in `docs/research/BUYER_SWIGGY_INFORMED_UX_CONTRACT_2026-11-19.md`.

## Change ledger

| Change | Evidence | Status |
|---|---|---|
| Screen-by-screen Swiggy-informed contract | Public sources + Faltu route/screen audit | Committed on branch |
| Native screen implementation | Not yet completed | Open |
| Buyer-web parity changes | Not yet scoped from current source | Open |
| Build/Vitest/TSX tests | Tool connector cannot execute repo shell commands | Not run |
| Physical device/browser screenshots | Not accessible through current GitHub connector | Not run |
| TalkBack/font-scale/network stress | Not run | Open |

## Verification limitation

This workflow has GitHub read/write access but no repository shell/CI runner execution or attached Android device/browser. A created source file or a test file would not establish that builds or tests pass. The PR, when opened, must state this limitation and list exact commands/manual tests for local/CI verification.
