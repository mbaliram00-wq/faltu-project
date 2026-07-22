# UI/UX Design Research — 2026 Landscape Scan

**Last Updated:** 2026-07-18 **Sources:** Figma, X/Twitter, GitHub, Reddit, Hacker News, Pinterest, web design
publications

---

## Top 10 Trends

### 1. Calm Interfaces

Users are overwhelmed. The loudest trend is quiet — fewer choices, gentle transitions, progressive disclosure, subdued
palettes, predictable behavior.

_Source:_ Nielsen Norman Group, Lyssna 2026 survey, r/webdesign

### 2. Functional Micro-interactions Over Decorative Motion

Motion must earn its place — it should explain state, not perform. Spring physics replacing fixed durations. Proximity
hover as preview.

_Libraries:_ `fluid-functionalism` (GitHub), `gratify` (GitHub), `lite-ui-fx` (GitHub)

### 3. Liquid Glass / True Refraction

Real SVG `feDisplacementMap` bending live backdrop — not just `backdrop-filter: blur`. Chromatic dispersion, specular
bevels, light/dark token themes.

_Libraries:_ `liquidkit` (GitHub), `fluidkit` (GitHub) _Design:_ Apple Vision Pro aesthetic, Instagram 2026 redesign
(Figma)

### 4. Generative UI (AI Constrained to Your Component Catalog)

AI generates interfaces from natural language prompts, constrained to components you define. JSON output → rendered UI.

_Libraries:_ `json-render` (Vercel / GitHub) — supports React, Vue, Svelte, RN, React Three Fiber, React PDF, Ink
terminal, React Email

### 5. Zero-UI / Invisible Interfaces

Voice-native, haptic, ambient. The best interface has no visual screen. Wearables, IoT, smart home.

### 6. Adaptive Personalization at Scale

Layouts restructure by user behavior, role, time of day, device context — not just "recommended for you." Generative UI
composes at runtime from tokens + user signals.

### 7. Single-Accent Color System (X/Twitter Pattern)

Monochrome + exactly one chromatic accent. 90% neutral, 9% text hierarchy, 1% action color. Every interactive element
uses the accent — nothing else does.

_Reference:_ Refero Styles — X Design System, Coloracci analysis

### 8. Canvas-Rendered Controls Over Native HTML

Canvas-hijacked HTML elements with physics-driven particle effects. Native a11y underneath. Swarm toggles, magnetic
buttons, spark sliders.

_Library:_ `lite-ui-fx` (GitHub) — 50 recipes, <5KB, zero-GC

### 9. Signal-Based Reactivity (No VDOM)

Fine-grained signals update exactly one DOM node per change. No component re-renders, no virtual DOM diffing. ~6KB gzip.

_Library:_ `pyreon` (GitHub) — 65 packages, React/Vue/Solid/Preact compat layers

### 10. Bento Grids

Modular tile-based layouts showing density without clutter. SaaS landing pages, dashboards, feature pages.

---

## Platform-Specific Ideas

### X/Twitter Patterns to Borrow

- Per-action color micro-animations (reply=blue, repost=green, like=pink) with spring scale + haptic + particle burst
- Collapsed tweet-on-link — post collapses to bottom of screen while browsing linked content
- Hairline separators over shadows — 1px borders define structure
- Weight & size hierarchy over color for information architecture
- FAB inverted from canvas — the deliberate contrast is the brand

### GitHub Libraries Worth Stealing

| Project       | Stars  | Key Idea                                                               |
| ------------- | ------ | ---------------------------------------------------------------------- |
| `gratify`     | new    | MVU + retained canvas + springs-by-default. No animation API           |
| `fluidkit`    | new    | Real metaball geometry. Drops connect/stretch/snap via surface tension |
| `lite-ui-fx`  | new    | 50+ canvas recipes over accessible native controls                     |
| `json-render` | Vercel | AI generates UI from your component catalog                            |
| `pyreon`      | new    | Signals framework. Components run once, individual DOM nodes update    |

### Reddit Favorites

- Weighted slider onboarding (increasing haptic feedback as slider progresses)
- Split-screen directional reveals (clean, non-bouncy)
- Real shipped apps over Dribbble (Refero, UXArchive, Mobbin)
- Gamified scroll (scrolling speed challenges in-feed)

### Figma Community Picks

- shadcn/ui components with Tailwind variables (Jan 2026 update)
- Plus UI v2.0 — 2000+ variants, 200+ blocks, AI-powered design system bridge
- Instagram 2026 concept — liquid glass visual style
- 2026 Typography Trends Playbook — production-ready font pairings

---

## Quick Wins for WerOne

| Priority | Idea                                                                                          | Effort | Impact     |
| -------- | --------------------------------------------------------------------------------------------- | ------ | ---------- |
| 1        | Add spring-physics hover that previews where a click lands (fluid-functionalism approach)     | Low    | Medium     |
| 2        | Audit palette — can we cut to monochrome + one accent for action elements?                    | Low    | High       |
| 3        | Replace skeleton shimmer with bento-grid-style progressive loading                            | Medium | Medium     |
| 4        | Add per-action color micro-animations to key flows (payment confirmed → green burst + haptic) | Low    | High       |
| 5        | Respect `prefers-reduced-motion` as first-class (currently not enforced in `UI_UX_SYSTEM.md`) | Low    | Compliance |
| 6        | Prototype one canvas-hijacked toggle (lite-ui-fx SwarmToggle) in picker-packer-app            | Medium | Low        |
| 7        | Add proximity hover preview to WButton (show action effect before click)                      | Low    | Medium     |

---

## References

- [UXPin — 12 UX/UI Design Trends 2026](https://www.uxpin.com/studio/blog/ui-ux-design-trends/)
- [Tubik Studio — 7 UI Design Trends 2026](https://tubikstudio.com/blog/ui-design-trends-2026/)
- [Figma — Web Design Trends 2026](https://www.figma.com/resource-library/web-design-trends/)
- [X Design System — Refero Styles](https://styles.refero.design/style/655340ae-abff-4a90-8545-8feb62411f68)
- [X iOS Design Spec — awesome-ios-design-md](https://github.com/Meliwat/awesome-ios-design-md/tree/main/design-md/social/x-twitter)
- [luke/fluid-functionalism](https://github.com/mickadesign/fluid-functionalism)
- [ara3d/gratify](https://github.com/ara3d/gratify)
- [runvendo/fluidkit](https://github.com/runvendo/fluidkit)
- [vercel/json-render](https://github.com/vercel-labs/json-render)
- [pyreon/pyreon](https://github.com/pyreon/pyreon)
- [lite-ui-fx](https://github.com/PeshoVurtoleta/lite-ui-fx)
- [liquidkit](https://github.com/hamidrezazargham/liquidkit)

---

## Palette Research — Adjacent Systems

### How Major Platforms Structure Color

| Platform      | Neutral Base                         | Accent                          | Strategy                                                                                          |
| ------------- | ------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| **GitHub**    | `#0d1117` (dark) / `#ffffff` (light) | `#0969da` blue, `#1a7f37` green | Single-accent + semantic feedback. Dark-first. Zinc-tinted neutrals. 568 CSS vars                 |
| **X/Twitter** | `#000000` (dark) / `#ffffff` (light) | `#1D9BF0` blue                  | Ultra-restrictive single accent — blue appears only on actionable elements. Hairlines, no shadows |
| **Pinterest** | `#fbfbf9` (warm cream) / `#ffffff`   | `#e60023` red                   | Warm-cream chrome. Single red CTA. Everything else monochrome                                     |
| **Vercel**    | `#000000` / `#ffffff`                | Black-only                      | True monochrome. Zero chromatic accent                                                            |
| **Linear**    | `#0a0a0a` (dark)                     | Violet→Cyan gradient            | Gradient system as identity. No flat accent color                                                 |
| **shadcn/ui** | Tailwind Zinc scale                  | User-defined                    | Token-based theming via CSS vars. OKLCH support in v4                                             |

### 2026 Color Space Standard: OKLCH

OKLCH has replaced HSL/sRGB as the default color space for design systems in 2026 because it is **perceptually uniform**
— a lightness step of 10 looks equally bright across all hues.

- **Tools:** Huetone (palette creation), OKColor (Figma plugin), Color Calculator, Leap (OKLCH for Tailwind)
- **CSS:** `oklch(70% 0.14 180)` — native in all modern browsers
- **Why it matters:** A teal at L=70 and a red at L=70 appear equally bright. In HSL, the same saturation value looks
  radically different across hues — reds "pop" while blues recede. OKLCH fixes this.

### Dark Mode 2.0 Rules (from Recursion Agency / Lounge Lizard)

1. **Never `#000000`** — use zinc-tinted near-black (`#09090B` recommended)
2. **Surface ladder** — page → card → elevated → border should step up in luminance: `#09090B` → `#18181B` → `#27272A` →
   `#3F3F46`
3. **Never `#FFFFFF` text** — use `#FAFAFA` for primary text (visually indistinguishable but 40% less eye strain)
4. **Don't invert** — manually adjust saturation per token. A violet that looks vibrant at `#8B5CF6` on dark looks
   washed out at the same hex on light
5. **Test every pair** — contrast ratios behave differently in dark mode

### Pinterest 2026 Trend Palette

| Color     | Hex       | Mood                     | Risk                           |
| --------- | --------- | ------------------------ | ------------------------------ |
| Cool Blue | `#D7EFFF` | Clarity, trust           | Too pale for text              |
| Jade      | `#AEB8A0` | Wellness, organic calm   | Broad spectrum — needs pinning |
| Plum Noir | `#351E28` | Depth, luxury, grounding | Heavy if unsupported           |
| Wasabi    | `#E9F056` | Energy, sharp freshness  | Aggressive as background       |
| Persimmon | `#FF5C34` | Heat, appetite, movement | Fatigue if overused            |

These are **trend signals**, not brand standards. Per Mariya.design's Four Roles Protocol: assign each color a job
(Anchor / Partner / Weapon) before using.

### Neutrals Tasting Table

| Family      | 50        | 200       | 500       | 800       | 950       | Best For                     |
| ----------- | --------- | --------- | --------- | --------- | --------- | ---------------------------- |
| **Zinc**    | `#FAFAFA` | `#E4E4E7` | `#71717A` | `#27272A` | `#09090B` | Tech, SaaS, dashboards       |
| **Slate**   | `#F8FAFC` | `#E2E8F0` | `#64748B` | `#1E293B` | `#020617` | Data-heavy, enterprise       |
| **Stone**   | `#FAFAF9` | `#E7E5E4` | `#78716C` | `#292524` | `#0C0A09` | Editorial, wellness, content |
| **Neutral** | `#FAFAFA` | `#E5E5E5` | `#737373` | `#262626` | `#0A0A0A` | Generic, no undertone        |

### Key Palette Tools (2026)

| Tool               | URL                   | Best For                         |
| ------------------ | --------------------- | -------------------------------- |
| Huetone            | huetone.ardov.me      | Building OKLCH palette scales    |
| OKColor (Figma)    | figma.com             | Fine-tuning colors in context    |
| Atmos              | atmos.style           | Complete color system generation |
| Accessible Palette | accessiblepalette.com | WCAG-compliant palette creation  |
| Color Calculator   | colorcalculator.dev   | OKLCH color space conversions    |
| Coolors            | coolors.co            | Quick palette exploration        |
| ShadcnThemer       | shadcnthemer.com      | shadcn/ui theme design & export  |

### Token Naming Convention

Pattern: `category/role/variant` (DTCG spec, used by Figma Variables, CSS, Tailwind)

```
color/bg/page
color/text/primary
color/interactive/default
color/status/success
color/border/default
space/gap/md
radius/md
```

**Rules:**

- Never encode hue in names (`text/blue` breaks in dark mode — use `text/primary`)
- Never encode hex in names
- Use purpose-based naming that survives theme changes
- Primitives: `category/hue/step` — `color/teal/500`

---

## Theming Research — Multi-Brand & Design Token Architecture

### The Industry Standard: Three-Layer Token Architecture

Every major design system in 2026 (Primer, Material 3, Dialtone, PRISM, Kanso, Pinterest) uses a three-layer model:

```
Primitives (raw values) → Semantic (purpose aliases) → Component (scoped overrides)
```

| Layer          | Example                                    | Modes?                  | Who Owns          |
| -------------- | ------------------------------------------ | ----------------------- | ----------------- |
| **Primitives** | `color/blue/500: #3B82F6`                  | No modes                | Core DS team      |
| **Semantic**   | `color/interactive/default: {blue/500}`    | Light/Dark/Brand        | Brand teams       |
| **Component**  | `button/bg/primary: {interactive/default}` | Per component if needed | Component authors |

**Rules:**

- Semantic tokens alias only primitives — never other semantic tokens (mode resolution becomes ambiguous)
- Components reference only semantic tokens — never primitives
- Chain length is always exactly 3 (component → semantic → primitive)
- Primitives scoped to "none" — designers cannot apply them directly

### Multi-Brand Inheritance Model

```
Core (shared) → Brand (differentiation) → Product (contextual)
```

| Layer       | Shared                                                                 | Brand-Specific                                |
| ----------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| **Core**    | Spacing scale, grid, motion, interaction patterns, accessibility rules | —                                             |
| **Brand**   | —                                                                      | Colors, typography, border radius, tone/voice |
| **Product** | Component variations                                                   | Feature-specific adaptations                  |

**Vendors using this pattern:** Dialpad (Dialtone — 8 themes across 4 brands), Star Tribune (2 brands × light/dark),
PRISM (3 industry themes from one token set).

### Theme Switching Strategies

| Strategy                      | Mechanism                            | Best For                      |
| ----------------------------- | ------------------------------------ | ----------------------------- |
| **CSS `light-dark()`**        | Native CSS function, no JS           | Light/dark only, simplest     |
| **`data-theme` attribute**    | CSS selector scoping                 | Muli-brand, hybrid pages      |
| **CSS variable cascade**      | `:root` + theme blocks               | Runtime switching, no rebuild |
| **Panda CSS `themes` config** | Build-time compiled CSS              | Multi-brand design systems    |
| **Style Dictionary**          | Token → platform output pipeline     | Enterprise, cross-platform    |
| **Figma Variables modes**     | Visual mode switching in design tool | Design handoff                |

**CSS `light-dark()` pattern (2026 native approach):**

```css
:root {
  color-scheme: light dark;
}
--color-bg: light-dark(#fafafa, #09090b);
--color-text: light-dark(#18181b, #fafafa);
```

**`data-theme` pattern (multi-brand, no rebuild):**

```css
:root,
[data-theme='light'] {
  --color-bg: #fafafa;
}
[data-theme='dark'] {
  --color-bg: #09090b;
}
[data-brand='acme'][data-theme='light'] {
  --color-primary: #2563eb;
}
[data-brand='globex'][data-theme='light'] {
  --color-primary: #7c3aed;
}
```

### Pluggable Resolver Pattern (from Themiq)

The active theme is resolved at runtime via a swappable strategy — components never know which brand is active:

| Resolver      | Trigger              | Use Case           |
| ------------- | -------------------- | ------------------ |
| URL slug      | `/{brand}/app/`      | Multi-tenant SaaS  |
| Subdomain     | `{brand}.app.com`    | White-label        |
| User role     | `req.user.tenant`    | Enterprise portals |
| localStorage  | Saved preference     | User-customizable  |
| Hostname      | `req.headers.host`   | Regional variants  |
| Remote config | Feature flag service | A/B testing        |
| Composed      | Multi-strategy chain | Complex orgs       |

### Key Open-Source Reference Systems

| System                 | Stack                               | Brands                     | Unique                                            |
| ---------------------- | ----------------------------------- | -------------------------- | ------------------------------------------------- |
| **Dialtone** (Dialpad) | CSS vars, Style Dictionary          | 4 brands × 2 themes        | Base + brand token cascade                        |
| **PRISM**              | JSON tokens, CSS vars, Figma plugin | 3 industry themes          | AI-ready, note-based tweaks                       |
| **Kanso**              | CSS vars, CLI theme generator       | Runtime rebrand from 1 hex | Hue-preserving accent generation                  |
| **Tahta** (Slidev)     | JSON tokens, OKLCH                  | 13 variants                | Variant system: type/shape/texture/density/motion |
| **Themiq**             | MUI v7, TypeScript, Storybook       | 2+ brands                  | 12 resolver strategies, AI ThemeSpec              |
| **Panda CSS**          | Build-time CSS, config-driven       | N brands                   | `[data-panda-theme]` scoping                      |
| **Star Tribune**       | Style Dictionary, Mantine           | 2 brands × 2 themes        | Production print+web                              |
| **SDS Extended**       | Figma Variables + TokensBrücke      | 3+ brands                  | Non-enterprise Figma workflow                     |

### Intent-Based Naming (from Shane P Williams / Design Systems Collective)

Name tokens for what they **do**, not what they **look like**:

```
✅ color/surface/interactive        ❌ color/blue/500
✅ color/text/primary               ❌ color/charcoal/800
✅ color/border/input/focus         ❌ color/blue/300
✅ space/inset/md                   ❌ spacing/16
✅ radius/control/md                ❌ radius/8
```

**State suffix pattern:** `{role}-{state}` — predictable, learnable once:

- `color/surface/interactive` (default)
- `color/surface/interactive-hover`
- `color/surface/interactive-pressed`
- `color/surface/interactive-disabled`

### Density as a Separate Axis

Density is a mode, not a theme. It should live in its own collection/modeset:

| Mode            | Spacing Scale   | Border Radius | Best For                             |
| --------------- | --------------- | ------------- | ------------------------------------ |
| **Comfortable** | 4px base × 1.5  | 12px          | Content-heavy, readability           |
| **Default**     | 4px base × 1    | 8px           | Balanced, general UI                 |
| **Compact**     | 4px base × 0.75 | 4px           | Data dashboards, tables, power users |

### Figma Variables Architecture Rules

From Suplik, Atomize, Brainy Papers — the consensus 2026 ruleset:

1. **One collection per concern** — color, spacing, radius are separate collections
2. **Modes for variants of the same concern** — light/dark is a mode, not a separate collection
3. **Primitives have no modes** — `blue-500` is always `#0066FF`
4. **Semantic tokens carry all modes** — light, dark, brand A, brand B
5. **Scope primitives to "none"** — designers should never apply a primitive directly
6. **Scope semantic tokens to their property type** — color to fills/strokes, spacing to layout
7. **Never alias semantic → semantic** — breaks mode resolution
8. **Chain length = 3** — component → semantic → primitive
9. **Brand variants = additional modes in semantic collection** — not separate files
10. **Export only semantic tokens to code** — primitives are internal

### Tools Pipeline (Figma → Code)

```
Figma Variables
    │
    ▼
TokensBrücke / Tokens Studio (plugin)
    │  exports W3C DTCG JSON
    ▼
Style Dictionary / Panda CSS
    │  transforms to platform output
    ▼
CSS vars + Tailwind config + Swift + Kotlin
```

### Dark Mode Architecture (from Kanso Protocol, Primer, Recursion Agency)

| Aspect                | Rule                                                                           |
| --------------------- | ------------------------------------------------------------------------------ |
| **Background**        | Never `#000000` — use `#09090B` (zinc) or `#0d1117` (GitHub)                   |
| **Text**              | Never `#FFFFFF` — use `#FAFAFA`                                                |
| **Surface ladder**    | Page → card → elevated → border: `#09090B` → `#18181B` → `#27272A` → `#3F3F46` |
| **Accent adaptation** | Shift accent 1 step lighter in dark mode (e.g., primary/600 → primary/500)     |
| **Saturation**        | Reduce chroma slightly on large colored surfaces to avoid glow                 |
| **Contrast target**   | ≥7:1 for body text (AAA), ≥4.5:1 for muted text (AA)                           |

### Theme Addition Checklist

Adding a new brand/theme requires touching only:

1. Token values in the brand layer (colors, typography, radius)
2. Resolver mapping (if using runtime resolution)
3. Figma mode (duplicate + recolor per mode)
