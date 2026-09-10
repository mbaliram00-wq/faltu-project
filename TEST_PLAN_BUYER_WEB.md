# Browser Test Plan — Buyer Web UI/UX Fixes

## Setup
1. Start dev server: `cd apps/buyer-web && pnpm dev`
2. Open http://localhost:5173 in Chrome
3. Open DevTools (F12)

---

## Test Cases

### 1. SVG Icons Rendering (Emoji → SVG Fix)
**Location**: Service switcher, time banner, trust bar, product cards, order timeline

| Element | Expected | Check |
|---------|----------|-------|
| Service switcher (Grocery) | ⚡ bolt icon (SVG) | ✅ No emoji |
| Service switcher (Restaurants) | 🍽️ utensils icon (SVG) | ✅ No emoji |
| Time banner | Contextual icon (sun/coffee/moon/burger) | ✅ SVG renders |
| Trust bar items | lock/bolt/message/shield icons | ✅ SVG renders |
| Product veg badge | Green circle with check / Red circle | ✅ Inline SVG |
| Product bestseller | Gold star icon | ✅ Inline SVG |
| Product popular | Fire/flame icon | ✅ Inline SVG |
| Delivery tag | Bolt icon + text | ✅ SVG renders |
| Favorite button | Filled/outline star | ✅ SVG renders |
| Order timeline | check/shoppingCart/package/motorcycle/mapPin/home | ✅ SVG renders |
| Theme toggle | Sun (light) / Moon (dark) | ✅ SVG renders |

**DevTools Check**:
- Inspect element → Verify `<svg>` not `<span>🎯</span>`
- Console → No "emoji" warnings

---

### 2. Touch Targets (≥44px)
**Location**: All buttons, interactive elements

| Element | Min-height | Check |
|---------|------------|-------|
| Primary CTA buttons | 44px | ✅ |
| Cart action buttons | 44px | ✅ |
| Ghost buttons | 44px | ✅ |
| Service switcher tabs | 44px | ✅ |
| Theme toggle | 44px | ✅ |

**DevTools Check**:
- Select button → Computed styles → `min-height: 44px`
- Mobile device toolbar (375px) → Tap targets visible

---

### 3. Accessibility — aria-hidden on Decorative Icons

| Element | aria-hidden="true" | Check |
|---------|-------------------|-------|
| Time banner icon | ✅ | ✅ |
| Trust bar icons (4 items) | ✅ | ✅ |
| Service switcher icons (2) | ✅ | ✅ |

**DevTools Check**:
- Elements panel → Select icon wrapper → Attributes → `aria-hidden="true"`
- Accessibility tree → Icon not announced

---

### 4. Dark Mode Contrast

**Steps**:
1. Click theme toggle (moon icon) → Page switches to dark
2. Verify text readability

| Text Type | Light Mode | Dark Mode | Min Ratio |
|-----------|------------|-----------|-----------|
| Body text | #0F172A on #F8FAFC | #E2E8F0 on #0F172A | 7:1 ✅ |
| Secondary text | #64748B on #F8FAFC | #CBD5E1 on #0F172A | 4.5:1 ✅ |
| Accent text | #0F766E on #FFFFFF | #2DD4BF on #0F172A | 4.5:1 ✅ |

**DevTools Check**:
- Elements panel → Computed styles → `color` values match tokens.css
- Lighthouse → Accessibility audit → Contrast pass

---

### 5. Console Cleanliness

**Expected**: Zero errors, zero warnings

**DevTools Check**:
- Console tab → Filter: Errors, Warnings → Should be empty
- Reload page → No new errors

---

### 6. Responsive Design

**Breakpoints to test**:
- 375px (iPhone SE) — Mobile
- 480px — Small phone
- 768px — Tablet
- 1024px — Desktop
- 1440px — Large desktop

**Checks per breakpoint**:
- [ ] No horizontal scroll
- [ ] Content readable
- [ ] Touch targets ≥44px
- [ ] Navigation usable
- [ ] Cart accessible

---

### 7. Reduced Motion

**Steps**:
1. OS settings → Accessibility → Reduce motion: ON
2. Reload page
3. Verify animations disabled

**Expected**:
- Skeleton shimmer: static
- Toast enter/exit: instant
- Cart bounce: disabled
- Confetti: hidden
- Page transitions: instant

**DevTools Check**:
- `@media (prefers-reduced-motion: reduce)` styles applied
- Console → No animation warnings

---

### 8. Keyboard Navigation

**Steps**:
1. Tab through entire page
2. Verify focus order: Header → Service switcher → Content → Cart → Footer

**Expected**:
- Skip link visible on first Tab
- Focus ring visible on all interactive elements
- Focus trap in modals (checkout, etc.)
- Escape key closes modals

---

### 9. ARIA Live Regions

**Test**:
1. Add item to cart → Toast appears
2. Verify screen reader announces (NVDA/JAWS/VoiceOver)

**Expected**:
- `aria-live="assertive"` on toast container
- Toast content announced immediately

---

### 10. Network Requests

**Actions to verify**:
- [ ] Initial page load → 200 OK
- [ ] Product list fetch → 200 OK
- [ ] Cart add → POST /api/cart → 200 OK
- [ ] Store selection → Fetch products → 200 OK
- [ ] No failed requests (4xx/5xx)

---

## Performance Baseline (Optional)

**Record performance trace** (DevTools → Performance → Record → Reload)

| Metric | Target |
|--------|--------|
| LCP | < 2.5s |
| CLS | < 0.1 |
| INP | < 200ms |
| TTI | < 3.5s |

---

## Pass/Fail Summary

| Test Category | Pass | Fail | Notes |
|---------------|------|------|-------|
| SVG Icons | | | |
| Touch Targets | | | |
| aria-hidden | | | |
| Dark Mode Contrast | | | |
| Console Clean | | | |
| Responsive | | | |
| Reduced Motion | | | |
| Keyboard Nav | | | |
| ARIA Live | | | |
| Network | | | |

---

## Known Issues (Pre-existing)

- [ ] Buyer-web stays light mode by design (ops apps only get dark)
- [ ] Some prototype features behind `ENABLE_PROTOTYPES=true`
- [ ] Stage 1 demo data only

---

## Tested By: ________________ Date: ________________