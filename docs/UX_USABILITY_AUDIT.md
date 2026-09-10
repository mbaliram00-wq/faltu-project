# UX Usability Audit Report — Faltu Buyer App

**Date**: 2026-08-25
**Status:** Partial — audit findings tracked in IMPLEMENTATION_STATUS.md; several items landed, others deferred
**Auditor**: UX Researcher
**Scope**: Buyer web app (`apps/buyer-web/src/main.ts`) + buyer-app domain logic
**Comparison benchmark**: Swiggy / Zomato mobile UX patterns

---

## Executive Summary

The Faltu buyer app demonstrates **strong technical foundations** with thoughtful UX patterns in cart interactions, checkout flow, and order tracking. However, several critical usability gaps exist when compared to Swiggy's mature consumer UX. This audit identifies **14 issues** across 8 heuristic categories, prioritized by severity.

**Overall Score**: 6.2/10 — Functional but not yet competitive with Swiggy UX standards.

---

## 1. Visibility of System Status

### ✅ What Works
- **Toast notifications** for user actions (lines 211–231) — clear success/error/feedback
- **Skeleton loading rows** during boot (line 796) — shimmer placeholders
- **Cart count badge** with bump animation on add (line 651)
- **Checkout loading overlay** with spinner (lines 668–671)
- **Progressive stock checking** with inline "stock ok" / "stock short" badges (lines 1562–1566)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 1 | **HIGH** | No loading state when search/filter/sort triggers `loadProducts()` | Lines 2361–2376 | Add skeleton or spinner to product list during fetch |
| 2 | **MEDIUM** | Toast auto-dismisses at 4s (8s for errors) — users may miss critical feedback | Line 230 | For errors: keep visible until explicit dismiss |
| 3 | **LOW** | `bootLoading` flag only covers initial load, not re-fetches | Line 53 | Extend loading state to cover all async data loads |

### Swiggy Comparison
Swiggy shows skeleton screens for **every** data fetch (search, filter, category). Faltu only shows skeletons on initial boot. When a user clicks a category chip or searches, the product list briefly goes blank or shows stale data.

---

## 2. Match Between System and Real World

### ✅ What Works
- **Contextual chips** with time-of-day awareness (breakfast/lunch/snacks) + weekend variants (lines 841–856)
- **Category grid** with emojis — universally understood (lines 859–905)
- **Veg/Non-veg badges** using 🟢/🔴 — standard Indian food UX convention (line 1077)
- **ETA range display** instead of single promise (eta-range.ts)
- **Human-readable labels** — "10 min delivery", "Free delivery unlocked!" (lines 953–958)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 4 | **MEDIUM** | "paisa" shown in raw form to users (e.g., "5000p") in some status messages | Lines 619, 708, 794 | Always format as ₹XX.XX for user-facing text |
| 5 | **LOW** | Time banner uses `午餐` (Chinese) for lunch emoji | Line 848 | Replace with `🍱` or `🍽️` |

### Swiggy Comparison
Swiggy never exposes internal units to users. All monetary values are in ₹ format. The Chinese character is a clear bug that breaks the real-world metaphor.

---

## 3. User Control and Freedom

### ✅ What Works
- **Back navigation** via mobile bottom nav (lines 2013–2032)
- **Cart clear** button (line 1583)
- **Order cancel** for eligible statuses (line 1739)
- **Order return** with time window (line 1745)
- **Tip edit/delete** (lines 1899–1913)
- **Rating edit/delete** (lines 1926–1946)
- **Toast dismiss** button (lines 223–228)
- **Inline form modals** with cancel/Escape support (lines 289–327)
- **Focus trap** in modals (lines 268–282)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 6 | **HIGH** | No undo for cart quantity changes — tapping "Remove" is destructive with no confirmation | Line 1619 | Add undo toast or confirmation for cart removal |
| 7 | **MEDIUM** | "Order again" (reorder) replaces cart silently without confirmation | Line 1582 | Show confirmation: "Replace current cart with X items from [store]?" |
| 8 | **MEDIUM** | Tip custom input allows values up to ₹500 but no validation for negative/zero | Line 1644 | Add min/max validation and clamp |

### Swiggy Comparison
Swiggy shows "Added to cart" toast with an undo option. Cart replacement always shows a confirmation dialog. Faltu lacks both safety nets.

---

## 4. Consistency and Standards

### ✅ What Works
- **Consistent button styling** — primary for CTA, ghost for secondary
- **Badge system** — stock, bestseller, popular, veg/non-veg
- **Cart stepper pattern** — matches `cart-stepper.ts` spec (add → −/qty/+)
- **Dark mode** with system preference detection (lines 42–47)
- **ARIA labels** on interactive elements (e.g., lines 1119, 1126, 1387)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 9 | **MEDIUM** | Inconsistent card patterns — some use `.card`, some use inline styles for card-like layouts | Lines 1557, 1673, 1966 | Standardize on a single card component |
| 10 | **LOW** | Some sections hidden behind `prototypesOn` gate without user-facing explanation | Lines 1145, 1158 | Add "coming soon" label instead of hiding entirely |

### Swiggy Comparison
Swiggy uses a strict design system with consistent card elevations, spacing, and typography. Faltu has good foundations but the inline styles dilute visual consistency.

---

## 5. Error Prevention

### ✅ What Works
- **Checkout in-flight guard** prevents double-submit (line 660)
- **Stale response guard** for product search (lines 573, 596)
- **Stock check** before checkout with auto-trim option (line 687)
- **Cart stock validation** with inline warnings (lines 1600–1607)
- **CSRF double-submit** protection (lines 2778–2306)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 11 | **HIGH** | No confirmation before "Clear cart" — destructive action with one tap | Line 1583 | Add confirmation dialog or undo toast |
| 12 | **MEDIUM** | Promo code accepts any input — no real-time validation | Line 1652 | Show "Invalid code" inline before checkout |
| 13 | **MEDIUM** | Tip custom input allows ₹0 which is semantically different from "None" | Line 1644 | Distinguish "no tip" from "₹0 tip" |

### Swiggy Comparison
Swiggy validates promo codes in real-time and shows a green checkmark or red error. Cart clear always requires confirmation. Faltu lacks these safeguards.

---

## 6. Recognition Over Recall

### ✅ What Works
- **Recent searches** displayed as clickable chips (lines 1413–1424)
- **Reorder hero card** — one-tap rebuild from last order (lines 804–838)
- **Favorites/saved items** with quick add-to-cart (lines 1537–1554)
- **Address book** with saved locations (lines 1362–1376)
- **Contextual chips** based on time of day (lines 841–856)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| 14 | **LOW** | No "recently viewed" products feature | — | Add recently viewed section for browsing |

### Swiggy Comparison
Swiggy has strong recognition patterns: recently viewed, frequently ordered, "Your favourites" section. Faltu covers most but lacks recently viewed.

---

## 7. Flexibility and Efficiency

### ✅ What Works
- **Keyboard shortcuts** — arrow keys for autocomplete navigation (lines 2448–2462)
- **Voice search** with speech recognition (lines 2491–2533)
- **One-tap reorder** from hero card or order list
- **Category grid** as quick-access shortcuts
- **Sort/filter shortcuts** — sort, in-stock, veg toggle (lines 1402–1411)
- **Service mode switch** — grocery vs restaurants (lines 1133–1143)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| — | None critical | — | — | — |

### Swiggy Comparison
Faltu matches Swiggy's flexibility here. Voice search, keyboard nav, and quick filters are all present.

---

## 8. Aesthetic and Minimalist Design

### ✅ What Works
- **Promotional banners** with gradient cards (lines 908–939)
- **Trust bar** with delivery guarantees (lines 942–959)
- **Free delivery progress bar** with unlock celebration (lines 1590–1595)
- **Confetti animation** on free delivery unlock
- **Product ratings** and bestseller/popular badges
- **Clean floating cart bar** on mobile (lines 1001–1016)

### ❌ Issues Found

| # | Severity | Issue | Location | Recommendation |
|---|----------|-------|----------|----------------|
| — | None critical | — | — | The visual design is clean and well-structured |

### Swiggy Comparison
Faltu's visual design is competitive with Swiggy. The promo banners, trust bar, and celebration animations match Swiggy's pattern library.

---

## Swiggy Feature Comparison Matrix

| Feature | Swiggy | Faltu | Gap |
|---------|--------|-------|-----|
| Search prominence | ✅ Top, always visible | ✅ Prominent search bar | Match |
| Category discovery | ✅ "What's on your mind?" grid | ✅ Same pattern | Match |
| Cart accessibility | ✅ Floating bar + bottom nav | ✅ Both present | Match |
| Checkout flow | ✅ Multi-step with address/payment | ✅ One-screen card stack | Faltu simpler (acceptable) |
| Order tracking | ✅ Live map + stage tracker | ✅ Stage tracker + ETA countdown | Faltu close, no map |
| Skeleton loading | ✅ Every data fetch | ⚠️ Only initial boot | Gap |
| Undo/remove confirmation | ✅ Toast with undo | ❌ Not present | **Critical gap** |
| Reorder flow | ✅ One-tap from home | ✅ Hero card + order list | Match |
| Voice search | ✅ Present | ✅ Present | Match |
| Dark mode | ❌ Not present | ✅ Present | Faltu ahead |
| Veg/non-veg filter | ✅ Present | ✅ Present with toggle | Match |
| Streak/loyalty | ✅ Super coins | ✅ Streak + tier badges | Match |
| AI assistant | ❌ Not present | ✅ AI plan feature | Faltu ahead |

---

## Prioritized Improvement Roadmap

### P0 — Must Fix (Blocks competitive parity)
1. **Add undo for cart removal** — Swiggy's most important safety net
2. **Add confirmation for "Clear cart"** — prevent accidental data loss
3. **Add skeleton loading for search/filter/sort** — not just initial boot
4. **Fix "午餐" Chinese character** in time banner — clear bug

### P1 — Should Fix (Closes UX gaps with Swiggy)
5. **Always format monetary values as ₹** — never show raw paisa to users
6. **Add confirmation before reorder** when cart has items
7. **Real-time promo code validation** — show valid/invalid inline
8. **Standardize card component** — reduce inline styles

### P2 — Nice to Have (Polish)
9. **Add "recently viewed" products** section
10. **Add order tracking map** (Swiggy's live GPS map)
11. **Distinguish "no tip" from "₹0 tip"** in tip selector
12. **Add "coming soon" labels** for prototype features instead of hiding

---

## Research Methodology

This audit was conducted via:
- **Code review** of buyer-app domain logic and buyer-web UI implementation
- **Heuristic evaluation** against Nielsen's 10 usability heuristics
- **Competitive analysis** against Swiggy's documented UX patterns
- **Accessibility spot-check** — ARIA labels, focus trap, keyboard navigation present

**Limitations**: No user testing conducted. Findings are based on code inspection and heuristic evaluation. Recommend validating P0 items with 5–8 user interviews.

---

**Next Steps**:
1. Prioritize P0 fixes with engineering team
2. Conduct usability testing with 5–8 target users on checkout + cart flows
3. A/B test skeleton loading vs current behavior
4. Validate undo pattern with prototype testing
