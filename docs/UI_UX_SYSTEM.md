# Design System & UI/UX

**Last Updated:** 2026-08-18 (senior review: AA contrast fixes, teal/emerald split, focus-ring + scrim + z-index + destructive tokens, density reconciliation, layout/formatting/domain-pattern sections)
**Status: Design Reference — Stage 2+**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


Faltu uses a unified design system across all ten apps (buyer, delivery, partner, admin, picker-packer, kitchen,
support-agent, manager, rider-onboarding, supplier) plus the ad-platform surface to ensure visual consistency and
development speed. (ARCHITECTURE.md §5.7 lists the 8 Stage 1–2 apps; rider-onboarding and supplier are ecosystem
surfaces shipping Phase 3+, and the ad-platform is Stage 3 — the design system defines their tokens up front so they
launch on-brand.)

---

## Color System Architecture

Colors are organized in a three-layer token architecture:

1. **Primitives** (raw values) — the full palette scale, no semantic meaning
2. **Semantic tokens** (purpose aliases) — what colors mean, not what they are
3. **Component tokens** (scoped) — component-specific overrides (only when needed)

All primitives are defined in **OKLCH** color space for perceptual uniformity — colors at the same lightness step appear
equally bright across all hues. Light and Dark modes are separate value sets on the semantic layer, not inversions.

### Figma Variables Architecture Rules

The token architecture maps to Figma Variables as follows:

1. **One collection per concern** — color, spacing, radius are separate collections
2. **Modes for variants of the same concern** — light/dark is a mode, not a separate collection; brand variants =
   additional modes
3. **Primitives have no modes** — `teal-500` is always `oklch(62.3% 0.15 160)`
4. **Semantic tokens carry all modes** — light, dark, brand A, brand B
5. **Scope primitives to "none"** — designers should never apply a primitive directly to a layer
6. **Scope semantic tokens to their property type** — color to fills/strokes, spacing to layout constraints
7. **Never alias semantic → semantic** — chain length is always 3 (component → semantic → primitive)
8. **Export only semantic tokens to code** — primitives are internal to the design system

**Figma → Code pipeline:**

```
Figma Variables (modes: light, dark, brand-A, brand-B)
    │  TokensBrücke / Tokens Studio plugin
    ▼
W3C DTCG JSON
    │  Style Dictionary / Panda CSS
    ▼
CSS vars + Tailwind config
```

---

## Design Philosophy

### Single-Accent Color Strategy

One chromatic accent for all actionable elements — nothing else gets color. Text hierarchy uses weight and size, not
tint. Card separation uses hairlines or shadows, not color. The accent is reserved exclusively for: action buttons,
active states, links, verification badges. Everything else is neutral.

### Calm Interfaces

Reduce cognitive load: fewer choices, progressive disclosure, gentle transitions, predictable behavior. No sudden UI
surprises. Every animation must answer "what just happened, what is happening, and what will happen next."

### Motion as Information, Not Decoration

Every transition exists to make a state change legible. If a micro-interaction does not serve a functional purpose, it
is friction, not delight.

### Accessibility is Infrastructure

WCAG compliance is designed in from wireframe stage — never retrofitted. Features for users with disabilities routinely
improve the experience for all users (curb-cut effect).

---

## Design Tokens

### 1. Primitives — Raw Palette

All primitives use OKLCH for perceptual uniformity. The neutral scale is zinc-tinted (cool undertone), never pure gray.

| Shade   | Neutral (Zinc) | Primary (Teal) | Success (Emerald) | Warning (Amber) | Error (Red) |
| ------- | -------------- | -------------- | ----------------- | --------------- | ----------- |
| **50**  | `#FAFAFA`      | `#F0FDFA`      | `#ECFDF5`         | `#FFFBEB`       | `#FEF2F2`   |
| **100** | `#F4F4F5`      | `#CCFBF1`      | `#D1FAE5`         | `#FEF3C7`       | `#FEE2E2`   |
| **200** | `#E4E4E7`      | `#99F6E4`      | `#A7F3D0`         | `#FDE68A`       | `#FECACA`   |
| **300** | `#D4D4D8`      | `#5EEAD4`      | `#6EE7B7`         | `#FCD34D`       | `#FCA5A5`   |
| **400** | `#A1A1AA`      | `#2DD4BF`      | `#34D399`         | `#FBBF24`       | `#F87171`   |
| **500** | `#71717A`      | `#14B8A6`      | `#10B981`         | `#F59E0B`       | `#EF4444`   |
| **600** | `#52525B`      | `#0D9488`      | `#059669`         | `#D97706`       | `#DC2626`   |
| **700** | `#3F3F46`      | `#0F766E`      | `#047857`         | `#B45309`       | `#B91C1C`   |
| **800** | `#27272A`      | `#115E59`      | `#065F46`         | `#92400E`       | `#991B1B`   |
| **900** | `#18181B`      | `#134E4A`      | `#064E3B`         | `#78350F`       | `#7F1D1D`   |
| **950** | `#09090B`      | `#042F2E`      | `#022C22`         | `#451A03`       | `#450A0A`   |

**Key choices:**

- Neutral 950 (`#09090B`) replaces pure black — deep enough for OLED but avoids the "void" feel of `#000000`
- Neutral 50 (`#FAFAFA`) replaces pure white — reduces eye strain vs `#FFFFFF`
- Zinc undertone (cool) chosen over stone (warm) per SaaS/dashboard industry standard
- Primary uses the **true Teal scale** — an earlier revision shipped Emerald values in the Teal column, making brand
  actions indistinguishable from success feedback. Teal (hue ≈ 175) and Emerald (hue ≈ 152) now read as clearly
  different greens in UI.
- `color/interactive/default` maps to primary/700 (`#0F766E`) — the same accent the live `*-web` tokens already ship, so
  no rebrand is needed when `@faltu/ui` lands (only the neutral scale shifts slate → zinc)
- All reference values use Tailwind Zinc/Teal/Emerald/Amber/Red scales for code parity

### 2. Spacing Scale

4px base grid. All spacing values are multiples of 4.

| Token | px | rem | Usage |
|-------|-----|-----|-------|
| `space/2xs` | 4 | 0.25 | Icon padding, inline badge margin |
| `space/xs` | 8 | 0.5 | Card inner padding (compact), icon-to-label gap |
| `space/sm` | 12 | 0.75 | Card inner padding (default), button horizontal padding |
| `space/md` | 16 | 1 | Section padding, card gap in lists |
| `space/lg` | 24 | 1.5 | Page margin, bottom sheet padding |
| `space/xl` | 32 | 2 | Between major sections, modal padding |
| `space/2xl` | 48 | 3 | Page top/bottom padding, hero spacing |
| `space/3xl` | 64 | 4 | Full-screen empty state padding |

Spacing is exposed as CSS variables (`--space-{token}`) and React Native theme tokens (`theme.space.{token}`).
Never use fixed pixel values outside the spacing scale.

### 3. Typography

Font stack: Inter (UI, Latin), Noto Sans (UI, Devanagari), Noto Naskh Arabic (UI, Arabic).

| Token | Weight | Size (px) | Line Height | Usage |
|-------|--------|-----------|-------------|-------|
| `text/h1` | Bold (700) | 28 | 36 | Page title (buyer-app home heading) |
| `text/h2` | SemiBold (600) | 22 | 28 | Section heading |
| `text/h3` | SemiBold (600) | 18 | 24 | Card title |
| `text/body/lg` | Regular (400) | 16 | 24 | Primary body text, order details |
| `text/body` | Regular (400) | 14 | 20 | Default body, list items, descriptions |
| `text/body/sm` | Regular (400) | 13 | 18 | Secondary text, metadata |
| `text/caption` | Regular (400) | 12 | 16 | Labels, timestamps, badges |
| `text/overline` | Medium (500) | 10 | 14 | Overline labels, table headers |
| `text/button/lg` | SemiBold (600) | 16 | 24 | Primary button labels |
| `text/button` | SemiBold (600) | 14 | 20 | Secondary/compact button labels, tab labels |
| `text/price` | SemiBold (600) | 20 | 26 | Price display (always paisa → rupees) |
| `text/price/lg` | Bold (700) | 28 | 36 | Large price (cart total, checkout) |

Text hierarchy uses weight and size, not color. See Accessibility section for minimum contrast ratios.

- `text/overline` renders uppercase with +8% letter-spacing.
- Prices, countdown timers, and all numeric readouts use tabular figures
  (`font-feature-settings: 'tnum'` / `fontVariant: ['tabular-nums']`) — digits never cause layout jitter as values change.
- Indic scripts (Noto Sans Devanagari, Bengali, Tamil…) increase line-height by ~15% at the same token — their
  ascenders/descenders are taller than Latin's.
- 12px is the minimum for information-bearing text; `text/overline` (10px) is for decorative labels only.

### 4. Elevation & Shadows

| Token | Light Mode | Dark Mode | Usage |
|-------|-----------|-----------|-------|
| `shadow/xs` | `0 0 1px rgba(24,24,27,0.05)` | `0 0 1px rgba(0,0,0,0.20)` | Hairline divider, subtle separation |
| `shadow/sm` | `0 1px 2px rgba(24,24,27,0.06)` | `0 1px 2px rgba(0,0,0,0.24)` | Card default, sheet header |
| `shadow/md` | `0 4px 6px -1px rgba(24,24,27,0.08)` | `0 4px 6px -1px rgba(0,0,0,0.32)` | Elevated card, dropdown, bottom sheet |
| `shadow/lg` | `0 10px 15px -2px rgba(24,24,27,0.10)` | `0 10px 15px -2px rgba(0,0,0,0.40)` | Modal, drawer, dialog |
| `shadow/xl` | `0 20px 25px -4px rgba(24,24,27,0.12)` | `0 20px 25px -4px rgba(0,0,0,0.48)` | Full-screen overlay, FAB, alert dialog |

Shadow color: neutral/900 (`#18181B`) in light mode, pure black in dark mode. Dark mode uses ~4× the opacity of light
mode at the same elevation — shadows on dark backgrounds need more definition to stay visible.

### 5. Border Radius

| Token | Value | Usage |
|-------|-------|-------|
| `radius/none` | 0 | Full-bleed images, edge-to-edge banners |
| `radius/xs` | 4 | Input fields, badges, table cells |
| `radius/sm` | 6 | Buttons, cards (default), list items |
| `radius/md` | 10 | Bottom sheet, modal, dialog |
| `radius/lg` | 14 | FAB, search bar, pill-style chips |
| `radius/xl` | 20 | Large cards, hero sections |
| `radius/full` | 9999 | Circular avatars, dot indicators |

Cards (compact ops apps) use `radius/sm`. Buyer-facing cards may use `radius/md`.

### 5a. Layering (z-index)

Without a shared scale, overlays collide (zIndex: 9999 wars). Fixed scale, per platform:

| Token | Value | Usage |
|-------|-------|-------|
| `z/base` | 0 | Default content flow |
| `z/sticky` | 100 | Sticky headers, filter bars |
| `z/header` | 200 | App header / top navigation |
| `z/overlay` | 300 | Scrim / backdrop (`color/overlay/scrim`) |
| `z/sheet` | 400 | Bottom sheets, drawers |
| `z/modal` | 500 | Dialogs, alert dialogs |
| `z/toast` | 600 | Toasts, banners — topmost interactive layer |
| `z/dev` | 900 | Debug overlays (dev builds only) |

On React Native, prefer a portal (e.g. `react-native-portalize`, RN Modal) for global overlays rather than fighting
zIndex across platforms; the scale governs stacking within a portal host.

### 5b. Component Tokens (Layer 3) — Examples

Component tokens alias semantics per component variant, named `{component}/{variant}/{property}`:

| Component Token | Resolves To |
| --------------- | ----------- |
| `button/primary/bg` | `color/interactive/default` |
| `button/primary/bg-hover` | `color/interactive/hover` |
| `button/primary/text` | `color/text/on-accent` |
| `button/destructive/bg` | `color/interactive/destructive` |
| `card/default/radius` | `radius/sm` |
| `card/default/shadow` | `shadow/sm` |
| `input/default/border` | `color/border/default` |
| `input/focus/ring` | `color/focus-ring` |
| `badge/success/bg` | `color/status/success-surface` |
| `badge/success/text` | `color/status/success` |

Create a component token only when a component is consumed by ≥2 apps or has ≥3 states; otherwise reference semantic
tokens directly. Chain length stays 3: component → semantic → primitive.

### 6. Semantic Tokens — Light Mode

Semantic tokens are purpose-aliases. Components reference these, never primitives directly. Contrast values below are
measured (sRGB relative luminance) against `color/bg/page` (`#FAFAFA`).

| Token                        | Primitive Alias    | Use Case                                                        |
| ---------------------------- | ------------------ | --------------------------------------------------------------- |
| `color/bg/page`              | `neutral/50`       | App background, screen canvas                                   |
| `color/bg/surface`           | `neutral/100`      | Card backgrounds, elevated panels                               |
| `color/bg/surface-raised`    | `white`            | Modals, sheets, overlays                                        |
| `color/bg/input`             | `white`            | Text inputs, search fields                                      |
| `color/overlay/scrim`        | `neutral/950 @ 40%`| Backdrop behind modals, sheets, drawers                         |
| `color/text/primary`         | `neutral/900`      | Headlines, body text                                            |
| `color/text/secondary`       | `neutral/500`      | Labels, timestamps, metadata (4.75:1 — passes AA)               |
| `color/text/tertiary`        | `neutral/400`      | Placeholder/disabled text only (2.5:1) — never carries meaning  |
| `color/text/on-accent`       | `white`            | Text on filled interactive/destructive buttons                  |
| `color/border/default`       | `neutral/200`      | Cards, dividers, input outlines                                 |
| `color/border/strong`        | `neutral/300`      | Active borders, selected outlines                               |
| `color/focus-ring`           | `primary/700`      | 2px focus indicator, 2px offset (WCAG 2.4.7)                    |
| `color/interactive/default`  | `primary/700`      | Filled buttons, links, active nav — 5.2:1 on page, 5.5:1 white text (AA) |
| `color/interactive/hover`    | `primary/800`      | Button hover state                                              |
| `color/interactive/muted`    | `primary/50`       | Selected chip/tab background tint                               |
| `color/interactive/disabled` | `neutral/200`      | Disabled controls                                               |
| `color/interactive/destructive` | `error/600`     | Destructive buttons (delete, cancel) — 4.8:1 white text (AA)    |
| `color/interactive/destructive-hover` | `error/700` | Destructive hover                                        |
| `color/status/success`       | `success/700`      | Delivered, payment confirmed (5.3:1 text-safe)                  |
| `color/status/warning`       | `warning/700`      | Delay alerts, near-SLA (4.8:1 text-safe)                        |
| `color/status/error`         | `error/600`        | Failures, validation errors (4.6:1 text-safe)                   |
| `color/status/info`          | `neutral/600`      | Informational banners — neutral by design (single-accent rule)  |
| `color/status/success-surface` | `success/50`    | Success badge/banner background                                 |
| `color/status/warning-surface` | `warning/50`    | Warning badge/banner background                                 |
| `color/status/error-surface` | `error/50`         | Error badge/banner background                                   |
| `color/status/info-surface`  | `neutral/100`      | Info banner background                                          |
| `color/skeleton/base`        | `neutral/200`      | Shimmer fill                                                    |
| `color/skeleton/glow`        | `neutral/300`      | Shimmer sweep                                                   |

**Rules:**

- Status tokens are text-safe (≥4.5:1 on `bg/page`) — they reference 600/700 shades, never 500. Pair
  `color/status/*-surface` (background) with `color/status/*` (text/icon) for badges and banners.
- An earlier revision set `interactive/default` at primary/600 (3.6:1) and status colors at 500 shades (warning was
  2.1:1) — both failed the WCAG targets in the Accessibility section. Do not re-lighten these tokens.
- `color/text/tertiary` fails AA by design — it is reserved for placeholders and disabled states, which are exempt.
  Never use it for information-bearing text.

### 7. Semantic Tokens — Dark Mode

Dark mode is not an inversion — each token is manually adjusted to maintain contrast and perceptual weight. Contrast
values are measured against `color/bg/page` (`#09090B`).

| Token                        | Primitive Alias    | Light Equivalent   | Notes                                             |
| ---------------------------- | ------------------ | ------------------ | ------------------------------------------------- |
| `color/bg/page`              | `neutral/950`      | `neutral/50`       |                                                   |
| `color/bg/surface`           | `neutral/900`      | `neutral/100`      |                                                   |
| `color/bg/surface-raised`    | `neutral/800`      | `white`            |                                                   |
| `color/bg/input`             | `neutral/800`      | `white`            |                                                   |
| `color/overlay/scrim`        | `black @ 60%`      | `neutral/950 @ 40%`| Deeper — dark surfaces need more separation       |
| `color/text/primary`         | `neutral/50`       | `neutral/900`      | 19.1:1 on page (exceeds AAA)                      |
| `color/text/secondary`       | `neutral/400`      | `neutral/500`      | 7.8:1                                             |
| `color/text/tertiary`        | `neutral/500`      | `neutral/400`      | Placeholder/disabled only                         |
| `color/text/on-accent`       | `neutral/950`      | `white`            | Inverted — dark text on bright teal (10.7:1)       |
| `color/border/default`       | `neutral/700`      | `neutral/200`      |                                                   |
| `color/border/strong`        | `neutral/600`      | `neutral/300`      |                                                   |
| `color/focus-ring`           | `primary/400`      | `primary/700`      |                                                   |
| `color/interactive/default`  | `primary/400`      | `primary/700`      | 10.7:1 on page                                    |
| `color/interactive/hover`    | `primary/300`      | `primary/800`      |                                                   |
| `color/interactive/muted`    | `primary/950`      | `primary/50`       |                                                   |
| `color/interactive/disabled` | `neutral/700`      | `neutral/200`      |                                                   |
| `color/interactive/destructive` | `error/400`    | `error/600`        | On-accent text is `neutral/950`                   |
| `color/interactive/destructive-hover` | `error/300` | `error/700`   |                                                   |
| `color/status/success`       | `success/400`      | `success/700`      | 10.4:1                                            |
| `color/status/warning`       | `warning/400`      | `warning/700`      | 11.9:1                                            |
| `color/status/error`         | `error/400`        | `error/600`        | 7.2:1 (was `error/500` at 5.3:1)                  |
| `color/status/info`          | `neutral/400`      | `neutral/600`      |                                                   |
| `color/status/success-surface` | `success/950`   | `success/50`       |                                                   |
| `color/status/warning-surface` | `warning/950`   | `warning/50`       |                                                   |
| `color/status/error-surface` | `error/950`        | `error/50`         |                                                   |
| `color/status/info-surface`  | `neutral/800`      | `neutral/100`      |                                                   |
| `color/skeleton/base`        | `neutral/800`      | `neutral/200`      |                                                   |
| `color/skeleton/glow`        | `neutral/700`      | `neutral/300`      |                                                   |

**Critical fix:** an earlier revision kept on-accent = white in dark mode — white on teal-500 measures 2.5:1, a hard
WCAG failure on every filled button. Dark-mode filled buttons use `primary/400` backgrounds with `neutral/950` text.

### 8. Single-Accent Rule

Faltu follows a **single-accent color strategy** — `color/interactive/*` (teal) is the only chromatic accent for
actionable UI. All other chromatic tokens (`success`/`warning`/`error`/`info`) are reserved for semantic feedback and
operational context.

**Enforcement:**

- `color/interactive/*` must only appear on actionable or active elements — never decorative backgrounds, borders, or
  body text
- If every pixel of teal were removed from a screen, the remaining achromatic layout must still communicate the full
  information architecture
- Semantic feedback colors (`success`/`warning`/`error`) may appear as indicator badges, alert banners, and status text
  — never as button fills unless the action is destructive (delete, cancel)
- Destructive actions use the dedicated `color/interactive/destructive` tokens (§6/§7) — not the brand accent, and never
  a hand-rolled red
- `color/status/info` is intentionally neutral — informational surfaces must not borrow the accent (keeps accent =
  actionable). An earlier revision aliased info to `primary/600`, which violated the rule above
- Neon operational colors (`#39FF14`, `#FF073A`) are restricted to warehouse/ops apps (picker-packer-app, kitchen-app)
  and must never appear in buyer/delivery surfaces

### 9. Brand Accent Variants (Multi-Brand)

When a partner brand requires a different accent color, the change is isolated to the semantic token layer only —
primitives, neutral palette, motion, and spacing remain shared.

| Token                        | Faltu (Teal)               | Example: ACME (Blue) | Example: Gourmet (Violet) |
| ---------------------------- | --------------------------- | -------------------- | ------------------------- |
| `color/interactive/default`  | `primary/700`               | `blue/700`           | `violet/700`              |
| `color/interactive/hover`    | `primary/800`               | `blue/800`           | `violet/800`              |
| `color/interactive/muted`    | `primary/50`                | `blue/50`            | `violet/50`               |
| `color/interactive/disabled` | `neutral/200` _(unchanged)_ | `neutral/200`        | `neutral/200`             |

**Rules:**

- Only `color/interactive/*` tokens change — never neutrals, feedback colors, or spacing
- The substitute accent must be at equal OKLCH lightness to the original (L≈40–45% for default, L≈33–38% for hover) —
  dark enough that white text on a filled button passes ≥4.5:1
- Accent substitution is a Figma Variables mode on the semantic collection — not a separate file or token set
- Brand accent modes are validated against the same contrast targets: ≥4.5:1 for text, ≥3:1 for UI components

### 10. Density Axis

Density is a separate mode from light/dark — it lives in its own Figma Variables collection and CSS layer. Never coupled
to theme.

| Token                 | Spacing Scale | Component Padding (default button) | Border Radius    | Best For                                  |
| --------------------- | ------------- | ---------------------------------- | ---------------- | ----------------------------------------- |
| `density/comfortable` | 4px × 1.25    | 16px (`space/md`)                  | 10px (`radius/md`) | Content-heavy screens, readability-first |
| `density/default`     | 4px × 1       | 12px (`space/sm`)                  | 6px (`radius/sm`)  | Balanced, general UI                      |
| `density/compact`     | 4px × 0.75    | 8px (`space/xs`)                   | 4px (`radius/xs`)  | Data dashboards, tables, power-user tools |

Scale factors multiply the 4px base and round to the nearest grid step; padding and radius always resolve to named
tokens (an earlier draft listed 12/8/6px padding and 12/8/4px radii, which matched no token).

**Rules:**

- Density affects spacing and radius tokens only — never typography, color, or motion
- Density defaults to `default` on all apps
- `picker-packer-app` may ship `compact` as its default density mode. `dark-store-app` (archived) previously used compact density.
- `buyer-app` and `delivery-app` must never go below `default` density
- Density preference is user-overridable in settings (System / Comfortable / Default / Compact)

**Implementation:** Density is managed via a React `DensityContext` provided at the app root. Components consume the active density value through a `useDensity()` custom hook, which returns the current density token (`comfortable` | `default` | `compact`). Each component selects the appropriate spacing/sizing variant based on the token, ensuring consistent density application across the screen.

---

## Motion & Feedback

### Principles

1. **Purpose-gated** — every animation must serve a functional purpose (state change, attention direction, spatial
   continuity). Decorative-only motion is rejected.
2. **Spring physics** — springs replace fixed durations. Motion adapts naturally to interruption (a second tap while the
   first animation is running should feel continuous).
3. **Proximity hover** — on web/desktop pointers, interactive elements show a highlight before contact, previewing where
   the action will land. Touch screens have no hover — mobile expresses the same intent through pressed states.
   Proximity feedback is progressive enhancement, never required to operate the UI.
4. **`prefers-reduced-motion`** — all motion collapses to a clean static state when the OS accessibility setting is
   active. Animation loops never run. This is enforced at the component level, not opt-in.

### Haptic Feedback

| Type                 | Use Case                            | Pattern                                  |
| -------------------- | ----------------------------------- | ---------------------------------------- |
| **Impact (success)** | Payment confirmed, order placed     | Single sharp tap + green burst animation |
| **Impact (light)**   | Item added to cart, list item moved | Short tick                               |
| **Impact (warning)** | Order cancelled, SLA breach         | Double buzz                              |
| **Selection**        | Tab switch, filter change           | Subtle click                             |
| **Notification**     | Incoming dispatch offer, new ticket | Repeating pulse (until acknowledged)     |

### Transition Speeds

| Token      | Duration | Curve            | Use Case                                                                              |
| ---------- | -------- | ---------------- | ------------------------------------------------------------------------------------- |
| `instant`  | 0ms      | —                | Theme swap, data refresh                                                              |
| `quick`    | 150ms    | ease-out         | Hover states, simple toggles, micro-interactions                                      |
| `standard` | 250ms    | spring(0.3, 0.8) | Screen transitions, bottom sheet entry, card expansion                                |
| `slow`     | 400ms    | spring(0.5, 0.6) | Page-level enter/exit, emphasis moments                                               |
| `reduce`   | 0ms      | —                | Applied when `prefers-reduced-motion` is active (all transitions collapse to instant) |

Fixed-duration easing (`quick`) is allowed only for property-only transitions (opacity, color) at or below 200ms.
Anything that changes position or size must use a spring, so interruptions compose smoothly.

### Micro-interaction Catalog

| Interaction            | Trigger         | Animation                                                                   | Haptic          | Color               |
| ---------------------- | --------------- | --------------------------------------------------------------------------- | --------------- | ------------------- |
| **Button press**       | Touch down → up | Scale 1.0 → 0.95 → 1.0, 150ms spring                                        | Impact(light)   | —                   |
| **Toggle on**          | Tap             | Thumb slides 150ms + track tint                                             | Selection       | Primary `#0F766E`   |
| **Toggle off**         | Tap             | Thumb slides 150ms + track clears                                           | Selection       | Neutral             |
| **Payment confirmed**  | Server response | Green checkmark scale 0 → 1.2 → 1.0, 400ms + particle burst (6 dots, 400ms) | Impact(success) | Success `#10B981`   |
| **Order failed**       | Server response | Icon shake 3px x 3 cycles, 300ms                                            | Impact(warning) | Error `#EF4444`     |
| **Item added to cart** | Tap add         | Item row highlight pulse, 200ms                                             | Impact(light)   | Primary `#2DD4BF`   |
| **SLA breach alert**   | Timer expiry    | Pulsing glow on timer, 1s cycle                                             | Impact(warning) | Neon Red `#FF073A`  |
| **New dispatch offer** | Server push     | Card slide-in from top, 250ms spring                                        | Notification    | —                   |
| **Pull to refresh**    | Pull gesture    | Progress line expands to logo glyph as user pulls, spins during refresh     | —               | —                   |

### Reduced Motion Compliance

Every component that uses animation must:

1. Read `prefers-reduced-motion` via platform API (CSS media query on web, `AccessibilityInfo` on RN)
2. Skip all animation frames when active — render the end state immediately
3. Still remain fully interactive (buttons click, toggles switch, dialogs open)
4. Be tested with OS "Reduce Motion" setting enabled

```tsx
// Pattern — all animated components MUST follow this
const WButton = ({ children, variant }) => {
  const { reduceMotion } = useReducedMotion();
  const animation = reduceMotion
    ? { scale: 1, transition: { duration: 0 } }
    : { scale: pressScale, transition: { type: 'spring', stiffness: 300, damping: 20 } };
  // ...
};
```

---

## Component Philosophy

> **Live note (2026-08):** Web UIs consume `@faltu/modules/web-tokens` (`tokens.css` — slate neutrals + teal
> `#0f766e` accent, light `:root` + `html.dark` blocks; `components.css` — shared component classes: `.wrap`, `.card`,
> `.badge`, `.status`, buttons (`.ghost`/`.danger`), forms, tables; light base + `html.dark` ops overrides) compiled into
> each `*-web` app. All 9 apps migrated 2026-08: ops apps set `class="dark"` on `<html>`, buyer-web stays light. The JS
> component library below (`@faltu/ui`) remains the target when componentized interactivity lands.

**Known drift:** live tokens use slate neutrals, this document specifies zinc; the accent (`#0F766E` = primary/700)
already matches. Reconcile = swap the neutral scale in one sweep (visual churn with no user value — deferred).

Shared components are exported from `@faltu/ui` and must follow these rules:

1. **Zero Side Effects**: Components must be presentational only. No Firestore calls, no `fetch`.
2. **Prop-Driven**: All states (loading, error, empty) must be controlled via props.
3. **Accessibility**: All interactive elements must have a minimum touch target of 44x44px, a visible color/focus-ring
   indicator on keyboard focus, and supporting labels.
4. **Reduced Motion**: Every animated component must respect `prefers-reduced-motion` — collapse to end state instantly
   when active.
5. **Proximity Hover**: Interactive elements should preview their effect on proximity (hover on web, near-touch on
   mobile) — show where the action will land before contact.
6. **Spring Physics**: Motion should use spring curves (not fixed durations) to feel continuous under interruption.

### Key Shared Components

- `WButton`: The canonical action trigger. Supports `glow` and `primary` variants.
- `WCard`: Standardized container with elevation `sm` or `md`.
- `WBadge`: Status indicator with palette-aware background/text contrast.
- `WHeader`: Standardized navigation bar with left/right slots for actions.
- `WSkeleton`: Shimmer loading placeholder — variant: `card`, `row`, `circle`, `text`. Shimmer: 800ms linear infinite, direction right-to-left.
- `WErrorState`: Error display with icon, message, and optional retry callback.
- `WEmptyState`: Empty state with illustration, title, subtitle, and optional CTA.
- `WOfflineBanner`: Persistent banner when network connectivity is lost.

---

## Domain Component Patterns

Faltu-specific composites built from the shared primitives. Each is a candidate for `@faltu/ui` once it lands.

| Component             | Apps                       | Spec Highlights                                                                                                             |
| --------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **SLATimerChip**      | buyer, picker, kitchen, admin | Countdown from PAYMENT_CONFIRMED. Tabular numerals. Neutral → `color/status/warning` under 2 min remaining → `color/status/error` on breach (neon `#FF073A` in ops apps only). Reduced motion: static color change, no pulse. |
| **OrderStatusStepper**| buyer, partner, support   | Confirmed → Packed → Picked up → In transit → Delivered. Current step announced via live region. Cancelled/failed renders a terminal error node — never a mid-step state. |
| **DispatchOfferCard** | delivery                  | Accept/decline with 30s countdown ring; earnings + distance are the largest text. Notification haptic on arrival; auto-expire collapses the card with a 250ms spring. |
| **PicklistItemRow**   | picker-packer             | Zone-ordered rows; FEFO badge when batch expiry governs pick order; 48px scan affordance; picked items get a struck-through, 60%-opacity state. |
| **LiveTrackingMap**   | buyer, admin              | Rider dot + route polyline, 500ms position tween. The map is decorative for screen readers — a parallel text status list conveys the same information. |
| **CartQuantityStepper** | buyer                   | −/+ targets 44×44px, `Impact(light)` haptic per step, disables at stock limit with an inline "Only X left" caption.          |

---

## Loading / Error / Empty (LEE) States

Every screen across all 11 app surfaces (10 apps + ad-platform) must handle three non-ideal states. These are enforced
as a PR requirement — any new screen without documented LEE handling is rejected.

### Loading States

| Variant                 | Component                    | Use Case                               | Implementation                                                                                 |
| ----------------------- | ---------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Skeleton card**       | `WSkeleton variant="card"`   | List items, order cards, product cards | 3-5 skeleton cards rendered while data loads. Shimmer animation via `react-native-reanimated`. |
| **Skeleton row**        | `WSkeleton variant="row"`    | Table rows, ticket queue items         | Single row shimmer, repeated via `FlashList` skeleton data.                                    |
| **Skeleton circle**     | `WSkeleton variant="circle"` | Avatar placeholders, rider profile     | Circular shimmer, animating border radius sweep.                                               |
| **Skeleton text**       | `WSkeleton variant="text"`   | Paragraphs, descriptions               | Variable-width shimmer lines (3 lines, last at 60% width).                                     |
| **Full-screen spinner** | `ActivityIndicator`          | Initial app load, auth check           | Centered spinner with optional "Loading..." text. Max display: 10s before timeout to error.    |
| **Pull-to-refresh**     | `RefreshControl`             | All scrollable lists                   | Pull gesture triggers data re-fetch. Shows spinner at list top.                                |
| **Progressive loading** | Skeleton → content           | Orders, catalog, tickets               | Show skeleton immediately, replace with content as chunks arrive. Never show blank screen.     |

### Error States

| Variant              | Component                      | Use Case                                     | Action                                                                                     |
| -------------------- | ------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Full-page error**  | `WErrorState`                  | API failure, server down                     | Icon (network-offline / server-error), message, "Try Again" button. Auto-retry after 30s.  |
| **Inline error**     | `WErrorState variant="inline"` | Section within a page that failed            | Smaller error card with retry, other sections remain visible.                              |
| **Toast error**      | `WToast variant="error"`       | Operation failure (add to cart, place order) | Auto-dismiss after 4s. Shows at top of screen. Haptic warning.                             |
| **Offline banner**   | `WOfflineBanner`               | Network connectivity lost                    | Persistent top banner: "You're offline. Orders may be delayed." Auto-hides on reconnect.   |
| **Error boundary**   | `ErrorBoundary`                | Unhandled component crash                    | Catches render errors. Shows "Something went wrong" with "Go Home" button. Logs to Sentry. |
| **Timeout state**    | `WErrorState`                  | Request exceeds timeout                      | "This is taking longer than expected." Retry button + "Check your connection" hint.        |
| **Rate limit error** | `WErrorState`                  | 429 response                                 | "Too many requests. Please wait a moment." Auto-retry after Retry-After header duration.   |

### Empty States

| Variant                   | Component     | Use Case                          | CTA                                                                             |
| ------------------------- | ------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| **First-use empty**       | `WEmptyState` | No orders yet, no saved addresses | Illustration + "Place your first order" button → catalog                        |
| **No results**            | `WEmptyState` | Search returned nothing           | "No results for '[query]'. Try a different search term." + suggested categories |
| **No data this period**   | `WEmptyState` | Empty analytics period            | "No data for this period." + date range picker                                  |
| **Filtered to zero**      | `WEmptyState` | All orders filtered out           | "No orders match your filters." + "Clear filters" button                        |
| **List exhausted**        | Footer text   | End of paginated list             | "You've seen it all" or "No more items"                                         |
| **Not available in area** | `WEmptyState` | Serviceability check failed       | "We don't deliver here yet. Drop your pin — we'll let you know when we launch." |

---

## LEE Matrix — Per App

| App                        | Loading                                                                                     | Error                                                                                                                                    | Empty                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **buyer-app**              | Skeleton cards for catalog, product grid, order history. Full-screen spinner on auth check. | Inline error for section load failures. Toast for add-to-cart/failed payment. Error boundary. Offline banner.                            | First-use empty for no orders. No-results for search. Not-available for out-of-area. |
| **delivery-app**           | Skeleton row for dispatch offers. Full-screen spinner on app init.                          | Inline error for dispatch offer load failure. Toast for failed dispatch accept. Offline banner critical — rider depends on connectivity. | No-offers empty state with "Go online to receive offers" CTA.                        |
| **picker-packer-app**      | Skeleton card for picklist, packing queue.                                                  | Inline error for picklist load. Toast for barcode scan failure, QR handoff failure.                                                      | No-orders empty: "No orders assigned. Waiting for next batch."                       |
| **kitchen-app**            | Skeleton card for order queue.                                                              | Inline error for station load. Toast for ingredient scan failure.                                                                        | Queue empty: "No incoming orders. Kitchen is clear."                                 |
| **support-agent-app**      | Skeleton row for ticket queue.                                                              | Inline error for ticket load. Toast for refund processing failure.                                                                       | No-tickets empty: "No open tickets. Queue is clear."                                 |
| **manager-app**            | Skeleton cards for multi-store dashboard, financial reports.                                | Inline error for per-section failures. Toast for action failure.                                                                         | No-data for analytics period. No-staff on day off.                                   |
| **admin-app**              | Skeleton cards for live dashboard, fleet map.                                               | Full-page error for critical dashboard failure. Toast for dispatch override failure.                                                     | No-alerts: "No incidents. All stores healthy."                                       |
| **partner-app** | Skeleton cards for sales dashboard, order queue.                                            | Inline error for order acceptance/stock update. Toast for menu update failure.                                                           | No-orders: "No orders today. Share your store link to drive sales."                  |
| **rider-onboarding-app** | Skeleton form sections for document upload, training video.                                 | Inline error for document upload failure. Toast for background check status.                                                             | No-application: "Start your application to become a rider."                          |
| **supplier-app** | Skeleton cards for inventory dashboard, delivery schedule.                                  | Inline error for stock update/report load.                                                                                               | No-supplies: "No active supply orders. Create your first listing."                   |
| **ad-platform** | WSkeleton for campaign lists, charts, billing data. Full-screen spinner on app init. | Inline error for campaign/data load failures. Toast for save failures. WOfflineBanner. | No-campaigns: "Create your first campaign to start advertising." No-data: empty analytics period. |

---

## LEE Implementation Rules

1. **Skeleton first** — Every list/data screen must render skeletons immediately on mount. Never show a blank screen or
   spinner while cached/fresh data loads.
2. **Retry pattern** — Every error state must have a "Try Again" action. Auto-retry on network reconnect.
3. **Offline resilience** — Cached data is shown when offline, with `WOfflineBanner`. Non-critical features show
   "Unavailable offline" badge.
4. **Error boundaries** — Every app root wraps screen trees in `ErrorBoundary`. Crash does not take down the entire app.
5. **Empty ≠ Error** — Empty states are informative, not alarming. Use illustrations, never error icons.
6. **Timeout handling** — Requests exceeding 15s (configurable per endpoint) show timeout state. Never let the user
   stare at a spinner indefinitely.

---

## Forms & Validation

Forms follow a consistent pattern across all apps: label, input, hint (optional), error (as needed).

### Layout

| Pattern | Behavior |
|---------|----------|
| **Vertical stack** | Label above input, 8px gap. Default for all forms. |
| **Inline** | Label and input on same row. Only for checkboxes, toggles, radio groups. |
| **Floating label** | Label moves to placeholder position when empty, top of field when filled or focused. Reserved for checkout forms. |

### Field States

| State | Visual |
|-------|--------|
| Default | Border neutral/300, background surface |
| Hover | Border `color/interactive/hover`, background surface (web pointer only) |
| Focus | 2px `color/focus-ring` outline with 2px offset, border `color/interactive/default`. Never rely on border color alone — a color-only change is not a sufficient focus indicator (WCAG 2.4.7) |
| Filled | Border neutral/400, value in text/primary |
| Error | Border error/500, error text below input in error/500 13px |
| Disabled | Background neutral/100, text neutral/400, no pointer events |
| Success | Brief green border flash (400ms) after async validation passes |

### Validation Timing

| Type | When | Example |
|------|------|---------|
| Inline | On blur, on keystroke after first blur | Email format, required field |
| Async | On blur (debounced 400ms) | Phone OTP send, username availability |
| Submit | On form submit — all fields validated | Missing required, server validation |

### Error Messages

```
Format: What's wrong + how to fix it.
Bad: "Invalid input"
Good: "Enter a valid 10-digit phone number"
```

Show one error per field below the input. Show all field errors in a summary banner at form top on submit.

### OTP Input

6-digit single-use code. Each digit in its own box: 48x48px by default, shrinking to 40x40px with 6px gaps on Mobile S
(320px) so the row never overflows the viewport. Auto-advance on input. Paste support (auto-fills all 6). System
autofill: `textContentType="oneTimeCode"` on iOS, SMS Retriever API on Android. Timer countdown for resend (30s). Error
state: red border on all boxes + shake animation (suppressed under reduced motion — border only).

---

## Notifications

### In-App

| Type | Position | Duration | Dismiss | Icon | Color |
|------|----------|----------|---------|------|-------|
| Success | Top | 4s | Swipe + auto | Checkmark circle | `color/status/success` |
| Error | Top | Persistent | Swipe + tap action | X circle | `color/status/error` |
| Warning | Top | 6s | Swipe + auto | Alert triangle | `color/status/warning` |
| Info | Top | 4s | Swipe + auto | Info circle | `color/status/info` |

Component: `WToast`. Max one visible at a time (new toast queues behind current). Haptic feedback: success = `Impact(light)`, error = `Impact(warning)`, warning = `Notification`.

### Push

| Type | Priority | Sound | Category |
|------|----------|-------|----------|
| Order status | High | Default | `order_update` |
| Rider assigned | High | Default | `dispatch` |
| Payment | High | Default | `payment` |
| Promotion | Low | None | `marketing` |
| System alert | Critical | Alert | `system` |

All pushes open the relevant screen on tap (deep link). Quiet hours (10pm–8am): marketing and promotional pushes are
suppressed; only `order_update`, `dispatch`, and `system` categories may break through.

---

## Search Experience

| Feature | Behavior |
|---------|----------|
| **Trigger** | Tap search bar at top of catalog/home. Keyboard opens immediately. |
| **Debounce** | 300ms after last keystroke before API call |
| **History** | Last 10 searches stored locally. Cleared manually or after 30 days. |
| **Suggestions** | Top 5 results shown as user types — product name + category + price. Powered by Typesense (Stage 2+). |
| **Empty** | "No results for [query]" + suggested categories. Never show an empty white page. |
| **Recent searches** | Shown below search bar before user types. Tappable → re-execute search. |
| **Clear** | X button in search bar when text exists. Clears input and resets to initial state. |

---

## Offline Experience

| Scenario | Behavior |
|----------|----------|
| **No connectivity** | `WOfflineBanner` at top: "You're offline. Some features may be unavailable." |
| **Cached data available** | Show cached content with offline banner. Non-critical controls disabled with "Unavailable offline" badge. |
| **No cached data** | `WErrorState` with offline icon + "Connect to the internet to continue" + "Try Again" button |
| **Reconnection** | Banner auto-hides. Pending operations retry. Stale data refreshes. |
| **Background sync** | Queued writes (status transitions, ratings, address edits) retry on reconnect with idempotency-key dedup. Order placement is online-only — payment cannot complete offline — so checkout fails fast with the offline error state and never queues. |
| **Partial connectivity** | Critical flows (orders, navigation) proceed. Non-critical (analytics, notifications) skip with silent failure. |

---

## Content & Data Formatting

| Data | Format | Example |
|------|--------|---------|
| **Money** | Integer paisa → rupees via `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`. Never floats. Omit trailing zeros (₹249, not ₹249.00); "Free", not "₹0", in promos | ₹1,299 |
| **Large numbers** | Indian digit grouping (lakh/crore) — `en-IN` locale | 1,00,000, not 100,000 |
| **Dates & times** | Relative under 24h; absolute beyond; SLA/ops logs always 24h clock | 2 min ago · 12 Aug, 6:30 pm · 18:30 |
| **Phone** | +91 prefix, 5+5 grouping | +91 98765 43210 |
| **Weights / volumes** | Metric, space before unit | 500 g, 1.2 kg, 750 ml |
| **Order IDs** | `#FLT-` + 6 base36 chars, tabular numerals | #FLT-8K2QX4 |
| **Truncation** | Product names max 2 lines with ellipsis; store names 1 line | — |
| **Chart labels** | Always include the unit; ops dashboards may abbreviate lakhs | ₹1.2L |

---

## Brand Guidelines

### Brand Essence

Faltu is **fast, reliable, and human** — a platform that disappears into the background, enabling life to happen without
thought. We are not flashy; we are competent. Our visual identity reflects this: clean, calm, and purposeful.

| Attribute    | Expression                                                  |
| ------------ | ----------------------------------------------------------- |
| Personality  | Competent, calm, helpful, trustworthy, efficient            |
| Archetype    | The Caregiver — "We've got it handled"                      |
| Promise      | What you need, when you need it, without friction           |
| Voice        | Clear, warm, direct. No jargon, no hype, no false urgency.  |

### Tone of Voice

| Context       | Tone                        | Example                                              |
| ------------- | --------------------------- | ---------------------------------------------------- |
| Order placed  | Warm confirmation           | "Got it! Your order is on its way."                  |
| Delay         | Honest + actionable         | "Your order is running a bit late. We've bumped it." |
| Error         | Apologetic + solution-first | "Something went wrong. Tap to retry."                |
| Empty state   | Encouraging                 | "Nothing here yet. Ready for your first order?"      |
| Push notify   | Urgency (genuine)           | "Your rider is 2 min away."                          |

### Iconography

- **Style:** Line icons, 1.5px stroke, rounded caps. Filled variants only for active tab bars.
- **Size grid:** 20x20 (inline), 24x24 (buttons), 32x32 (empty states), 48x48 (illustrations).
- **Color:** Neutral 600 (`#52525B`) default, Interactive 700 (`#0F766E`) for active.
- **No duotone, no gradient, no multi-color icons** — single accent only.

### Illustration Style

- **Flat vector** — no 3D, no isometric, no perspective. Clean shapes with 2px rounded corners.
- **Color palette:** Neutral 200/300/400 fills with Teal 500 accent spots.
- **Subjects:** Humans are shown as abstract figures (head + torso, no facial detail), always doing an action (ordering,
  delivering, cooking).
- **Locations:** Illustrations imply India — clothing styles (kurta, dupatta), food items (dosa, biryani), storefronts
  (kirana, chai stall). Never generic western storefronts.
- **Use:** Empty states, onboarding, error pages. Never on transactional screens (cart, checkout, order tracking).

---

## Accessibility (WCAG 2.2 AA)

> Canonical standard: [ACCESSIBILITY.md](./ACCESSIBILITY.md) (WCAG 2.2 AA on web, platform a11y APIs on mobile).

### Contrast Ratios

| Combination                    | Minimum Ratio                               | Verification       |
| ------------------------------ | ------------------------------------------- | ------------------ |
| Text on background             | 4.5:1 (normal text), 3:1 (large text 18pt+) | Design token audit |
| UI components (icons, borders) | 3:1                                         | Component audit    |
| Error / warning text           | 4.5:1                                       | Palette review     |
| Placeholder / disabled text    | Exempt (decorative only) — must never carry information | Palette review |

### Touch Targets

- All interactive elements: minimum 44x44px
- Close / dismiss buttons: minimum 48x48px
- Bottom tab bar items: minimum 48x48px
- Adjacent targets separated by ≥8px of non-interactive space (comfortably exceeds WCAG 2.2 SC 2.5.8's 24px minimum)
- Text scaling: layouts must tolerate OS font scaling up to 130% without truncation or overlap (test at the largest iOS
  Dynamic Type size and Android font scale)

### Screen Reader Support

- All images: `accessibilityLabel` prop on `expo-image`
- All interactive elements: `accessibilityRole` + `accessibilityState`
- Dynamic content updates: `accessibilityLiveRegion="polite"` on status cards
- Modal open/close: focus trap + `accessibilityViewIsModal`; focus returns to the trigger element on close
- Loading regions: `accessibilityBusy` (RN) / `aria-busy` (web) on skeleton containers so screen readers skip raw
  placeholder blocks and announce "loading" once
- Web apps: `:focus-visible` styles use the `color/focus-ring` token; all web surfaces are fully keyboard-operable

### Navigation

- Back gesture (iOS) + back button (Android) on all non-root screens
- Tab bar announces active tab on focus
- Pull-to-refresh announces "Refreshing" via accessibility

### Screen Reader Testing

| Requirement | Detail |
|------------|--------|
| **Screen readers** | VoiceOver (iOS), TalkBack (Android), NVDA (Web) |
| **Test frequency** | Per-feature (PR gate) + quarterly full audit |
| **Pass criteria** | All interactive elements have labels, focus order is logical, no dead ends, dynamic content announces changes |
| **Automated checks** | axe-core in CI for web apps |

### Accessibility Audit Process

1. **Manual audit checklist** — Every screen is verified against the WCAG 2.2 AA checklist before release: contrast ratios, touch targets, keyboard navigation, screen reader flows, focus management, and reduced-motion compliance.
2. **axe-core CI step** — Web apps run axe-core in CI on every PR. Violations block merge. Known false positives documented in `.axeignore`.
3. **Screen reader walkthrough** — Before each release, a full screen reader walkthrough (VoiceOver on iOS, TalkBack on Android, NVDA on web) is performed on the three highest-traffic screens.
4. **Quarterly VPAT** — A full Voluntary Product Accessibility Template assessment is conducted every quarter by an external auditor. Findings are tracked in the accessibility backlog and resolved before the next release.

---

## Layout & Safe Areas

| Concern | Rule |
|---------|------|
| **Safe areas** | Use `react-native-safe-area-context` insets — never hardcode status bar / notch heights. Bottom CTAs sit above the home-indicator inset + `space/md` |
| **Page gutters** | `space/md` (16px) on ops/compact apps; `space/lg` (24px) on buyer-facing surfaces |
| **Max content width** | Mobile apps full-bleed; `*-web` desktop apps center content at 1200px max (forms 480px) |
| **Scroll clearance** | Scroll content bottom padding = bottom bar height + `space/lg`, so the last item is never hidden behind the tab bar or a sticky CTA |
| **Sticky elements** | Sticky-bottom primary CTA on checkout forms only; everything else scrolls |
| **Bottom sheets** | Detents at 25% / 50% / 90%; scrim uses `color/overlay/scrim`; swipe-to-dismiss allowed unless an irreversible flow is active; on web, focus is trapped while open and restored to the trigger on close |

---

## Responsive Breakpoints

| Breakpoint | Width      | Target                         |
| ---------- | ---------- | ------------------------------ |
| Mobile S   | 320-374px  | iPhone SE, older Android       |
| Mobile M   | 375-424px  | iPhone 13/14, Pixel            |
| Mobile L   | 425-767px  | iPhone Pro Max, phablets       |
| Tablet     | 768-1023px | iPad Mini, Galaxy Tab (future) |
| Desktop    | 1024px+    | `*-web` ops apps (admin, partner, support) — live today |

Mobile-first for consumer apps; the `*-web` operations apps already ship desktop layouts on the same tokens.
Buyer/delivery tablet layouts are Stage 2.

---

## Dark Mode

Dark mode is **fully defined** (no longer Stage 2). All semantic tokens have dark variants in
`UI_UX_SYSTEM.md#7-semantic-tokens--dark-mode`. The dark palette uses zinc-tinted near-blacks — never `#000000`.

### Implementation

- Detection: `useColorScheme()` from React Native Appearance
- Override: toggle in settings (System / Light / Dark)
- Applies at frame level via Figma Variables mode switching
- Every new component must be tested in both modes before merge

### Theming Rules

1. **Never invert** — dark mode is not a color flip. Each token is independently chosen for perceptual weight, not
   mathematical inversion.
2. **Contrast first** — `color/text/primary` on `color/bg/page` must maintain ≥7:1 in dark mode (target AAA). Current:
   neutral/50 (#FAFAFA) on neutral/950 (#09090B) = 19.1:1. Filled accent buttons invert: `primary/400` background with
   `neutral/950` text (10.7:1) — see §7.
3. **Neon restricted** — `#39FF14` and `#FF073A` remain at full saturation in dark mode for warehouse/operations apps. They are
   never used in buyer-app or delivery-app dark mode.

---

## Multi-Brand Theming

The design system supports multiple brands via a three-layer inheritance model without duplication:

```
Core (shared) → Brand (differentiation) → Product (contextual)
```

| Layer       | What's Defined                                                                                   | Shared?    | Example                                                  |
| ----------- | ------------------------------------------------------------------------------------------------ | ---------- | -------------------------------------------------------- |
| **Core**    | Neutral palette, spacing scale, motion, typography scale, accessibility rules, component anatomy | All brands | Zinc neutrals, 4pt grid, spring physics, 44x44px targets |
| **Brand**   | Accent color, semantic token overrides, border radius preference, brand tone/voice               | Per brand  | Faltu = teal, ACME = blue, Gourmet = violet             |
| **Product** | App-specific component variations, contextual deviations                                         | Per app    | buyer-app card radius, picker-packer-app compact density  |

### Theme Switching Strategy

The project uses a `data-theme` + `data-brand` attribute approach — no runtime theme rebuild required.

```css
/* Core — shared by all brands */
:root {
  --color-neutral-50: #fafafa;
  --space-sm: 8px;
  --radius-sm: 6px;
}

/* Light / Dark modes */
[data-theme='light'] {
  color-scheme: light;
}
[data-theme='dark'] {
  color-scheme: dark;
}

/* Brand overrides — only what differs */
[data-brand='acme'] {
  --color-interactive: oklch(55% 0.23 265);
}
[data-brand='gourmet'] {
  --color-interactive: oklch(52% 0.2 295);
}
```

**Where theme is resolved** — in the BFF or API gateway, never in the client:

```
Client request → BFF → Resolver → data-theme + data-brand injected into HTML shell
```

**Pluggable resolver strategies** (swappable per deployment):

| Strategy     | Trigger            | Client Impact                                            |
| ------------ | ------------------ | -------------------------------------------------------- |
| URL slug     | `/{brand}/app/`    | No auth needed                                           |
| Subdomain    | `{brand}.app.com`  | No auth needed                                           |
| User role    | `req.user.tenant`  | Requires auth                                            |
| Hostname     | `req.headers.host` | No auth needed                                           |
| localStorage | Saved preference   | Client-side override after initial server-rendered theme |

### Intent-Based Token Naming

Name tokens for what they **do**, not what they **look like**:

| ✅ Correct                  | ❌ Incorrect         |
| --------------------------- | -------------------- |
| `color/surface/interactive` | `color/blue/500`     |
| `color/text/primary`        | `color/charcoal/800` |
| `color/border/input/focus`  | `color/blue/300`     |
| `space/inset/md`            | `spacing/16`         |
| `radius/control/md`         | `radius/8`           |

**State suffix pattern** — predictable, learnable once, consistent across all components:

```
{role}-{state}
color/surface/interactive          (default)
color/surface/interactive-hover
color/surface/interactive-pressed
color/surface/interactive-disabled
```

### Theme Addition Checklist

Adding a new brand/theme requires touching only:

1. Brand accent token values in `color/interactive/*` (Figma mode + CSS variables)
2. Brand-level overrides (border radius preference, if divergent from Core)
3. Plugin a new resolver strategy or add a resolver mapping entry
4. Validate contrast: ≥4.5:1 for text, ≥3:1 for UI components (same targets, new colors)
5. Figma: duplicate brand mode in semantic collection, recolor per accent
6. Test in both light and dark modes before merge (no additional QA cycles — same checklist)

---

## Internationalization (i18n)

**Stage 2 feature.** Stage 1 MVP is English-only (ADR-043) — see [LOCALIZATION.md](./LOCALIZATION.md) for the rollout
plan. All UI strings pass through a translation layer:

- Translation files: `src/i18n/{locale}.json`
- Supported: English (en), Hindi (hi), Bengali (bn), Gujarati (gu), Kannada (kn), Malayalam (ml), Marathi (mr), Tamil
  (ta), Telugu (te), Punjabi (pa), Urdu (ur), Arabic (ar), Nepali (ne)
- ICU MessageFormat for plural rules and gender
- RTL layout enabled automatically for Urdu, Arabic — layout and directional icons mirror (chevrons, back arrows); media
  controls and clock-wise icons never mirror
- Numbers, dates, and currency go through Intl locale formatters — never string concatenation (see Content & Data
  Formatting)
- Indic scripts use the +15% line-height rule from Typography
