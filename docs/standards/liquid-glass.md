# Liquid Glass Standard — Mobile Functional Layer

**Last Updated:** 2026-09-24
**Status: Implemented** — normative for `apps/delivery-mobile` glass surfaces

> Sources: Apple [Materials HIG](https://developer.apple.com/design/human-interface-guidelines/materials) and the
> distilled [Liquid Glass guide](https://developer.apple.com/documentation/technologyoverviews/liquid-glass) ·
> Web parity rules: [`packages/modules/web-tokens/components.css`](../../packages/modules/web-tokens/components.css)
> (LIQUID GLASS LAYERING ARCHITECTURE, lines 9–28) · Implementation: `apps/delivery-mobile/src/{theme,ui}.tsx`.

---

## The two layers (non-negotiable)

1. **Content layer** — text, lists, cards, media. Opaque surfaces or plain translucent film only.
   **Glass never goes here.** Inline cards use `GLASS.cardFill` + specular rim, no backdrop blur.
2. **Functional layer** — header, footer, tab bar, sheets. Backdrop blur allowed, and only here.

## Platform policy (`GLASS_POLICY` in `theme.ts`)

| Platform | Material | Rationale |
| --- | --- | --- |
| iOS 26+ (SDK 54 build) | **Native `GlassView`** (`expo-glass-effect`) | Real Liquid Glass: refraction, adaptive tint, native specular. Capability-gated by `isLiquidGlassAvailable()` + `isGlassEffectAPIAvailable()` |
| iOS < 26 | `expo-blur` system materials + film + rim, gyro specular drift | Closest emulation; drift off under Reduce Motion |
| Web | `expo-blur` (RNW `backdrop-filter`) | Cheap enough at cap 3 surfaces |
| Android | **No blur** — translucent film + rim | Apple's own cross-platform guidance: blur is costly/inconsistent there; same layer read without the GPU bill |

## Caps and budgets

- Max **3** concurrently blurred viewport surfaces (header, footer, tab bar). No glass-on-glass stacking —
  chips and controls inside glass render flat (`StatusChip`, `IconButton`).
- Blur only on chrome, never on scrolling inline content (avoids per-frame GPU work on mid-range devices).
- Text-bearing surfaces keep fill alpha high enough for WCAG AA; decorative fills stay low.

## Accessibility (enforced in `ui.tsx`)

- **Reduce Transparency** → every glass surface swaps to an opaque token (`GLASS_OPAQUE`), never a hole.
- **Reduce Motion** → sheet entrance, button press spring, and tab-bar chrome animation are skipped.
- Touch targets ≥ 48dp (`MIN_TAP`).
- Increase Contrast has no React Native signal; native iOS 26 materials handle it. Do not fake it.

## Behaviour

- **Scroll edge effect**: content fades where it meets chrome instead of hard-cutting behind it.
- **Tab bar collapse**: the bar compresses slightly while scrolling down and restores on scroll up
  (motion off under Reduce Motion).
- **Color budget**: at most two tinted controls per view; accent stays on the primary action and status
  indicators. Warning tone is reserved for actions that unblock a rider.

## Verification

```bash
pnpm --filter @faltu/delivery-mobile build     # types
maestro test apps/delivery-mobile/.maestro/    # smoke + session flows (Android emulator)
```

Screenshot proof lives in Maestro run artifacts; run with animator scales at 0 to exercise Reduce Motion.

**Not verifiable on the Linux dev box:** the iOS and iOS 26 native-material paths. They are capability-gated
(`isLiquidGlassAvailable()` + `isGlassEffectAPIAvailable()`, both `try`-wrapped) and fail closed to the
expo-blur emulation, so a wrong guess degrades instead of crashing. Confirm on a real device via EAS build or
Expo Go (SDK 54+) before claiming iOS fidelity.
