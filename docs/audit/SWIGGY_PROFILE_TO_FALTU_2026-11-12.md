# Swiggy Profile → Faltu Profile: evidence and implementation

**Status: Implemented** — targeted source-backed Profile refinements landed on `fix/profile-data-trust`; CI and physical-device verification remain pending.

**Date:** 2026-11-12  
**Scope:** buyer-mobile Profile / You tab, account settings, orders, saved delivery addresses, help and profile automation. Faltu remains limited to grocery / quick commerce and restaurant delivery.

## 1. Evidence boundary

The current Swiggy app's logged-in Android profile could not be exercised in this session. The available evidence has different reliability levels and must not be treated as one current-version screen specification.

| Evidence | What it supports | Limitation |
| --- | --- | --- |
| [Refcat Swiggy UI reference](https://refcat.app/en/library/apps/swiggy-10p9d7) | Third-party index added 2026-10-11 describing 151 flows / 604 screens, including an **Editing profile** flow | The landing page lists flow names but does not expose the logged-in Profile screen details without entering its catalog. Not a Swiggy first-party statement. |
| [Gummble Swiggy Android reference](https://gummble.com/apps/swiggy-android) | A historical Android screen collection useful for older navigation/layout context | Its own page says its 249 screens were captured **2023-10-24**. It is not proof of the November 2026 layout. |
| [Grapevine account-menu image](https://www.grapevine.in/post/swiggy-indigo-offer-3ef3b96f-a0e1-46ff-b90a-479b0193bcd4) | A third-party screenshot shows grouped rows for saved lists, Addresses, Payments & Refunds, Partner Rewards, Swiggy Money/Gift Cards and Refer & Earn | Old, community-hosted image; app version and rollout cohort are unknown. Treat the exact rows as historical/directional, not current parity requirements. |
| [Swiggy App Store screenshot story](https://www.screenspo.com/apps/swiggy) | The public listing promotes customer support, live tracking, COD, UPI and card payment | Marketing screenshots, not a profile-screen walkthrough; listing also includes other Swiggy verticals outside Faltu scope. |

### Directional patterns worth adapting

1. A compact account hub groups account/fulfilment tasks instead of mixing every settings toggle into one long list.
2. Order history, saved delivery addresses and customer support are high-value destinations and should be easy to reach.
3. Payments/refunds and loyalty should appear only where the buyer can inspect real account-linked state.
4. Profile edits should make identity fields and verification constraints clear.
5. Account data failures must not be presented as a genuinely empty history or address book.

### Do not copy

Swiggy-specific wallet, membership, referral, partner-reward, dining, gifting, credit-card and multi-vertical destinations are not automatic Faltu requirements. No Faltu Profile row should point to a 404, a placeholder, an unmounted route or a service outside Food + Grocery.

## 2. Faltu source audit

Inspected the current `master` source before implementation:

- `apps/buyer-mobile/src/screens/ProfileScreen.tsx`
- `apps/buyer-mobile/src/screens/EditProfileScreen.tsx`
- `apps/buyer-mobile/src/screens/SettingsScreen.tsx`
- `apps/buyer-mobile/src/components/SettingsRow.tsx`
- `apps/buyer-mobile/src/state/OrdersContext.tsx`
- `apps/buyer-mobile/src/nav/stacks.tsx`
- `apps/buyer-mobile/src/i18n/account.ts`
- `apps/buyer-mobile/.maestro/profile/hub-routes.yaml`

### Existing strengths to preserve

- Identity card shows name and available phone/email fields; phone edits are correctly OTP-gated rather than pretending the field can be changed inline.
- Orders, favourites and delivery addresses have direct entry points.
- Active order has a track shortcut.
- Customer Support is the first row of the Account group (existing pass 6 work).
- Appearance and language display the current selection; Hindi and Bhojpuri are supported in account copy.
- Privacy & Security is a real mounted route with session/passkey/history surfaces.
- Logout asks for confirmation and attempts server-side session revocation before clearing the local token.
- Settings rows share accessible touch targets, labels, and consistent visual treatment.

### Findings

| Priority | Finding | Evidence / impact | Fix |
| --- | --- | --- | --- |
| P1 | Address read failure looked like zero saved addresses | `listDeliveryPins()` was caught and replaced with `{items: []}`; a network failure could overwrite a real address summary with “Add a delivery pin” and count 0 | Independent address load state, preserve last confirmed data, show retry and unavailable count until a successful first read |
| P1 | Order refresh failure looked like an empty history | `OrdersContext.load()` cleared orders on request failure; Profile's count could then show 0 despite an unavailable API | Retain the last confirmed page, expose loading/error state, provide Profile retry |
| P2 | Profile showed only the loaded order page count without indicating pagination | `OrdersContext` loads 20 rows at a time and exposes `hasMore`; displaying the raw current page count can imply a lifetime total | Show a `+` suffix while more pages may exist; do not invent a total |
| P2 | Maestro still expected a wallet row absent from the current Profile route | `hub-routes.yaml` referenced `profile-wallet`; current ProfileScreen/stack had no such link/screen | Remove the stale wallet step; do not restore an unbacked destination |
| P2 | Share copy presented “10 minutes” as a universal promise | Share text is not conditional on serviceability, time or capacity | Use localized “delivery in your area” copy; leave precise promises to serviceability-backed surfaces |

## 3. Implementation

Branch: `fix/profile-data-trust`

Changed surfaces:
- `ProfileScreen.tsx`: addresses load independently with stale-response protection. A failed address refresh retains the last confirmed addresses and exposes a Retry action. First-load failure shows unavailable, not zero. Orders summary uses loading/error state, adds `+` when more pages may exist, and provides a retry notice.
- `OrdersContext.tsx`: sets the loading flag during the list request; on failure it retains the last successful page and exposes the error.
- `OrdersContext.test.tsx`: verifies that a failed refresh preserves the confirmed page and loading settles.
- `ProfileScreen.layout.test.tsx`: guards address/order recovery, support ordering, pagination marker and absence of an unbacked wallet row.
- `account.ts`: adds recovery messages and corrected share copy in English, Hindi and Bhojpuri.
- `hub-routes.yaml`: removes the obsolete wallet route check.
- `buyer-app-visual-review.md`: records the pass and clarifies the wallet screenshot is historical only.

No new backend endpoint, payment method, loyalty program, wallet balance, referral feature or membership tier was invented.

## 4. Target information architecture

Keep the existing compact hierarchy:

1. **Identity** — name, phone/email where available, edit profile.
2. **Quick summary** — confirmed order-page count (with `+` if paginated), favourites and saved-address count; unknown state is not shown as zero.
3. **Active delivery** — track current order only when an active order exists in the last confirmed order page.
4. **Account** — Customer Support first, Orders, Favourites, Addresses, Offers and Returns.
5. **Preferences** — Inbox, notification settings, Appearance, Language, Settings.
6. **Privacy & account actions** — Privacy & Security, report/rate/share and confirmed logout.

Do not add Payments & Refunds, Wallet, Partner Rewards, Swiggy One-like membership or Refer & Earn until Faltu has a live buyer-facing contract, security model, support workflow and unit-economics case for the relevant feature.

## 5. Verification plan

Run from repository root / app workspace on this exact branch:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
```

Then run `apps/buyer-mobile/.maestro/profile/hub-routes.yaml` and the edit-profile flow on a physical Android device. Include:
- saved addresses with successful load, genuine empty list, first-load failure, stale-data refresh failure, Retry success;
- zero orders, first page with fewer than 20, full 20-row page with `hasMore`, order-list failure and retry;
- dark/light and English/Hindi/Bhojpuri display;
- screen reader labels and tap targets with the floating tab bar;
- app background/foreground while account requests are in flight.

**Execution status:** this session used GitHub-only repository inspection and commits. Local pnpm tests, TypeScript build, Maestro, emulator and physical-device checks have not been run. Do not merge until those checks pass and CI failure details are available.
