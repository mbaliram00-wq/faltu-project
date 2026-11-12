# Buyer Mobile Bottom Tab Audit — 2026-11-12

## Scope

Buyer-mobile persistent navigation only: Home, Discover, Cart, Orders and You. Food Delivery and Grocery / Quick Commerce remain modes within Home; they are not separate bottom tabs.

## Changes in this implementation

- Localized all five visible tab labels and cart screen-reader labels in English, Hindi and Bhojpuri.
- Added a localized name to the tab-list accessibility group.
- Removed the active icon background chip; the selected tab is communicated through active tint and stronger label weight.
- Replaced the Food cart coffee-cup glyph with a takeaway-food glyph.
- Replaced broad `endsWith('Main')` visibility matching with an explicit tab-root route allow-list. Cart authentication/checkout, order detail/tracking, product/store/restaurant detail, address picker and profile subroutes do not show the dock.
- Added shared dock clearance to the guest authentication ScrollView so its content can scroll above the persistent dock.

## Regression coverage

- `src/nav/tabVisibility.test.ts`: tab roots remain visible and nested routes remain hidden.
- `src/i18n/navigation.test.ts`: English, Hindi and Bhojpuri each define all bottom-navigation strings.
- `src/a11y-labels.test.tsx`: tab roles, selected state, stable test IDs and labelled tab-list group.

## Verification status

Source changes are committed on a dedicated branch. The PR-triggered Mobile CI run #110 and CI run #1627 completed as failures, but all selected job step lists were empty and GitHub returned `BlobNotFound` (404) when job logs were requested. These runs provide no test/build output and are inconclusive for this change; they are not counted as source-level failures or passes. Run the buyer-mobile Vitest unit suite, TSX accessibility suite, TypeScript build, and Maestro smoke / first-launch / accessibility flows before merging. A physical-device visual check should cover 360dp width, large font scale, guest auth scrolling, Android gesture navigation and three locales. No runtime/device result is claimed by this audit.
