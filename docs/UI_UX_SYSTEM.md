# Design System & UI/UX

**Last Updated:** 2026-07-25 (added typography, spacing, elevation, radius, forms, notifications, search, offline)
**Status: Design Reference — Stage 2+**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


WerOne uses a unified design system across all eleven apps (buyer, delivery, partner, admin, picker-packer, kitchen,
support-agent, manager, rider-onboarding, supplier) to ensure visual consistency and development speed.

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
| **50**  | `#FAFAFA`      | `#ECFDF5`      | `#ECFDF5`         | `#FFFBEB`       | `#FEF2F2`   |
| **100** | `#F4F4F5`      | `#D1FAE5`      | `#D1FAE5`         | `#FEF3C7`       | `#FEE2E2`   |
| **200** | `#E4E4E7`      | `#A7F3D0`      | `#A7F3D0`         | `#FDE68A`       | `#FECACA`   |
| **300** | `#D4D4D8`      | `#6EE7B7`      | `#6EE7B7`         | `#FCD34D`       | `#FCA5A5`   |
| **400** | `#A1A1AA`      | `#34D399`      | `#34D399`         | `#FBBF24`       | `#F87171`   |
| **500** | `#71717A`      | `#10B981`      | `#10B981`         | `#F59E0B`       | `#EF4444`   |
| **600** | `#52525B`      | `#059669`      | `#059669`         | `#D97706`       | `#DC2626`   |
| **700** | `#3F3F46`      | `#047857`      | `#047857`         | `#B45309`       | `#B91C1C`   |
| **800** | `#27272A`      | `#065F46`      | `#065F46`         | `#92400E`       | `#991B1B`   |
| **900** | `#18181B`      | `#064E3B`      | `#064E3B`         | `#78350F`       | `#7F1D1D`   |
| **950** | `#09090B`      | `#022C22`      | `#022C22`         | `#451A03`       | `#450A0A`   |

**Key choices:**

- Neutral 950 (`#09090B`) replaces pure black — deep enough for OLED but avoids the "void" feel of `#000000`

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
| `text/price` | SemiBold (600) | 20 | 26 | Price display (always paisa → rupees) |
| `text/price/lg` | Bold (700) | 28 | 36 | Large price (cart total, checkout) |

Text hierarchy uses weight and size, not color. See Accessibility section for minimum contrast ratios.

### 4. Elevation & Shadows

| Token | Y offset | Blur | Spread | Opacity | Usage |
|-------|---------|------|--------|---------|-------|
| `shadow/xs` | 0 | 1 | 0 | 0.05 | Hairline divider, subtle separation |
| `shadow/sm` | 1 | 2 | 0 | 0.1 | Card default, sheet header |
| `shadow/md` | 2 | 6 | -1 | 0.15 | Elevated card, dropdown, bottom sheet |
| `shadow/lg` | 4 | 12 | -2 | 0.2 | Modal, drawer, FAB |
| `shadow/xl` | 8 | 24 | -4 | 0.25 | Full-screen overlay, alert dialog |

Shadow color: neutral/900 (`#18181B`). Dark mode reduces opacity by 50% (shadows on dark backgrounds are less visible).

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
- Neutral 50 (`#FAFAFA`) replaces pure white — reduces eye strain vs `#FFFFFF`
- Zinc undertone (cool) chosen over stone (warm) per SaaS/dashboard industry standard
- All reference values use Tailwind Zinc/Teal/Emerald/Amber/Red scales for code parity

### 2. Semantic Tokens — Light Mode

Semantic tokens are purpose-aliases. Components reference these, never primitives directly.

| Token                        | Primitive Alias | Use Case                           |
| ---------------------------- | --------------- | ---------------------------------- |
| `color/bg/page`              | `neutral/50`    | App background, screen canvas      |
| `color/bg/surface`           | `neutral/100`   | Card backgrounds, elevated panels  |
| `color/bg/surface-raised`    | `white`         | Modals, sheets, overlays           |
| `color/bg/input`             | `white`         | Text inputs, search fields         |
| `color/text/primary`         | `neutral/900`   | Headlines, body text               |
| `color/text/secondary`       | `neutral/500`   | Labels, timestamps, metadata       |
| `color/text/tertiary`        | `neutral/400`   | Placeholder, disabled text         |
| `color/text/on-accent`       | `white`         | Text on primary/success buttons    |
| `color/border/default`       | `neutral/200`   | Cards, dividers, input outlines    |
| `color/border/strong`        | `neutral/300`   | Active borders, focus rings        |
| `color/interactive/default`  | `primary/600`   | Primary buttons, active nav, links |
| `color/interactive/hover`    | `primary/700`   | Button hover state                 |
| `color/interactive/disabled` | `neutral/200`   | Disabled controls                  |
| `color/status/success`       | `success/600`   | Delivered, payment confirmed       |
| `color/status/warning`       | `warning/500`   | Delay alerts, near-SLA             |
| `color/status/error`         | `error/600`     | Failures, validation errors        |
| `color/status/info`          | `primary/600`   | Informational banners              |
| `color/skeleton/base`        | `neutral/200`   | Shimmer fill                       |
| `color/skeleton/glow`        | `neutral/300`   | Shimmer sweep                      |

### 3. Semantic Tokens — Dark Mode

Dark mode is not an inversion — each token is manually adjusted to maintain contrast and perceptual weight.

| Token                        | Primitive Alias | Light Equivalent  |
| ---------------------------- | --------------- | ----------------- |
| `color/bg/page`              | `neutral/950`   | Was `neutral/50`  |
| `color/bg/surface`           | `neutral/900`   | Was `neutral/100` |
| `color/bg/surface-raised`    | `neutral/800`   | Was `white`       |
| `color/bg/input`             | `neutral/800`   | Was `white`       |
| `color/text/primary`         | `neutral/50`    | Was `neutral/900` |
| `color/text/secondary`       | `neutral/400`   | Was `neutral/500` |
| `color/text/tertiary`        | `neutral/500`   | Was `neutral/400` |
| `color/text/on-accent`       | `white`         | Same              |
| `color/border/default`       | `neutral/700`   | Was `neutral/200` |
| `color/border/strong`        | `neutral/600`   | Was `neutral/300` |
| `color/interactive/default`  | `primary/500`   | Was `primary/600` |
| `color/interactive/hover`    | `primary/400`   | Was `primary/700` |
| `color/interactive/disabled` | `neutral/700`   | Was `neutral/200` |
| `color/status/success`       | `success/500`   | Was `success/600` |
| `color/status/warning`       | `warning/400`   | Was `warning/500` |
| `color/status/error`         | `error/500`     | Was `error/600`   |
| `color/status/info`          | `primary/500`   | Was `primary/600` |
| `color/skeleton/base`        | `neutral/800`   | Was `neutral/200` |
| `color/skeleton/glow`        | `neutral/700`   | Was `neutral/300` |

### 4. Single-Accent Rule

WerOne follows a **single-accent color strategy** — `color/interactive/*` (teal) is the only chromatic accent for
actionable UI. All other chromatic tokens (`success`/`warning`/`error`/`info`) are reserved for semantic feedback and
operational context.

**Enforcement:**

- `color/interactive/*` must only appear on actionable or active elements — never decorative backgrounds, borders, or
  body text
- If every pixel of teal were removed from a screen, the remaining achromatic layout must still communicate the full
  information architecture
- Semantic feedback colors (`success`/`warning`/`error`) may appear as indicator badges, alert banners, and status text
  — never as button fills unless the action is destructive (delete, cancel)
- Neon operational colors (`#39FF14`, `#FF073A`) are restricted to dark-store-only apps and must never appear in
  buyer/delivery surfaces

### 5. Brand Accent Variants (Multi-Brand)

When a partner brand requires a different accent color, the change is isolated to the semantic token layer only —
primitives, neutral palette, motion, and spacing remain shared.

| Token                        | WerOne (Teal)               | Example: ACME (Blue) | Example: Gourmet (Violet) |
| ---------------------------- | --------------------------- | -------------------- | ------------------------- |
| `color/interactive/default`  | `primary/600`               | `blue/600`           | `violet/600`              |
| `color/interactive/hover`    | `primary/700`               | `blue/700`           | `violet/700`              |
| `color/interactive/disabled` | `neutral/200` _(unchanged)_ | `neutral/200`        | `neutral/200`             |

**Rules:**

- Only `color/interactive/*` tokens change — never neutrals, feedback colors, or spacing
- The substitute accent must be at equal OKLCH lightness to the original (L=50-55% for default, L=40-45% for hover)
- Accent substitution is a Figma Variables mode on the semantic collection — not a separate file or token set
- Brand accent modes are validated against the same contrast targets: ≥4.5:1 for text, ≥3:1 for UI components

### 2. Typography

All apps use the following standardized text styles:

- **H1**: 32pt, Black (900) — Main screen headers
- **H2**: 24pt, ExtraBold (800) — Section headers
- **H3**: 20pt, Bold (700) — Card titles
- **Body**: 16pt, Regular (400) — General content
- **Caption**: 12pt, SemiBold (600), Uppercase — Metadata tags
- **Empty State**: 18pt, Medium (500) — Empty state messages
- **Error State**: 14pt, Regular (400) — Error descriptions

### 3. Spacing & Layout

A 4pt-grid system is used for all spacing and dimensions.

- **xs**: 4px
- **sm**: 8px (Inner component padding)
- **md**: 12px
- **lg**: 16px (Outer screen padding)
- **xl**: 24px
- **xxl**: 32px

### 4. Density Axis

Density is a separate mode from light/dark — it lives in its own Figma Variables collection and CSS layer. Never coupled
to theme.

| Token                 | Mode        | Spacing Scale | Padding (sm) | Border Radius | Best For                                  |
| --------------------- | ----------- | ------------- | ------------ | ------------- | ----------------------------------------- |
| `density/comfortable` | Comfortable | 4px × 1.5     | 12px         | 12px          | Content-heavy screens, readability-first  |
| `density/default`     | Default     | 4px × 1       | 8px          | 8px           | Balanced, general UI                      |
| `density/compact`     | Compact     | 4px × 0.75    | 6px          | 4px           | Data dashboards, tables, power-user tools |

**Rules:**

- Density affects spacing and radius tokens only — never typography, color, or motion
- Density defaults to `default` on all apps
- `picker-packer-app` may ship `compact` as its default density mode. `dark-store-app` (archived) previously used compact density.
- `buyer-app` and `delivery-app` must never go below `default` density
- Density preference is user-overridable in settings (System / Comfortable / Default / Compact)

**Implementation:** Density is managed via a React `DensityContext` provided at the app root. Components consume the active density value through a `useDensity()` custom hook, which returns the current density token (`comfortable` | `default` | `compact`). Each component selects the appropriate spacing/sizing variant based on the token, ensuring consistent density application across the screen.

### 5. Shadows & Elevation

| Token         | Elevation | Light Mode                          | Dark Mode                           | Use Case              |
| ------------- | --------- | ----------------------------------- | ----------------------------------- | --------------------- |
| `shadow/none` | —         | —                                   | —                                   | Flat surfaces         |
| `shadow/sm`   | 1dp       | `0 1px 2px rgba(0,0,0,0.06)`       | `0 1px 2px rgba(0,0,0,0.24)`       | Cards, buttons        |
| `shadow/md`   | 2dp       | `0 4px 6px rgba(0,0,0,0.08)`       | `0 4px 6px rgba(0,0,0,0.32)`       | Modals, bottom sheets |
| `shadow/lg`   | 4dp       | `0 10px 15px rgba(0,0,0,0.10)`     | `0 10px 15px rgba(0,0,0,0.40)`     | Dialogs, overlays     |
| `shadow/xl`   | 8dp       | `0 20px 25px rgba(0,0,0,0.12)`     | `0 20px 25px rgba(0,0,0,0.48)`     | FABs, floating menus  |

Dark mode shadows use higher opacity because dark-mode surfaces are darker, requiring more shadow definition.

---

## Motion & Feedback

### Principles

1. **Purpose-gated** — every animation must serve a functional purpose (state change, attention direction, spatial
   continuity). Decorative-only motion is rejected.
2. **Spring physics** — springs replace fixed durations. Motion adapts naturally to interruption (a second tap while the
   first animation is running should feel continuous).
3. **Proximity hover** — interactive elements show a highlight when the pointer/thumb is near, before contact. This
   previews where the action will land.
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

### Micro-interaction Catalog

| Interaction            | Trigger         | Animation                                                                   | Haptic          | Color               |
| ---------------------- | --------------- | --------------------------------------------------------------------------- | --------------- | ------------------- |
| **Button press**       | Touch down → up | Scale 1.0 → 0.95 → 1.0, 150ms spring                                        | Impact(light)   | —                   |
| **Toggle on**          | Tap             | Thumb slides 150ms + track tint                                             | Selection       | Primary `#00B386`   |
| **Toggle off**         | Tap             | Thumb slides 150ms + track clears                                           | Selection       | Neutral             |
| **Payment confirmed**  | Server response | Green checkmark scale 0 → 1.2 → 1.0, 400ms + particle burst (6 dots, 400ms) | Impact(success) | Success `#10B981`   |
| **Order failed**       | Server response | Icon shake 3px x 3 cycles, 300ms                                            | Impact(warning) | Error `#EF4444`     |
| **Item added to cart** | Tap add         | Item row highlight pulse, 200ms                                             | Impact(light)   | Secondary `#34D399` |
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

Shared components are exported from `@faltu/ui` and must follow these rules:

1. **Zero Side Effects**: Components must be presentational only. No Firestore calls, no `fetch`.
2. **Prop-Driven**: All states (loading, error, empty) must be controlled via props.
3. **Accessibility**: All interactive elements must have a minimum touch target of 44x44px and supporting labels.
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

## Loading / Error / Empty (LEE) States

Every screen across all 11 apps must handle three non-ideal states. These are enforced as a PR requirement — any new
screen without documented LEE handling is rejected.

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
| Hover/focus | Border interactive/500, background surface. No outline — use border color change only. |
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

6-digit single-use code. Each digit in its own box (48x48px). Auto-advance on input. Paste support (auto-fills all 6). Timer countdown for resend (30s). Error state (shake animation + red border on all boxes).

---

## Notifications

### In-App

| Type | Position | Duration | Dismiss | Icon | Color |
|------|----------|----------|---------|------|-------|
| Success | Top | 4s | Swipe + auto | Checkmark circle | emerald/500 |
| Error | Top | Persistent | Swipe + tap action | X circle | red/500 |
| Warning | Top | 6s | Swipe + auto | Alert triangle | amber/500 |
| Info | Top | 4s | Swipe + auto | Info circle | interactive/500 |

Component: `WToast`. Max one visible at a time (new toast queues behind current). Haptic feedback: success = `Impact(light)`, error = `Impact(warning)`, warning = `Notification`.

### Push

| Type | Priority | Sound | Category |
|------|----------|-------|----------|
| Order status | High | Default | `order_update` |
| Rider assigned | High | Default | `dispatch` |
| Payment | High | Default | `payment` |
| Promotion | Low | None | `marketing` |
| System alert | Critical | Alert | `system` |

All pushes open the relevant screen on tap (deep link). Marketing pushes excluded from quiet hours (10pm–8am).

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
| **Background sync** | Queued writes (order placement, status transition) retry on reconnect with idempotency key dedup. |
| **Partial connectivity** | Critical flows (orders, navigation) proceed. Non-critical (analytics, notifications) skip with silent failure. |

---

## Brand Guidelines

### Brand Essence

WerOne is **fast, reliable, and human** — a platform that disappears into the background, enabling life to happen without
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
- **Color:** Neutral 600 (`#52525B`) default, Interactive 600 (`#059669`) for active.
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

## Accessibility (WCAG 2.1 AA)

### Contrast Ratios

| Combination                    | Minimum Ratio                               | Verification       |
| ------------------------------ | ------------------------------------------- | ------------------ |
| Text on background             | 4.5:1 (normal text), 3:1 (large text 18pt+) | Design token audit |
| UI components (icons, borders) | 3:1                                         | Component audit    |
| Error / warning text           | 4.5:1                                       | Palette review     |

### Touch Targets

- All interactive elements: minimum 44x44px
- Close / dismiss buttons: minimum 48x48px
- Bottom tab bar items: minimum 48x48px

### Screen Reader Support

- All images: `accessibilityLabel` prop on `expo-image`
- All interactive elements: `accessibilityRole` + `accessibilityState`
- Dynamic content updates: `accessibilityLiveRegion="polite"` on status cards
- Modal open/close: focus trap + `accessibilityViewIsModal`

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

1. **Manual audit checklist** — Every screen is verified against the WCAG 2.1 AA checklist before release: contrast ratios, touch targets, keyboard navigation, screen reader flows, focus management, and reduced-motion compliance.
2. **axe-core CI step** — Web apps run axe-core in CI on every PR. Violations block merge. Known false positives documented in `.axeignore`.
3. **Screen reader walkthrough** — Before each release, a full screen reader walkthrough (VoiceOver on iOS, TalkBack on Android, NVDA on web) is performed on the three highest-traffic screens.
4. **Quarterly VPAT** — A full Voluntary Product Accessibility Template assessment is conducted every quarter by an external auditor. Findings are tracked in the accessibility backlog and resolved before the next release.

---

## Responsive Breakpoints

| Breakpoint | Width      | Target                         |
| ---------- | ---------- | ------------------------------ |
| Mobile S   | 320-374px  | iPhone SE, older Android       |
| Mobile M   | 375-424px  | iPhone 13/14, Pixel            |
| Mobile L   | 425-767px  | iPhone Pro Max, phablets       |
| Tablet     | 768-1023px | iPad Mini, Galaxy Tab (future) |
| Desktop    | 1024px+    | Web admin (future)             |

Currently mobile-only. Tablet+ layouts are Stage 2.

---

## Dark Mode

Dark mode is **fully defined** (no longer Stage 2). All semantic tokens have dark variants in
`UI_UX_SYSTEM.md#3-semantic-tokens--dark-mode`. The dark palette uses zinc-tinted near-blacks — never `#000000`.

### Implementation

- Detection: `useColorScheme()` from React Native Appearance
- Override: toggle in settings (System / Light / Dark)
- Applies at frame level via Figma Variables mode switching
- Every new component must be tested in both modes before merge

### Theming Rules

1. **Never invert** — dark mode is not a color flip. Each token is independently chosen for perceptual weight, not
   mathematical inversion.
2. **Contrast first** — `color/text/primary` on `color/bg/page` must maintain ≥7:1 in dark mode (target AAA). Current:
   neutral/50 (#FAFAFA) on neutral/950 (#09090B) = 16.4:1.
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
| **Brand**   | Accent color, semantic token overrides, border radius preference, brand tone/voice               | Per brand  | WerOne = teal, ACME = blue, Gourmet = violet             |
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

**Stage 2 feature.** All UI strings pass through a translation layer:

- Translation files: `src/i18n/{locale}.json`
- Supported: English (en), Hindi (hi), Bengali (bn), Gujarati (gu), Kannada (kn), Malayalam (ml), Marathi (mr), Tamil
  (ta), Telugu (te), Punjabi (pa), Urdu (ur), Arabic (ar), Nepali (ne)
- ICU MessageFormat for plural rules and gender
- RTL layout enabled automatically for Urdu, Arabic
