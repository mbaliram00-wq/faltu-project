# Buyer Mobile Bottom Tab Audit — 2026-11-12

## Scope

Buyer-mobile persistent navigation only: Home, Discover, Cart, Orders and You. Food Delivery and Grocery / Quick Commerce remain modes within Home; they are not separate bottom tabs.

## Changes in this implementation

- Localized all five visible tab labels and cart screen-reader labels in English, Hindi and Bhojpuri.
- Added a localized name to the tab-list accessibility group.
- Removed the active icon background chip; the selected tab is communicated through the shared brand accent, stronger label weight and compact underline marker.
- Replaced the Food cart coffee-cup glyph with a takeaway-food glyph.
- Replaced broad `endsWith('Main')` visibility matching with an explicit tab-root route allow-list. Cart authentication/checkout, order detail/tracking, product/store/restaurant detail, address picker and profile subroutes do not show the dock.
- Added shared dock clearance to the guest authentication ScrollView so its content can scroll above the persistent dock.

## Regression coverage

- `src/nav/tabVisibility.test.ts`: tab roots remain visible and nested routes remain hidden.
- `src/i18n/navigation.test.ts`: English, Hindi and Bhojpuri each define all bottom-navigation strings.
- `src/a11y-labels.test.tsx`: tab roles, selected state, stable test IDs and labelled tab-list group.

## Verification status

Source changes are committed on a dedicated branch. The original PR-triggered workflows #110 / #112 and #1627 / #1629 failed without actionable step output. After the colour update, Mobile CI #114 / #115 and CI #1631 / #1632 also completed as failures. Rerunning the failed jobs for #114 / #1631 (attempt 2) did not change the result: buyer-mobile, other mobile-app, integration, docker and gate jobs all completed without starting a runner (`runner_id: 0`, empty runner name, zero steps). The later runs #115 / #1632 show the same no-runner pattern. GitHub returned `BlobNotFound` (404) for a selected job-log download. This is consistent with a pre-runner execution failure, but the available records do not expose the root cause. No repository test, typecheck or build command is shown as executed, so these workflow runs are inconclusive—not source-level passes or failures. Run the buyer-mobile Vitest unit suite, TSX accessibility suite, TypeScript build, and Maestro smoke / first-launch / accessibility flows before merging. A physical-device visual check should cover 360dp width, large font scale, guest auth scrolling, Android gesture navigation and three locales. No runtime/device result is claimed by this audit.


## Colour audit — implementation update (2026-11-12)

The bottom-navigation colour review is now implemented on this branch.

- The selected destination now uses the shared theme brand accent (`colors.accent`) in both Food and Grocery modes. Service identity remains expressed by Food/Grocery content accents; the selected destination no longer changes hue when the service switcher changes.
- Inactive destinations continue to use `colors.textMuted`.
- The dock uses `colors.borderStrong` with the existing raised elevation to make its edge more legible without adding a filled active-tab pill.
- A compact 20 × 3 dp indicator under the active icon adds a shape cue alongside the active icon colour and bold label.
- Added colour contrast regression coverage for active/inactive labels and cart badges in light and dark themes in `src/nav/tabBarColors.test.ts`.
- Added a component-level assertion that the selected marker is present only for the active tab.

Contrast ratios are computed from the runtime theme token values using WCAG relative luminance. The test checks text pairs against 4.5:1 and badge shape separation against 3:1. This is source/token verification, not a screenshot, Android emulator, or physical-device visual sign-off.

## Remaining verification gate

Run the buyer-mobile unit suite, TSX accessibility suite and TypeScript build, then verify light/dark appearance, Food/Grocery switching, selected-tab marker, cart badge, edge appearance and tap targets on Android (including the moto g85 5G). Keep this pull request draft until CI is actionable and the physical-device pass is complete.
