# Theme & Color System — Audit Findings (Faltu buyer-mobile)

**Updated:** 2026-11-12. **Scope:** runtime theme tokens and bottom-navigation colour usage.
**Status:** Source audit refreshed. No global token palette was changed in this update.

## 1. Runtime colour sources

- **Shared theme tokens:** `packages/modules/web-tokens/rn-tokens.ts` exports light and dark buyer palettes consumed by buyer-mobile through `useTheme()`.
- **Brand accent:** light `#0f766e`; dark `#2dd4bf`. These are the selected-navigation accents after this update.
- **Service accents:** `ServiceContext.tsx` keeps Food light `#c2410c` / dark `#fdba74`, and Grocery light `#166534` / dark `#4ade80`. These remain service-context accents; they are no longer used to colour the selected bottom-navigation destination.
- **Navigation neutrals:** inactive labels/icons use `textMuted`; dock uses `surface`, `borderStrong` and the existing raised elevation.
- **Cart badge:** uses `danger` for its fill and `textOnError` for its count.

The old values `#ea580c` (Food) and `#16a34a` (Grocery) listed as current in the 2026-10-26 notes are stale. The current source of truth is `ServiceContext.tsx`; the darker light-mode candidates from that earlier audit have since been adopted.

## 2. Contrast calculations from current tokens

Ratios below were calculated from sRGB relative luminance. They are not captured screenshot measurements.

| Element | Light | Dark |
|---|---:|---:|
| Active tab text/icon against surface | 5.47:1 | 7.86:1 |
| Inactive tab text/icon against surface | 4.76:1 | 5.71:1 |
| Cart badge count against danger fill | 4.83:1 | 5.84:1 |
| Cart badge fill against navigation surface | 4.83:1 | 5.29:1 |

All navigation text pairs exceed the WCAG AA 4.5:1 normal-text threshold. Badge fills also exceed 3:1 against the navigation surface. The badge count is small text, so its 4.5:1 text contrast check is the relevant stricter requirement.

The dock outline is a visual hierarchy treatment, not text content; it is not described as a WCAG text-contrast pass. The component now uses the stronger border token plus the existing elevation to distinguish the floating dock from the page.

## 3. Implementation decisions

- Keep Food orange and Grocery green for mode-specific content and actions.
- Use one shared brand accent for the selected navigation destination so the selected route means the same thing in either service mode.
- Keep inactive tabs neutral; avoid making all five tabs chromatic.
- Keep the active-state background pill removed. The active colour, bold label, selected accessibility state and compact underline provide redundant selection cues.
- Keep the dock neutral. Strengthen its perimeter with the semantic `borderStrong` token rather than introducing a new colour or a translucent glass layer.

This follows the single-accent principle in `docs/UI_UX_SYSTEM.md`: reserve chromatic emphasis for actionable/selected elements and keep the rest neutral.

## 4. Automated regression coverage

`apps/buyer-mobile/src/nav/tabBarColors.test.ts` checks:

- Light and dark active-tab brand accent against the navigation surface.
- Light and dark inactive-tab text against the navigation surface.
- Light and dark cart badge count against the danger fill.
- Light and dark cart badge fill separation from the navigation surface.

`apps/buyer-mobile/src/a11y-labels.test.tsx` also checks that the active marker renders only for the selected destination.

## 5. Verification limits

This update has been reviewed against the current source tokens and component code. It has not yet been run through the app's Vitest suites or TypeScript build in this environment, and no fresh emulator or physical-device screenshots were captured. Confirm the floating dock edge and indicator placement in light/dark mode on Android before merging.
