# Design System Master File — Faltu Buyer

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** Faltu Buyer
**Generated:** 2026-08-27 (reconciled with existing Faltu design system)
**Category:** q-Commerce / Hyperlocal 10-minute Delivery
**Status:** Live — single-accent teal strategy enforced

---

## Global Rules

### Color Palette — Single-Accent Strategy (UI_UX_SYSTEM.md §8)

Faltu uses **one chromatic accent** (teal) for all actionable elements. No other chromatic accents.
Semantic feedback colors (success/warning/error/info) are reserved for status indicators.

| Role | Hex | CSS Variable | Usage |
|------|-----|--------------|-------|
| Accent/CTA | `#0F766E` | `--color-accent` | Buttons, links, active nav, focus ring |
| Accent Strong | `#14B8A6` | `--color-accent-strong` | Hover states, emphasis |
| Accent Soft | `#5EEAD4` | `--color-accent-soft` | Subtle tints, badges |
| Accent Pale | `#CCFBF1` | `--color-accent-pale` | Background tints |
| On Accent | `#FFFFFF` | `--color-surface` | Text on accent buttons |
| Background | `#F8FAFC` | `--color-bg` | Page canvas |
| Surface | `#FFFFFF` | `--color-surface` | Cards, elevated panels |
| Text | `#0F172A` | `--color-text` | Headlines, body |
| Text Muted | `#64748B` | `--color-text-muted` | Metadata, timestamps |
| Border | `#E2E8F0` | `--color-border` | Dividers, card outlines |
| Destructive | `#DC2626` | `--color-danger` | Delete, cancel actions |
| Status Success | `#047857` | `--color-status-success` | Delivered, payment confirmed |
| Status Warning | `#B45309` | `--color-status-warning` | SLA alerts, delays |
| Status Error | `#DC2626` | `--color-status-error` | Failures, validation errors |

**Single-Accent Rule:** If every pixel of teal were removed from a screen, the remaining layout must still communicate the full information architecture. Colors ≠ hierarchy; weight and size do.

**Dark Mode:** Ops apps (picker, kitchen, admin) use `html.dark` with `--color-accent: #2DD4BF`. Buyer-web stays light.

### Typography (UI_UX_SYSTEM.md §3)

**Font Stack:** Inter (UI, Latin), Noto Sans (Devanagari), Noto Naskh Arabic (Arabic)

| Token | Weight | Size | Line Height | Usage |
|-------|--------|------|-------------|-------|
| `text/h1` | Bold (700) | 28px | 36px | Page title |
| `text/h2` | SemiBold (600) | 22px | 28px | Section heading |
| `text/h3` | SemiBold (600) | 18px | 24px | Card title |
| `text/body/lg` | Regular (400) | 16px | 24px | Primary body |
| `text/body` | Regular (400) | 14px | 20px | Default body |
| `text/body/sm` | Regular (400) | 13px | 18px | Secondary text |
| `text/caption` | Regular (400) | 12px | 16px | Labels, timestamps |
| `text/price` | SemiBold (600) | 20px | 26px | Price display |
| `text/button` | SemiBold (600) | 14px | 20px | Button labels |

**Rules:**
- Text hierarchy uses **weight and size**, never color
- Prices use **tabular figures** (`font-feature-settings: 'tnum'`)
- 12px minimum for information-bearing text
- Indic scripts increase line-height by ~15%

### Spacing Scale (UI_UX_SYSTEM.md §2)

4px base grid. All spacing values are multiples of 4.

| Token | px | rem | Usage |
|-------|-----|-----|-------|
| `space/2xs` | 4 | 0.25 | Icon padding, badge margin |
| `space/xs` | 8 | 0.5 | Card padding (compact), gaps |
| `space/sm` | 12 | 0.75 | Card padding (default) |
| `space/md` | 16 | 1 | Section padding, card gap |
| `space/lg` | 24 | 1.5 | Page margin, sheet padding |
| `space/xl` | 32 | 2 | Between sections, modal padding |
| `space/2xl` | 48 | 3 | Page top/bottom, hero spacing |
| `space/3xl` | 64 | 4 | Full-screen empty state |

### Elevation & Shadows (UI_UX_SYSTEM.md §4)

| Token | Light Mode | Dark Mode | Usage |
|-------|-----------|-----------|-------|
| `shadow/xs` | `0 0 1px rgba(24,24,27,0.05)` | `0 0 1px rgba(0,0,0,0.20)` | Hairline divider |
| `shadow/sm` | `0 1px 2px rgba(24,24,27,0.06)` | `0 1px 2px rgba(0,0,0,0.24)` | Card default |
| `shadow/md` | `0 4px 6px -1px rgba(24,24,27,0.08)` | `0 4px 6px -1px rgba(0,0,0,0.32)` | Elevated card |
| `shadow/lg` | `0 10px 15px -2px rgba(24,24,27,0.10)` | `0 10px 15px -2px rgba(0,0,0,0.40)` | Modal, drawer |
| `shadow/xl` | `0 20px 25px -4px rgba(24,24,27,0.12)` | `0 20px 25px -4px rgba(0,0,0,0.48)` | Full-screen overlay |

### Border Radius (UI_UX_SYSTEM.md §5)

| Token | Value | Usage |
|-------|-------|-------|
| `radius/none` | 0 | Full-bleed images |
| `radius/xs` | 4px | Inputs, badges |
| `radius/sm` | 6px | Buttons, cards |
| `radius/md` | 10px | Bottom sheet, modal |
| `radius/lg` | 14px | FAB, search bar |
| `radius/xl` | 20px | Large cards, hero |
| `radius/full` | 9999px | Avatars, dots |

---

## Component Specs

### Buttons

```css
/* Primary Button (Teal Accent) */
.btn-primary {
  background: var(--color-accent); /* #0F766E */
  color: var(--color-surface); /* white */
  padding: 12px 24px;
  border-radius: var(--radius-sm); /* 6px */
  font-weight: 600;
  transition: all 200ms ease;
  cursor: pointer;
}

.btn-primary:hover {
  background: var(--color-accent-strong); /* #14B8A6 */
}

.btn-primary:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}

/* Secondary Button (Ghost) */
.btn-secondary {
  background: transparent;
  color: var(--color-accent);
  border: 2px solid var(--color-accent);
  padding: 12px 24px;
  border-radius: var(--radius-sm);
  font-weight: 600;
  transition: all 200ms ease;
  cursor: pointer;
}

.btn-secondary:hover {
  background: var(--color-accent-pale); /* #CCFBF1 */
}
```

### Cards

```css
.card {
  background: var(--color-surface);
  border-radius: var(--radius-sm);
  padding: var(--space-sm);
  box-shadow: var(--shadow-sm);
  transition: all 200ms ease;
  cursor: pointer;
}

.card:hover {
  box-shadow: var(--shadow-md);
}
```

### Inputs

```css
.input {
  padding: 12px 16px;
  border: 1px solid var(--color-border); /* #E2E8F0 */
  border-radius: var(--radius-xs); /* 4px */
  font-size: 16px;
  transition: border-color 200ms ease;
}

.input:focus {
  border-color: var(--color-accent); /* #0F766E */
  outline: none;
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.12);
}
```

### Modals / Bottom Sheets

```css
.modal-overlay {
  background: var(--color-scrim);
  backdrop-filter: blur(4px);
}

.modal {
  background: var(--color-surface);
  border-radius: var(--radius-md); /* 10px */
  padding: var(--space-lg);
  box-shadow: var(--shadow-lg);
  max-width: 500px;
  width: 90%;
}

@media (max-width: 768px) {
  .modal {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    max-height: 85vh;
    overflow-y: auto;
  }
}
```

---

## Style Guidelines

**Style:** Minimal-functional (Faltu standard)
**Accent Strategy:** Single-accent teal (#0F766E) — no other chromatic accents

**Key Effects:**
- Card hover: shadow-sm → shadow-md (no scale transform)
- Button hover: color-shift to accent-strong
- Focus-visible: 2px outline with 2px offset
- Transitions: 150-300ms ease
- Reduced motion: `prefers-reduced-motion: reduce` respected

### Page Pattern

**Pattern Name:** Functional Grid — darkstore, catalogue, category pages

---

## Anti-Patterns (Do NOT Use)

- ❌ Multiple chromatic accents (Faltu = single-accent teal only)
- ❌ Scale transforms on hover (causes layout shift)
- ❌ Color-only information hierarchy (weight + size must do the work)
- ❌ Dark mode on buyer-web (stays light)

### Forbidden Patterns

- ❌ **Emojis as icons** — Use SVG icons (Lucide, custom)
- ❌ **Missing cursor:pointer** — All clickable elements must have cursor:pointer
- ❌ **Layout-shifting hovers** — Avoid scale transforms
- ❌ **Low contrast text** — Maintain 4.5:1 minimum contrast ratio
- ❌ **Instant state changes** — Always use transitions (150-300ms)
- ❌ **Invisible focus states** — Focus states must be visible for a11y
- ❌ **Hardcoded hex colors in components.css** — Use CSS variables only (enforced by tests)
- ❌ **console.log in production** — Pino structured logging only (ADR-007)

---

## Pre-Delivery Checklist

Before delivering any UI code, verify:

- [ ] No emojis used as icons (use SVG instead)
- [ ] All icons from consistent icon set (Heroicons/Lucide)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Hover states with smooth transitions (150-300ms)
- [ ] Light mode: text contrast 4.5:1 minimum
- [ ] Focus states visible for keyboard navigation
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive: 375px, 768px, 1024px, 1440px
- [ ] No content hidden behind fixed navbars
- [ ] No horizontal scroll on mobile
