# UX Architecture — Swiggy-Inspired Experience

**Status:** Historical proposal — use as a conceptual IA reference only
**Last Updated:** 2026-11-09 (supersession notice)
**Scope:** Historical buyer-web + buyer-app proposal

> This document is not the live design-token or implementation contract. Its sample orange/green palette and CSS values predate the current Faltu semantic token system and must not be copied into implementation. For current brand, colors, spacing, accessibility and motion rules use [`docs/UI_UX_SYSTEM.md`](./UI_UX_SYSTEM.md), [`packages/web-tokens`](../packages/web-tokens), and the buyer mobile theme. For shipped screen behavior, use [`docs/buyer-app-visual-review.md`](./buyer-app-visual-review.md) and the source under `apps/buyer-mobile` / `apps/buyer-web`.

---

## 1. Information Architecture

### Page Hierarchy (top → bottom)

```
LOCATION (compact, always visible)
SERVICE SWITCHER (Food | Grocery)
SEARCH BAR (large, prominent, contextual)
PROMOTIONS (integrated banners, not oversized)
CATEGORIES (horizontal rails, visual, compact)
RECOMMENDATIONS (personalized, time-aware)
REORDER / RECENT (if returning buyer)
EXPLORE (trending, new, seasonal)
FOOTER (legal, help, app download)
```

### Navigation Structure

**Primary Nav:** Bottom tab bar (mobile) / side drawer (desktop)
- Home (active)
- Search (dedicated screen)
- Orders
- Cart (floating badge)
- Profile

**Secondary Nav:** Top header
- Location (tap to change)
- Service switcher toggle
- Notification bell
- Profile avatar

### Content Priority

| Priority | Section | Why |
|----------|---------|-----|
| P0 | Service switcher | Decides all downstream content |
| P0 | Search | Primary discovery intent |
| P1 | Promotions | Conversion driver |
| P1 | Categories | Browse intent |
| P2 | Recommendations | Engagement / AOV |
| P2 | Reorder | Repeat buyer conversion |
| P3 | Explore | Discovery for engaged users |

---

## 2. Design Token System

### Colors

```css
:root {
  /* === BRAND === */
  --brand-primary: #FF6B35;        /* Swiggy-orange — action, CTAs */
  --brand-primary-hover: #E55A2B;
  --brand-primary-soft: rgba(255, 107, 53, 0.1);
  --brand-secondary: #0f766e;      /* Teal — existing Faltu accent */

  /* === SURFACES === */
  --surface-bg: #f8fafc;           /* Page background */
  --surface-card: #ffffff;         /* Card backgrounds */
  --surface-elevated: #ffffff;     /* Elevated panels, sheets */
  --surface-overlay: rgba(0,0,0,0.5); /* Modals, sheets backdrop */

  /* === TEXT === */
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-muted: #94a3b8;
  --text-inverse: #ffffff;
  --text-on-brand: #ffffff;

  /* === STATUS === */
  --status-success: #047857;
  --status-warning: #b45309;
  --status-error: #dc2626;
  --status-info: #2563eb;

  /* === SERVICE MODE === */
  --food-primary: #FF6B35;
  --food-surface: #FFF7ED;
  --grocery-primary: #16a34a;
  --grocery-surface: #f0fdf4;

  /* === ELEVATION === */
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.05);
  --shadow-md: 0 4px 6px rgba(0,0,0,0.07);
  --shadow-lg: 0 10px 15px rgba(0,0,0,0.1);
  --shadow-xl: 0 20px 25px rgba(0,0,0,0.15);
}
```

### Typography Scale

```css
:root {
  --font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;

  --text-2xs: 0.625rem;    /* 10px — fine print */
  --text-xs: 0.75rem;      /* 12px — captions, badges */
  --text-sm: 0.8125rem;    /* 13px — compact labels */
  --text-base: 0.875rem;   /* 14px — body, cards (compact) */
  --text-md: 1rem;         /* 16px — body emphasis */
  --text-lg: 1.125rem;     /* 18px — subheadings */
  --text-xl: 1.25rem;      /* 20px — section titles */
  --text-2xl: 1.5rem;      /* 24px — page titles */
  --text-3xl: 1.875rem;    /* 30px — hero */

  --font-normal: 400;
  --font-medium: 500;
  --font-semibold: 600;
  --font-bold: 700;

  --leading-tight: 1.2;
  --leading-normal: 1.5;
  --leading-relaxed: 1.625;
}
```

### Spacing (4px base grid, denser than typical)

```css
:root {
  --sp-1: 2px;
  --sp-2: 4px;
  --sp-3: 6px;
  --sp-4: 8px;
  --sp-5: 10px;
  --sp-6: 12px;
  --sp-8: 16px;
  --sp-10: 20px;
  --sp-12: 24px;
  --sp-16: 32px;
  --sp-20: 40px;
  --sp-24: 48px;
}
```

### Border Radius

```css
:root {
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 14px;
  --radius-xl: 20px;
  --radius-2xl: 24px;
  --radius-full: 9999px;
}
```

### Animation Timing

```css
:root {
  --ease-default: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-bounce: cubic-bezier(0.34, 1.56, 0.64, 1);
  --ease-spring: cubic-bezier(0.175, 0.885, 0.32, 1.275);

  --duration-fast: 120ms;
  --duration-normal: 200ms;
  --duration-slow: 300ms;
  --duration-slower: 500ms;
}
```

---

## 3. Component Specifications

### 3.1 Location Bar

**States:** Default | Selected | Error

```
┌─────────────────────────────────────────────┐
│ 📍 Gurgaon, Sector 29  ▾              🔔 👤 │
└─────────────────────────────────────────────┘
```

- Height: 48px
- Tap opens location picker bottom sheet
- Shows delivery area name + locality
- Truncation: ellipsis after 20 chars

### 3.2 Service Switcher

**States:** Food Active | Grocery Active | Switching

```
┌─────────────────────────────────────────────┐
│  [  🍕 Food  ]  [  🛒 Grocery  ]           │
│         ▲ slider indicator                  │
└─────────────────────────────────────────────┘
```

- Container: pill-shaped, border-radius full
- Active state: solid fill (mode-specific color)
- Slider: animated translateX, 200ms ease
- Food: orange tint, 🍕 icon
- Grocery: green tint, 🛒 icon
- Content transition: fade + slight translate, 300ms
- No full page reload — swap content sections

### 3.3 Search Bar

**States:** Empty | Focused | With Query | Loading | Results

```
┌─────────────────────────────────────────────┐
│ 🔍  Search "pizza, groceries, anything..."  │
└─────────────────────────────────────────────┘
```

- Height: 48px (mobile), 56px (desktop)
- Border-radius: radius-xl (20px)
- Background: surface-card
- Placeholder: contextual (changes per service mode)
  - Food: "Search restaurants, dishes, cuisines..."
  - Grocery: "Search groceries, essentials, brands..."
- Focus: elevation shadow + accent border
- Tap opens dedicated search screen (not inline expand)

### 3.4 Search Screen (Dedicated)

**Layout:**
```
┌─────────────────────────────────────────────┐
│ ←  🔍 [search input]                 ✕     │
├─────────────────────────────────────────────┤
│ Recent Searches                             │
│  🕐 biryani           ✕                    │
│  🕐 amul milk          ✕                    │
├─────────────────────────────────────────────┤
│ Trending 🔥                                 │
│  [ pizza ] [ burger ] [ dosa ] [ pasta ]   │
├─────────────────────────────────────────────┤
│ Categories                                  │
│  [ Snacks ] [ Dairy ] [ Beverages ]        │
├─────────────────────────────────────────────┤
│ Results...                                  │
│  (grid of cards or "no results")            │
└─────────────────────────────────────────────┘
```

- Full-screen overlay (not inline)
- Recent: stored in localStorage, max 10
- Trending: from API `GET /catalog/trending`
- Categories: mode-specific chips
- Results: same card pattern as home grid
- Voice input: mic icon in search bar

### 3.5 Restaurant Card

**Layout:**
```
┌─────────────────────────────────────────────┐
│ ┌─────────┐                                 │
│ │  IMAGE  │  Restaurant Name         ⭐ 4.2 │
│ │         │  Biryani, North Indian          │
│ └─────────┘  🕐 25-30 min  💰 ₹300 for two  │
│             [20% OFF up to ₹100]            │
└─────────────────────────────────────────────┘
```

- Image: 120×120px, radius-md, lazy load
- Name: text-base, font-semibold, max 2 lines
- Rating: star icon + text-xs, amber color
- Cuisine: text-xs, text-muted, max 2 lines
- ETA: clock icon + text-xs
- Price: text-xs, text-secondary
- Offer: badge, brand-primary background, text-inverse
- Card: surface-card background, shadow-sm, radius-lg
- Hover: shadow-md, slight translateY(-2px)
- Tap: navigate to restaurant detail

### 3.6 Grocery Product Card

**Layout:**
```
┌─────────────────────────────────────┐
│ ┌─────────┐                         │
│ │  IMAGE  │  Product Name           │
│ │         │  500g • Amul            │
│ └─────────┘  ₹45  ₹55 (18% off)   │
│             [ ADD ]                  │
└─────────────────────────────────────┘
```

- Image: 100×100px, radius-md
- Name: text-sm, font-medium, max 2 lines
- Variant: text-xs, text-muted
- Price: text-sm, font-semibold
- Original price: text-xs, text-muted, strikethrough
- Discount: text-xs, status-success
- ADD button: outlined, accent color, radius-sm
- Added state: quantity stepper replaces ADD

### 3.7 Category Rail

**Layout:**
```
┌─────────────────────────────────────────────┐
│ [🍕 Pizza] [🍔 Burger] [🌮 Tacos] [🍜 ...] │
└─────────────────────────────────────────────┘
```

- Horizontal scroll, no scrollbar
- Item: 64×64px image + text-xs label below
- Active: accent border-bottom, font-semibold
- Tap: filter content below by category
- Grocery variant: [🥬 Veg] [🥛 Dairy] [🍞 Bread] ...

### 3.8 Sticky Cart Bar

**States:** Hidden | Visible | Expanded

**Collapsed:**
```
┌─────────────────────────────────────────────┐
│ 🛒 3 items  •  ₹450          [View Cart →] │
└─────────────────────────────────────────────┘
```

**Expanded (bottom sheet):**
```
┌─────────────────────────────────────────────┐
│  Your Cart (3 items)                    ✕   │
├─────────────────────────────────────────────┤
│  Amul Butter 250g        1  ₹45            │
│  Bread Std 400g          2  ₹40            │
│  Eggs 6-pack             1  ₹55            │
├─────────────────────────────────────────────┤
│  Item Total              ₹140              │
│  Delivery Fee             ₹25              │
│  Handling Fee              ₹5              │
│  Grand Total             ₹170              │
├─────────────────────────────────────────────┤
│  [Proceed to Checkout →]                    │
└─────────────────────────────────────────────┘
```

- Bar height: 56px
- Position: fixed, bottom: 0
- Background: glass-bg-cart (near-opaque glass)
- Show/hide: translateY animation on scroll
- Never overlaps: search bar, service switcher, location
- Scroll threshold: show after 200px scroll down
- Hide: scroll up or at page top
- Item count: badge animation on add
- Total: animate number change
- Tap "View Cart": open bottom sheet
- Tap "Proceed": navigate to checkout

### 3.9 Bottom Sheet (Cart / Quick View)

**States:** Peek | Half | Full

```
Peek (120px):  [handle bar] + cart summary
Half (50%):    item list visible
Full (85%):    complete breakdown + checkout
```

- Backdrop: scrim overlay, tap to dismiss
- Drag: gesture-based, snap to positions
- Handle: 32×4px, radius-full, centered
- Animation: 300ms ease-out

### 3.10 Add to Cart Micro-Interaction

**Sequence:**
1. Tap ADD → button morphs to quantity stepper (150ms)
2. Item flies to cart bar (200ms arc animation)
3. Cart bar bounces (100ms)
4. Cart count increments with scale pulse (150ms)
5. Total updates with number roll (200ms)

**Quantity Stepper:**
```
┌───────────────────────┐
│  [ − ]  1  [ + ]     │
└───────────────────────┘
```

- Minus: disabled at quantity 1
- Plus: max 10 (grocery), varies (food)
- Background: brand-primary
- Text: text-inverse
- Remove at 0: shrink + fade animation

### 3.11 Offer Badge

```
┌─────────────────────┐
│ 20% OFF up to ₹100 │
└─────────────────────┘
```

- Background: brand-primary-soft
- Text: brand-primary, text-xs, font-semibold
- Border-radius: radius-xs
- Position: absolute, top-right of card

### 3.12 Rating Component

```
⭐ 4.2 (1.2k)
```

- Star: amber, inline SVG
- Score: text-xs, font-semibold
- Count: text-xs, text-muted, parentheses

---

## 4. Interaction Patterns

### 4.1 Service Mode Switch

**Trigger:** Tap on Food/Grocery toggle
**Behavior:**
1. Slider animates to new position (200ms)
2. Current content fades out + slight translateY-down (200ms)
3. New content fades in + slight translateY-up (200ms)
4. Search placeholder updates
5. Category rail reloads with mode-specific categories
6. Cart persists across modes (unified cart)

**Performance:** Content swap via DOM reuse, not re-fetch. Only category/product data re-fetched on mode change.

### 4.2 Search Flow

**Trigger:** Tap search bar
**Sequence:**
1. Search screen slides up from bottom (300ms)
2. Input auto-focuses
3. Keyboard appears
4. Recent searches load (instant, localStorage)
5. Trending loads (async, show skeleton if slow)

**Autocomplete:**
- Debounce: 300ms
- Max suggestions: 8
- Highlight matching text
- Tap suggestion: navigate to results

### 4.3 Cart Add Flow

**Step 1 — Tap ADD:**
- Button background transitions to accent
- Width shrinks to stepper width
- Content fades from "ADD" to "− 1 +"

**Step 2 — Fly Animation:**
- Clone of item image arcs to cart bar
- Duration: 200ms
- Easing: ease-out

**Step 3 — Cart Update:**
- Cart count badge scales up (1.0 → 1.3 → 1.0)
- Total number rolls (old → new)
- Cart bar slides up if first item

### 4.4 Scroll Behavior

**Header:** Sticky, compact on scroll
- Location bar: collapses to city name only
- Search bar: stays visible, 48px
- Service switcher: stays visible

**Content:** Standard scroll
- Category rail: horizontal scroll, sticky at top
- Product grid: vertical scroll

**Cart Bar:** Smart visibility
- Hide: scrolling down fast
- Show: scrolling up or at bottom
- Always visible: when items in cart and near bottom

### 4.5 Pull to Refresh

- Trigger: pull down from top
- Animation: spinner + brand color
- Data: refresh current view
- Limit: once per 2 seconds

### 4.6 Skeleton Loading

**Pattern:** Shimmer animation on placeholder blocks
- Card skeleton: image rectangle + 3 text lines
- List skeleton: 4-6 rows
- Duration: show after 300ms delay
- Replace: fade-in on data load

---

## 5. Screen Specifications

### 5.1 Home Screen — Grocery Mode

```
┌─────────────────────────────────────────────┐
│ 📍 Gurgaon, Sector 29  ▾              🔔 👤 │
├─────────────────────────────────────────────┤
│  [  🍕 Food  ]  [  🛒 Grocery  ]           │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │ 🔍  Search groceries, essentials...     │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │  [Banner: Free delivery on ₹199+]      │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ [🥬 Veg] [🥛 Dairy] [🍞 Bread] [🍎 ...]    │
├─────────────────────────────────────────────┤
│ ⚡ Top Brands                               │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐       │
│ │ Amul │ │ Nest │ │ Britann│ │ Parle│       │
│ └──────┘ └──────┘ └──────┘ └──────┘       │
├─────────────────────────────────────────────┤
│ 🔥 Best Sellers                             │
│ ┌─────────┐ ┌─────────┐ ┌─────────┐       │
│ │ Amul    │ │ Bread   │ │ Eggs    │       │
│ │ Butter  │ │ Std     │ │ 6-pack  │       │
│ │ ₹45 ADD │ │ ₹40 ADD │ │ ₹55 ADD │       │
│ └─────────┘ └─────────┘ └─────────┘       │
├─────────────────────────────────────────────┤
│ 📦 Reorder Past                             │
│ ┌─────────────────────────────────────────┐ │
│ │ Last order: ₹450 • 8 items • Reorder   │ │
│ └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
┌─────────────────────────────────────────────┐
│ 🛒 3 items  •  ₹450          [View Cart →] │
└─────────────────────────────────────────────┘
```

### 5.2 Home Screen — Food Mode

```
┌─────────────────────────────────────────────┐
│ 📍 Gurgaon, Sector 29  ▾              🔔 👤 │
├─────────────────────────────────────────────┤
│  [  🍕 Food  ]  [  🛒 Grocery  ]           │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │ 🔍  Search restaurants, dishes...       │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │  [Banner: Flat ₹100 off on first order]│ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ [🍕 Pizza] [🍔 Burger] [🌮 Tacos] [🍜 ...] │
├─────────────────────────────────────────────┤
│ ⚡ What's on your mind?                    │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐       │
│ │Pizza │ │Biryani│ │Dosa  │ │Rolls │       │
│ └──────┘ └──────┘ └──────┘ └──────┘       │
├─────────────────────────────────────────────┤
│ ⭐ Top Restaurants                          │
│ ┌─────────────────────────────────────────┐ │
│ │ [IMG] Biryani Blues         ⭐ 4.2      │ │
│ │       Biryani, North Indian             │ │
│ │       🕐 25-30 min  💰 ₹300 for two    │ │
│ │       [20% OFF up to ₹100]              │ │
│ └─────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────┐ │
│ │ [IMG] McDonald's            ⭐ 4.0      │ │
│ │       Burgers, Fast Food                │ │
│ │       🕐 15-20 min  💰 ₹250 for two    │ │
│ └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
┌─────────────────────────────────────────────┐
│ 🛒 2 items  •  ₹350          [View Cart →] │
└─────────────────────────────────────────────┘
```

### 5.3 Search Screen

```
┌─────────────────────────────────────────────┐
│ ←  🔍 [biryani                    ]  ✕ 🎤  │
├─────────────────────────────────────────────┤
│ Recent                                     │
│  🕐 biryani                          ✕     │
│  🕐 amul milk                        ✕     │
│  🕐 bread                            ✕     │
├─────────────────────────────────────────────┤
│ Trending 🔥                                │
│  [ pizza ] [ burger ] [ dosa ] [ pasta ]   │
│  [ biryani ] [ chai ] [ noodles ]          │
├─────────────────────────────────────────────┤
│ Top Brands                                  │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐       │
│ │ Amul │ │ Nestle│ │Britan│ │ Parle│       │
│ └──────┘ └──────┘ └──────┘ └──────┘       │
├─────────────────────────────────────────────┤
│ Results for "biryani"                      │
│ ┌─────────┐ ┌─────────┐ ┌─────────┐       │
│ │Biryani  │ │Chicken  │ │Veg      │       │
│ │Blues    │ │Biryani  │ │Biryani  │       │
│ │⭐ 4.2   │ │⭐ 4.1   │ │⭐ 4.0   │       │
│ └─────────┘ └─────────┘ └─────────┘       │
└─────────────────────────────────────────────┘
```

### 5.4 Cart Bottom Sheet

```
┌─────────────────────────────────────────────┐
│              ─── (handle)                   │
│  Your Cart (3 items)                    ✕   │
├─────────────────────────────────────────────┤
│ Amul Butter 250g          [-] 1 [+]   ₹45  │
│ Bread Std 400g            [-] 2 [+]   ₹40  │
│ Eggs 6-pack               [-] 1 [+]   ₹55  │
├─────────────────────────────────────────────┤
│ Item Total                       ₹140      │
│ Delivery Fee                      ₹25      │
│ Handling Fee                       ₹5      │
│ ─────────────────────────────────────────  │
│ Grand Total                      ₹170      │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │     [Proceed to Checkout →]             │ │
│ └─────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
```

### 5.5 Checkout Flow

**Step 1: Address**
```
┌─────────────────────────────────────────────┐
│ ←  Checkout                        Step 1/4 │
├─────────────────────────────────────────────┤
│ Delivery Address                            │
│ ┌─────────────────────────────────────────┐ │
│ │ 📍 Home - Sector 29, Gurgaon     [✏️]  │ │
│ └─────────────────────────────────────────┘ │
│ [+ Add new address]                         │
├─────────────────────────────────────────────┤
│ Delivery Instructions                       │
│ [Ring the bell, leave at door...]           │
├─────────────────────────────────────────────┤
│              [Continue →]                   │
└─────────────────────────────────────────────┘
```

**Step 2: Offers**
```
┌─────────────────────────────────────────────┐
│ ←  Checkout                        Step 2/4 │
├─────────────────────────────────────────────┤
│ Apply Offer                                 │
│ ┌─────────────────────────────────────────┐ │
│ │ [ Enter coupon code        ] [Apply]    │ │
│ └─────────────────────────────────────────┘ │
│ Available Offers:                           │
│ ┌─────────────────────────────────────────┐ │
│ │ 🏷️ FLAT50 - ₹50 off on ₹200+          │ │
│ └─────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────┐ │
│ │ 🏷️ FIRST100 - ₹100 off first order    │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│              [Continue →]                   │
└─────────────────────────────────────────────┘
```

**Step 3: Payment**
```
┌─────────────────────────────────────────────┐
│ ←  Checkout                        Step 3/4 │
├─────────────────────────────────────────────┤
│ Payment Method                              │
│ ┌─────────────────────────────────────────┐ │
│ │ 💳 UPI                                 │ │
│ └─────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────┐ │
│ │ 💳 Credit/Debit Card                   │ │
│ └─────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────┐ │
│ │ 💵 Cash on Delivery                    │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│              [Pay ₹170 →]                   │
└─────────────────────────────────────────────┘
```

**Step 4: Confirmation**
```
┌─────────────────────────────────────────────┐
│                                             │
│              ✅ Order Placed!               │
│                                             │
│         Your order #1234 is confirmed       │
│         Estimated delivery: 25-30 min       │
│                                             │
│         [Track Order →]                     │
│                                             │
└─────────────────────────────────────────────┘
```

### 5.6 Order Tracking

```
┌─────────────────────────────────────────────┐
│ ←  Order #1234                    📞 Help  │
├─────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────┐ │
│ │  🕐 Arriving in 12 min                 │ │
│ │  ████████████░░░░░░░░░░ 60%            │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ Order Status                                │
│  ✅ Order Placed          10:30 AM          │
│  ✅ Preparing             10:32 AM          │
│  ✅ Picked Up             10:45 AM          │
│  🔄 On the Way            10:47 AM          │
│  ⬜ Delivered                            │
├─────────────────────────────────────────────┤
│ Delivery Partner                            │
│ ┌─────────────────────────────────────────┐ │
│ │ 👤 Rahul K.              ⭐ 4.8         │ │
│ │ 🏍️ on the way                          │ │
│ │    [Call] [Message]                     │ │
│ └─────────────────────────────────────────┘ │
├─────────────────────────────────────────────┤
│ Items Ordered                               │
│ Amul Butter 250g                 ₹45       │
│ Bread Std 400g × 2               ₹40       │
│ Eggs 6-pack                      ₹55       │
│ ─────────────────────────────────────────  │
│ Total Paid                        ₹170     │
└─────────────────────────────────────────────┘
```

---

## 6. Responsive Breakpoints

| Breakpoint | Width | Layout |
|------------|-------|--------|
| Mobile | < 640px | Single column, bottom nav, full-width cards |
| Tablet | 640-1024px | 2-column grid, side nav collapsible |
| Desktop | > 1024px | 3-column grid, persistent side nav |

### Mobile (< 640px)
- Full-width cards
- Bottom tab bar
- Bottom sheet for cart
- Swipe gestures active

### Tablet (640-1024px)
- 2-column product grid
- Collapsible side navigation
- Cart as side panel
- Modal overlays for sheets

### Desktop (> 1024px)
- 3-column product grid
- Persistent side navigation
- Cart as right panel (280px)
- No bottom sheet — inline panels

---

## 7. Accessibility

### Keyboard Navigation
- Tab order: Location → Switcher → Search → Content → Cart → Nav
- Focus visible: 2px accent ring, 2px offset
- Escape: close modals, sheets, search
- Enter: activate buttons, links
- Arrow keys: navigate within components

### Screen Reader
- Semantic HTML: nav, main, aside, article
- ARIA labels on interactive elements
- Live regions for dynamic content (cart updates)
- Skip link to main content

### Color Contrast
- WCAG AA minimum (4.5:1 text, 3:1 large text)
- Focus indicators meet 3:1 minimum
- Status colors verified against both light/dark

### Motion
- Respect `prefers-reduced-motion`
- Disable animations when reduced
- Fallback to opacity transitions

---

## 8. Performance Targets

| Metric | Target | Current |
|--------|--------|---------|
| First Contentful Paint | < 1.5s | - |
| Largest Contentful Paint | < 2.5s | - |
| Cumulative Layout Shift | < 0.1 | - |
| Time to Interactive | < 3.0s | - |
| Search latency | < 200ms | - |
| Cart update | < 100ms | - |

### Optimization Strategies
- Lazy load images below fold
- Virtual scroll for long lists
- Debounce search input (300ms)
- Cache recent searches locally
- Preload critical CSS
- Bundle split by route

---

## 9. File Structure

```
apps/buyer-web/src/
├── tokens/
│   ├── colors.css
│   ├── typography.css
│   ├── spacing.css
│   └── animations.css
├── components/
│   ├── location-bar.ts
│   ├── service-switcher.ts
│   ├── search-bar.ts
│   ├── search-screen.ts
│   ├── restaurant-card.ts
│   ├── product-card.ts
│   ├── category-rail.ts
│   ├── cart-bar.ts
│   ├── cart-sheet.ts
│   ├── quantity-stepper.ts
│   ├── offer-badge.ts
│   └── rating.ts
├── screens/
│   ├── home.ts
│   ├── search.ts
│   ├── checkout.ts
│   ├── order-tracking.ts
│   └── profile.ts
├── animations/
│   ├── fly-to-cart.ts
│   ├── skeleton.ts
│   └── transitions.ts
├── style.css
└── main.ts

apps/buyer-app/src/
├── components/
│   ├── LocationBar.ts
│   ├── ServiceSwitcher.ts
│   ├── SearchBar.ts
│   ├── RestaurantCard.ts
│   ├── ProductCard.ts
│   ├── CategoryRail.ts
│   ├── CartBar.ts
│   ├── CartSheet.ts
│   ├── QuantityStepper.ts
│   ├── OfferBadge.ts
│   └── Rating.ts
├── screens/
│   ├── HomeScreen.ts
│   ├── SearchScreen.ts
│   ├── CheckoutScreen.ts
│   ├── OrderTrackingScreen.ts
│   └── ProfileScreen.ts
├── animations/
│   ├── flyToCart.ts
│   ├── skeleton.ts
│   └── transitions.ts
└── index.ts
```

---

## 10. Implementation Priority

### Phase 1 — Foundation (Week 1-2)
1. Design token system (colors, typography, spacing)
2. Layout components (container, grid, nav)
3. Location bar
4. Service switcher
5. Search bar

### Phase 2 — Core Components (Week 3-4)
1. Restaurant card
2. Product card
3. Category rail
4. Cart bar (sticky)
5. Quantity stepper

### Phase 3 — Screens (Week 5-6)
1. Home screen (grocery mode)
2. Home screen (food mode)
3. Search screen
4. Cart bottom sheet
5. Checkout flow

### Phase 4 — Polish (Week 7-8)
1. Animations (fly-to-cart, transitions)
2. Skeleton loading
3. Order tracking
4. Responsive optimization
5. Accessibility audit

---

## 11. Success Metrics

| Metric | Target | How to Measure |
|--------|--------|----------------|
| Add-to-cart rate | +30% | Analytics events |
| Search usage | +50% | Search impressions |
| Cart abandonment | -20% | Checkout funnel |
| Time to first add | < 30s | Session analytics |
| Repeat purchase | +25% | Cohort analysis |
| NPS score | > 50 | User surveys |

---

**ArchitectUX Agent:** Faltu UX System
**Status:** Ready for implementation
**Next Steps:** Begin Phase 1 — Design token system
