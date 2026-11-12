# Buyer app UI audit — remediation execution

**Date:** 11 November 2026  
**Implementation branch:** `fix/buyer-audit-remediation-20261111`  
**Audit baseline:** `master` at `1c9a7e9674437972ef51d6897194b16196038b3f`  
**Scope:** Faltu buyer mobile and buyer web, food delivery and grocery/quick commerce only.

This record tracks implementation against `BUYER_ALL_SCREENS_UI_UX_AUDIT_2026-11-11.md`. It does not replace runtime verification.

## Remediation status

| Finding | Priority | Status | Implementation |
|---|---:|---|---|
| F-01 Checkout destination fallback | P1 | Implemented; runtime verification pending | Added a single location resolver. Current GPS coordinates remain exact through the address display, serviceability request, quote and order payload. A non-matching first saved address is never substituted. A saved-pin list failure does not block a valid current GPS destination. |
| F-02 Privacy false empty states | P1 | Implemented; runtime verification pending | Sessions, passkeys and sign-in history now load independently. Each has its own error, loading state and retry control. Empty copy is shown only after a successful response. |
| F-03 Hindi/Bhojpuri buyer localization | P1 | **Partial; remains open** | Added Hindi and Bhojpuri keys for Checkout and Privacy recovery states and connected Checkout to the locale provider. The existing three dictionaries remain key-aligned (166 keys each). Home, Search, Store/Restaurant Detail, Product Detail, Cart, Orders, Tracking, Returns and other buyer screens are not yet fully localized. Bhojpuri additions require native-speaker review; Hindi voice recognition remains a fallback, not Bhojpuri ASR. Maithili and Urdu remain outside the configured locale set. |
| F-04 Cross-store favourites hidden | P2 | Implemented; runtime verification pending | The favourites list no longer filters against the active store catalog. Items absent from the current catalog remain visible and link to Product Detail with their original store and product IDs. |
| F-05 Saved address activation swallowed | P2 | Implemented; runtime verification pending | The picker waits for `useDeliveryPin` to succeed before changing local location or navigating back. Failure is surfaced and the buyer can retry. |
| F-06 Store hero placeholder image | P2 | Implemented; runtime verification pending | Store Detail now uses the shared `isPlaceholderImage` guard and falls back to the store icon for placeholder or missing media. |
| F-07 Internal seed description shown to buyers | P2 | Implemented for seed data; existing deployment data not modified | Both seed upsert paths now set the demo description to `null`. Existing deployed catalog rows require a separately controlled data cleanup; do not run the development seed against production. |
| F-08 Unqualified 10-minute claim and inert legal labels | P2 | Implemented; legal destination remains a release dependency | Replaced the blanket SLA statement with location/store-qualified copy and removed inert Terms/Privacy labels because no customer-facing legal routes were present in the audited route tree. Publish approved legal pages and add real links before launch. |
| F-09 City confused with delivery pin | P2 | Implemented; responsive verification pending | Buyer web now labels the browsing city separately from the selected delivery address and links the latter to Address Book. City-level SLA minutes are no longer presented as the drop-off ETA. |

## Added regression coverage

**Buyer mobile**
- `src/utils/resolveCheckoutLocation.test.ts`: no saved pins, unrelated saved pin, matching pin, no explicit current destination and invalid coordinates.
- `src/screens/checkout-location-source.test.ts`: serviceability, quote and order use the shared resolved location; no first-pin fallback.
- `src/screens/privacy-load-state.test.ts`: independent error/retry paths for all three privacy reads.
- `src/screens/address-selection.test.ts`: server activation precedes local selection and navigation.
- `src/screens/favorites-cross-store.test.ts`: favourites survive active-store catalog changes.
- `src/screens/store-detail-media.test.ts`: Store Detail uses the placeholder guard.
- `src/screens/seed-copy.test.ts`: internal seed copy is absent.
- Updated Checkout gate copy test and locale dictionary assertions.

**Buyer web**
- `src/components/footer-trust.test.ts`: no universal delivery promise or inert legal labels.
- `src/components/delivery-location-nav.test.ts`: browsing city and delivery address remain distinct.

These tests are committed to the implementation branch. They have **not** been executed in a local checkout environment in this session.

## Verification plan — phase 3

Run from the repository root:

```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/buyer-web test
```

Then verify on physical Android and desktop/mobile web:

1. **Checkout:** (a) fresh GPS with zero saved pins, (b) fresh GPS with an unrelated saved pin, (c) saved address selection, (d) change from address A to GPS B, (e) address-list API failure with GPS still available, (f) serviceability failure, (g) quote refresh and final order destination after a location change.
2. **Privacy:** reject each endpoint independently and all endpoints together; confirm the affected section shows an error and retry, and that only successful empty responses show empty copy.
3. **Favourites:** save a product from Store A, switch the active catalog to Store B, open the saved item, then remove it.
4. **Address activation:** simulate `useDeliveryPin` failure and confirm the picker remains selected-state-neutral; retry successful activation.
5. **Media and seed:** check missing, placeholder and real store hero images; run the seed only in a disposable development database and confirm no internal demo description is exposed.
6. **Web trust/location:** inspect footer copy, verify no dead legal controls, change browsing city without changing the selected delivery pin, and confirm the selected address opens Address Book.
7. **Localization:** select English, Hindi and Bhojpuri; verify Checkout and Privacy copy, long strings, text scaling and screen-reader labels. Native-speaker review of Bhojpuri is required.

## CI observation — 11 November 2026

The PR-triggered workflow `CI` run `42950210247` (run #1514) failed on both attempt 1 and the rerun (attempt 2). On each attempt the `gate (24)`, `integration` and `docker` jobs completed in roughly 1–2 seconds with `runner_id: 0` and empty step lists. The Expo SDK58 Android matrix was skipped because this branch does not match its upgrade-branch condition. The required aggregate check consequently failed. GitHub job-log retrieval returned 404, and the available job-step endpoint returned no steps.

This is **not evidence that the new TypeScript/tests passed or failed**: no command output was available. It is evidence that the workflow jobs did not expose any executed steps in these attempts. Investigate repository Actions availability/runner provisioning and rerun CI when jobs can actually start. Do not merge on the basis of these runs.

## Current verification limits

- No local repository checkout or physical Android device session was available to this GitHub-backed editing workflow; build, Vitest and Maestro/device runs have not been executed here.
- No new app screenshots were captured. Responsive header layout, checkout destination behavior and privacy error states still require device/browser inspection.
- F-03 is deliberately marked partial. The current change does not make the full 24-screen native inventory Hindi/Bhojpuri-ready.
- Do not merge this PR solely because the source edits and tests exist. Require CI, build/test results and the manual acceptance matrix above.

## Integration update — 2026-11-12

The checkout, privacy, saved-address, cross-store favourites, store-media and buyer-web trust fixes from this remediation have been carried into the food-availability integration branch. Checkout now resolves one buyer-selected GPS destination without falling back to the first saved pin; the same coordinates are used for the store-specific serviceability probe, quote and order request. The original localized account/checkout/privacy copy and regression tests are retained. The seed fixture description is cleared on both product upsert paths. These changes remain **source-integrated, not test-verified** until exact-head CI can allocate runners and Android/browser checks execute. The food branch's backend per-outlet serviceability code and the buyer remediation are reconciled in one checkout implementation rather than merged independently.

