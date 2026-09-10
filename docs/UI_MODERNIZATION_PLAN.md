# UI Modernization Plan — Buyer App

**Date:** 2026-08-27
**Status:** In Progress
**Target:** Make buyer app modern, trending, and competitive with top food delivery apps (Swiggy, Zomato, Blinkit)

---

## Executive Summary

Modernize the buyer app UI to match 2026 design trends while preserving the existing teal single-accent strategy and WCAG compliance. Focus on:

1. **Navigation** — Bottom tab nav + floating cart bar
2. **Cards** — Glassmorphism + elevation hierarchy
3. **Micro-interactions** — Spring physics, haptic feedback, progress animations
4. **Dark Mode** — OLED-optimized dark theme for buyer (currently light-only)
5. **Page Transitions** — Smooth slide/fade between screens
6. **Gestures** — Swipe actions, pull-to-refresh, long-press menus

---

## Phase 1: Navigation Modernization

### Bottom Tab Navigation (Mobile)

Replace header-based navigation with modern bottom tab bar:

```
┌─────────────────────────────────────────┐
│              [Screen Content]            │
│                                         │
│                                         │
├─────────────────────────────────────────┤
│  🏠 Home   🔍 Search   🛒 Cart   📦 Orders   👤 Profile  │
└─────────────────────────────────────────┘
```

**Implementation:**
- Use `@react-navigation/bottom-tabs`
- Active tab: `color-accent` (#0f766e) with 2px indicator
- Inactive tab: `color-text-muted` (#64748b)
- Touch targets: 48×48dp minimum
- Badge on cart tab: item count
- Badge on orders tab: active order count

### Floating Cart Bar

Persistent bottom bar when cart has items:

```
┌─────────────────────────────────────────┐
│  3 items · ₹450    View cart →          │
└─────────────────────────────────────────┘
```

**Specs:**
- Glass background: `--glass-bg-cart` (α ≥ 0.9)
- Blur: 10px max
- Elevation: `--z-sticky` (100)
- Animation: slide-up on first item, slide-down on cart clear
- Haptic: Impact(light) on item add

---

## Phase 2: Card & Component Modernization

### Product Card Redesign

```
┌─────────────────────────────────────────┐
│  [Image]  │  Product Name               │
│  80×80    │  ₹249 · Only 3 left        │
│           │  ⭐ 4.5 · 200+ orders       │
│           │  [+ Add] or [− 2 +]         │
└─────────────────────────────────────────┘
```

**Changes:**
- Rounded corners: `--radius-lg` (14px)
- Shadow: `--shadow-sm` → `--shadow-md` on hover
- Image: 80×80 with `--radius-md` (10px)
- Add button: Ghost with accent border, transitions to stepper
- Badge: "Bestseller" / "Popular" / "Low stock"

### Order Card Redesign

```
┌─────────────────────────────────────────┐
│  Store Name                    ● Status │
│  ─────────────────────────────────────  │
│  Product 1 × 2                          │
│  Product 2 × 1                          │
│  + 1 more item                          │
│  ─────────────────────────────────────  │
│  12 Aug, 6:30 pm · ₹450   [Track] [Reorder]│
└─────────────────────────────────────────┘
```

**Changes:**
- Status dot: colored circle with pulse animation
- Items preview: max 3, then "+N more"
- Actions: Ghost buttons with icons
- Timeline: Horizontal stepper for active orders

### Cart Card Redesign

```
┌─────────────────────────────────────────┐
│  [Image]  │  Product Name               │
│  48×48    │  ₹249                       │
│           │  − 2 +  │  Remove           │
└─────────────────────────────────────────┘
```

**Changes:**
- Quantity stepper: 44×44dp touch targets
- Haptic: Impact(light) per step
- Stock warning: "Only X left" inline
- Swipe to delete: Long-press or swipe left

---

## Phase 3: Micro-Interactions

### Button Press

```css
.button:active {
  transform: scale(0.96);
  transition: transform 100ms ease-out;
}
```

### Cart Add Animation

1. Item row highlights briefly (200ms)
2. Cart count badge bounces (300ms spring)
3. Floating cart bar slides up if first item
4. Haptic: Impact(light)

### Order Status Transition

1. Status badge color fades (250ms)
2. New status text fades in
3. Haptic: Impact(success) for DELIVERED

### Pull-to-Refresh

1. Spinner appears at top
2. Logo glyph expands as user pulls
3. Spin during refresh
4. Collapse with spring animation

### Skeleton Loading

1. Shimmer: 800ms linear infinite
2. Direction: right-to-left
3. Base: `--color-skeleton-base`
4. Glow: `--color-skeleton-glow`

---

## Phase 4: Dark Mode (OLED-Optimized)

### Color Palette

```css
/* OLED Dark Theme */
:root.dark {
  /* Background — true black for OLED power saving */
  --color-bg: #000000;
  --color-bg-raised: #0a0a0a;
  --color-surface: #111111;
  
  /* Text — high contrast */
  --color-text: #ffffff;
  --color-text-strong: #f5f5f5;
  --color-text-secondary: #a0a0a0;
  --color-text-muted: #666666;
  
  /* Accent — brighter for dark backgrounds */
  --color-accent: #2dd4bf;
  --color-accent-strong: #5eead4;
  
  /* Status */
  --color-status-success: #34d399;
  --color-status-warning: #fbbf24;
  --color-status-error: #f87171;
}
```

### Glassmorphism in Dark Mode

```css
.dark .glass-card {
  background: rgba(20, 32, 52, 0.90);
  backdrop-filter: blur(10px) saturate(1.6);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18),
              0 8px 32px rgba(0, 0, 0, 0.50);
}
```

---

## Phase 5: Page Transitions

### Screen Enter (Right to Left)

```css
@keyframes slideInRight {
  from { transform: translateX(100%); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}
```

### Screen Exit (Left to Right)

```css
@keyframes slideOutLeft {
  from { transform: translateX(0); opacity: 1; }
  to { transform: translateX(-30%); opacity: 0; }
}
```

### Modal Enter (Bottom to Top)

```css
@keyframes slideUp {
  from { transform: translateY(100%); }
  to { transform: translateY(0); }
}
```

---

## Phase 6: Gesture Support

### Swipe Actions (Order Card)

- Swipe left: Cancel / Return
- Swipe right: Reorder
- Threshold: 80px
- Haptic: Impact(light) at threshold

### Long Press (Product Card)

- Duration: 500ms
- Action: Quick add to cart / View details
- Haptic: Impact.medium

### Pull-to-Refresh

- Trigger: 80px pull
- Animation: Logo glyph expansion
- Haptic: None (visual only)

---

## Implementation Priority

| Phase | Impact | Effort | Priority |
|-------|--------|--------|----------|
| 1. Navigation | High | Medium | P0 |
| 2. Cards | High | Medium | P0 |
| 3. Micro-interactions | Medium | Low | P1 |
| 4. Dark Mode | Medium | High | P1 |
| 5. Page Transitions | Low | Low | P2 |
| 6. Gestures | Medium | High | P2 |

---

## Success Metrics

- **Time to first interaction**: < 100ms
- **Animation frame rate**: 60fps
- **Accessibility**: WCAG 2.1 AA
- **Touch targets**: ≥ 44×44pt
- **Reduced motion**: All animations collapse to instant
- **Dark mode**: OLED power saving (true black background)

---

## Files to Modify

1. `packages/modules/web-tokens/tokens.css` — Add new tokens
2. `packages/modules/web-tokens/components.css` — Update component styles
3. `packages/modules/web-tokens/ux-components.css` — Add modern components
4. `apps/buyer-web/src/main.ts` — Update UI logic
5. `apps/buyer-mobile/App.tsx` — Update mobile UI

---

## References

- [UI_UX_SYSTEM.md](./UI_UX_SYSTEM.md) — Design system docs
- [CONTEXT.md](./CONTEXT.md) — Ubiquitous language
- [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) — Live vs prototype
