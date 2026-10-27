# Theme & Color System — Audit Findings (Faltu buyer-mobile)

**Date:** 2026-10-26 (post release-gate). **Scope:** `apps/buyer-mobile` + shared `packages/modules/web-tokens`.
**Status:** Audit only. No token or color changes applied yet.

## 1. Verified code findings

- **Single source of truth:** `packages/modules/web-tokens/rn-tokens.ts` exports `light`, `dark`, `partnerDark`, `partnerLight` (`FaltuTheme`). All buyer-mobile screens consume via `useTheme()` → `@faltu/web-tokens/rn`. A token-only edit propagates app-wide.
- **Appearance persistence:** `ThemeProvider.tsx` stores `faltu:settings:appearance` in AsyncStorage (`system` default). `system` follows OS via `useFaltuTheme({ dark: undefined })`. Light/Dark/System all wired and persisted. No code defect found in the mechanism.
- **Mode-specific accent already exists:** `ServiceContext.tsx` defines `FOOD_CONFIG.tint = #ea580c` / `GROCERY_CONFIG.tint = #16a34a` with `tintSoft`/`onTint`, consumed as `config.tint`. Brand accent (teal `#0f766e`) is separate from service tint — good separation; do not collapse.
- **Hard-coded colors in buyer-mobile src are few (~9 sites):** `SearchScreen.tsx` `#ffffff`×3 (filter badge/voice button), `ProductTile.tsx` `#ffffff` (offer badge text), `ServiceContext.tsx` tints, `mediaTint.ts` pastel palette (intentional letter-tile fallback — out of scope per prior decision).
- **Dark palette:** distinct text hierarchy already present (text/textStrong/secondary/tertiary/muted/disabled), not all slate-400. Status surfaces exist for dark.
- **Typography:** `theme/type.ts` uses fixed px sizes with no font-scale multiplier — accessibility risk, but out of this color scope.
- **Tests:** `web-tokens/tokens.test.ts` covers tokens; `a11y-labels.test.tsx` covers component a11y. Both must stay green.

## 2. Screenshot-observed visual inconsistencies

- Food Home: orange service tint (`#ea580c`) on chips/CTAs — consistent with `FOOD_CONFIG`. Offer badge orange matches.
- Grocery Home: green service tint (`#16a34a`) — consistent with `GROCERY_CONFIG`.
- Light surfaces: white cards on `#f8fafc`/`#f1f5f9` backgrounds — low contrast between `bg` and `bgRaised` (both near-white) can flatten hierarchy.
- Dark mode: no fresh dark screenshot captured this cycle; prior `docs/audit/current-dark.png` not re-inspected. Assumed slate-900 surfaces.
- Price savings (`#047857`) and stock-available (`#047857`) share one green — fine, but indistinguishable from grocery tint in some contexts.

## 3. Assumptions requiring runtime verification

- Contrast ratios (WCAG AA 4.5:1 body) of the candidate palette on the actual device — must be measured after applying, not assumed.
- Dark-mode visual result — needs a fresh dark screenshot pass.
- Lower-end device rendering of new surface colors — color-only change, no perf impact expected, but must be confirmed.
- Font scaling with the unchanged type scale — not addressed by this palette work.

## 4. Proposed token changes (candidate palette — validate contrast before adopting)

Shared brand (light): `bg #F6F8FC`, `bgRaised #F1F5F9`, `surface #FFFFFF`, `text #111827`, `textMuted #64748B`, `accent #0F766E`, `offer #EA580C`.
Shared brand (dark): `bg #0B1220`, `surface #151F30`, `surfaceHigh #1D2A3E`, `text #F1F5F9`, `textMuted #A0AEC0`, `accent #2DD4BF`, `offer #FB923C`.
Service tints (ServiceContext): Food `#C2410C` (was `#EA580C`) and Grocery `#166534` (was `#16A34A`) — both improve text contrast on white (4.6:1 and 5.9:1 vs 3.4:1/3.3:1).

Affected: all screens via tokens (single edit point), plus `ServiceContext.tsx` tints and the ~4 hardcoded `#ffffff` sites (SearchScreen, ProductTile) → replace with `colors.textOnAccent`/`colors.textOnAccentPrimary`.

## 5. Open question before implementation

Adopting the candidate palette changes the Food accent from `#EA580C` to `#C2410C` and Grocery from `#16A34A` to `#166534`. This is a visible brand shift on chips/CTAs across Home, Search, Cart. Confirm acceptance of the darker, contrast-passing tints before I apply the token edit (single centralized change to `rn-tokens.ts` + `ServiceContext.tsx`), rebuild, and re-verify on device.

No mass recoloring performed. Awaiting confirmation.
