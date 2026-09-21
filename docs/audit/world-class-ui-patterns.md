# World-Class UI/UX Patterns: Food Delivery & Q-Commerce

**Status:** Reference
**Last updated:** 2026-09-12
**Source:** Competitive analysis of 8 leading platforms — Swiggy, Zepto, Blinkit, Instamart, DoorDash, Uber Eats, Zomato, Getir

---

## Executive Summary

This document captures observable UI/UX patterns from the world's top food delivery and quick commerce platforms. Each pattern is mapped to a specific recommendation for Faltu's buyer web. Focus: what makes these apps feel **premium** and **fast**.

---

## 1. Header & Navigation Patterns

### Swiggy
- **Location-first header:** Address/delivery location is the topmost element, tappable to change
- **Search bar:** Large, centered, with AI-powered smart prompts ("High-protein breakfast", "Late-night snacks") before typing
- **Sticky header:** Sticks on scroll; collapses to a thin bar showing location + search + cart icon
- **Cart icon:** Right-aligned in header, shows item count badge (pill-shaped, orange background)
- **Bottom nav (mobile):** Food | Instamart | Dineout | Genie | Profile — modular verticals each with mini-experiences

### Blinkit
- **Location + delivery ETA bar:** Top of screen shows address and "Delivered in 10 minutes" prominently — reinforces core value prop
- **Time-based UI shifts:** Dark theme at night, rain-themed UI during weather events — subtle but builds brand personality
- **Search bar:** Full-width, centered below location bar, placeholder text rotates based on time/context
- **Cart:** Top-right with item count; clicking opens full-screen cart overlay
- **Bottom nav:** Home | Categories | Offers | Orders | Account

### Zepto
- **Minimalist header:** Clean, white background. Location selector left, cart right
- **Search:** Full-width, prominent placement below header
- **Category chips:** Horizontal scrollable row below search for quick category jump
- **Cart badge:** Small red pill with count, always visible

### DoorDash (Desktop)
- **Sticky header with location:** Address input prominent, delivery/pickup toggle
- **Search bar:** Large, with autocomplete and category suggestions
- **Navigation tabs:** Delivery | Pickup | Dining — horizontal tabs below header
- **Cart:** Floating button or sidebar depending on viewport

### Uber Eats
- **Location + time selector:** Address and delivery time side-by-side in header
- **Category pills:** Horizontal scroll below header — Breakfast, Lunch, Dinner, etc.
- **Search:** Persistent at top, with predictive text
- **Cart:** Bottom-right floating badge on mobile, top-right on desktop

### Zomato
- **Full-bleed hero:** App-download focused landing page with full-screen imagery
- **Navigation:** On actual restaurant pages — location + search + profile
- **Bottom nav (mobile):** Home | Dining Out | Pro | Clubs | Live

### Getir
- **Purple brand bar:** Distinctive dark purple header with location
- **Category grid:** 2x4 or 3x3 icon grid on homepage for instant category access
- **Search:** Below category grid, with recent searches

---

## 2. Product Card Layout

### The Standard Pattern (All platforms)
```
┌─────────────────┐
│  [Product Image] │  ← 1:1 or 4:3 aspect ratio
│                  │
├─────────────────┤
│ Brand Name       │  ← small, gray text
│ Product Name     │  ← bold, 1-2 lines, clamped
│ Weight/Size      │  ← small, muted
│                  │
│ ₹89  ₹99  -10% │  ← price, original price (strikethrough), discount badge
│                  │
│    [+ ADD]       │  ← CTA button (Blinkit: yellow, Swiggy: orange)
└─────────────────┘
```

### Blinkit Product Card
- **Image:** Square aspect ratio, clean white background, product-only
- **Brand name:** Small gray text above product name
- **Product name:** Bold, 2-line clamp
- **Price line:** Current price (bold), original price (strikethrough), discount percentage (green/red)
- **ADD button:** Bold yellow with dark text, high contrast. Transforms to quantity stepper (+/- controls) after adding
- **Key insight:** The ADD→quantity transition is instant — no modal, no cart redirect

### Zepto Product Card
- **Ultra-minimalist:** White background, generous whitespace
- **Image:** Slightly smaller, clean product photography
- **Price hierarchy:** Sale price larger, original price smaller with strikethrough
- **CTA:** Red "ADD" button, consistent with brand color
- **Product detail pop-up:** Tapping product opens a modal overlay, not a new page — supports exploratory browsing (user stays in grid context)

### Swiggy Instamart Card
- **Horizontal card option:** For featured/promoted items — image left, info right
- **Discount badge:** Green pill with percentage off
- **Delivery time:** "10 Mins" badge on card itself
- **Veg/Non-veg indicator:** Small green/red dot icon

### DoorDash Restaurant Card
- **Wide image:** 16:9 aspect ratio, covers full card width
- **Overlay info:** Restaurant name, rating (star icon), delivery time, delivery fee — overlaid on image bottom
- **Promotional badge:** "20% off" or "Free delivery" pill on image
- **Below image:** Cuisine tags, price level ($$, $$$)

### Uber Eats Card
- **Image-heavy:** Large product/restaurant photo, minimal text
- **Rating:** Star + numeric rating prominently displayed
- **Delivery metadata:** Time + fee in a single line below image
- **Offer badge:** Top-left corner, colored pill

---

## 3. Cart UX

### Slide-Over Panel (Most Common)
- **Swiggy/Instamart:** Full-height slide-over from right, 80% width on mobile, shows item list, quantity controls, subtotal, checkout CTA
- **Zepto:** Similar slide-over, with progress bar toward minimum order value
- **Blinkit:** Full-screen cart on mobile, sidebar on desktop

### Floating Cart Bar
- **Used by:** Uber Eats, DoorDash (mobile web)
- **Pattern:** Fixed bottom bar showing item count + subtotal + "View Cart" button
- **Key detail:** Bar slides up when items are added, providing immediate feedback
- **On desktop:** Typically becomes a sidebar

### Cart UX Best Practices Observed
1. **Immediate feedback:** Adding an item triggers a micro-animation (item flies to cart icon, badge increments)
2. **Quantity controls:** Inline +/- stepper, no page reload
3. **Remove item:** Swipe-to-delete on mobile, trash icon on desktop
4. **Subtotal always visible:** Running total shown in cart bar or header
5. **Free delivery threshold:** Progress bar showing how much more to add for free delivery (Zepto, Blinkit)
6. **Checkout CTA:** Full-width button, high-contrast color, fixed at bottom of cart

### Empty Cart States
- **Blinkit:** Illustration + "Your cart is empty" + "Browse categories" CTA
- **Zepto:** Minimal — empty cart icon + "Start adding items" + recently viewed products
- **Swiggy:** Shows "Reorder from past orders" and personalized suggestions in empty cart

---

## 4. Category & Filter Navigation

### Category Patterns

**Horizontal Scroll Row (Most Common)**
- Swiggy, Uber Eats, DoorDash: Horizontal pill/chip row below search
- Icons + text labels, tappable to filter
- Scrollable with snap points

**Sidebar Category Grid**
- Blinkit: Left sidebar on desktop, full-screen grid on mobile
- 2x4 or 3x3 grid of category icons
- Each icon is a rounded rectangle with illustration

**Mega Category Menu**
- DoorDash (desktop): Hover/click reveals mega dropdown with subcategories
- Organized in columns by cuisine type or food category

### Filter Patterns

**Horizontal Filter Bar**
- Sort + Filter chips in a sticky bar below search
- Active filters shown as removable chips
- Quick toggles: Veg Only, Offers, Rating 4+

**Filter Drawer/Panel**
- Full-screen overlay with checkboxes, sliders, toggles
- Applied filters shown as count badge on filter icon
- "Clear all" option always available

**Sort Options**
- Dropdown or bottom sheet: Relevance, Rating, Delivery Time, Price (Low-High, High-Low)
- Default: Relevance

---

## 5. Empty States & Loading Skeletons

### Skeleton Loading
- **All platforms use skeleton screens** instead of spinners
- Card-shaped gray placeholders that match final layout
- Shimmer animation (subtle pulse or wave effect)
- **Blinkit/Zepto:** Skeleton cards have exact dimensions of real product cards
- **DoorDash:** Restaurant cards skeleton with image placeholder + text lines

### Empty States
- **Empty cart:** Illustration + message + CTA button (most common)
- **No search results:** "No results for '[query]'" + suggestion to try different keywords + popular categories
- **No restaurants nearby:** Map view + "We'll be there soon" + notification signup
- **Empty orders:** "No orders yet" + "Browse restaurants" CTA

### Loading States
- **Pull-to-refresh:** All mobile apps support native pull-to-refresh
- **Infinite scroll:** Products/restaurants load progressively as user scrolls
- **Skeleton → content transition:** Fade-in or slide-up animation as content loads

---

## 6. Mobile Bottom Navigation

### Standard 5-Tab Pattern
```
┌─────┬─────┬─────┬─────┬─────┐
│ 🏠  │ 🔍  │ 📦  │ ❤️  │ 👤  │
│Home │Cate │Cart │Offer│Profi│
└─────┴─────┴─────┴─────┴─────┘
```

### Platform-Specific Variations

| Platform | Tab 1 | Tab 2 | Tab 3 | Tab 4 | Tab 5 |
|----------|-------|-------|-------|-------|-------|
| Swiggy | Food | Instamart | Dineout | Genie | Profile |
| Blinkit | Home | Categories | Offers | Orders | Account |
| Zepto | Home | Categories | Cart | Orders | Account |
| DoorDash | Home | Browse | Grocery | Orders | Account |
| Uber Eats | Delivery | Pickup | Browse | Cart | Account |
| Zomato | Home | Dining Out | Pro | Clubs | Live |

### Key Observations
- **Cart gets its own tab** on grocery platforms (Zepto, Getir) — not on food delivery
- **"Orders" tab** always accessible for reorder/track
- **Active tab indicator:** Filled icon + label color change (not underline)
- **Cart tab badge:** Red/orange pill with item count
- **On desktop:** Horizontal top nav replaces bottom nav, typically: Logo | Search | Categories | Offers | Cart | Login/Profile

---

## 7. Color Scheme & Visual Hierarchy

### Brand Colors

| Platform | Primary | Secondary | Accent | Background |
|----------|---------|-----------|--------|------------|
| Swiggy | #FC8019 (orange) | White | Dark gray | White |
| Blinkit | #F9C846 (yellow) | Black | White | White |
| Zepto | #E8192C (red) | White | Dark gray | White |
| Instamart | #FC8019 (orange, Swiggy) | White | Green (#0C831F) | White |
| DoorDash | #FF3008 (red) | White | Dark gray | White |
| Uber Eats | #06C167 (green) | Black | White | White |
| Zomato | #E23744 (red) | White | Dark gray | White |
| Getir | #5D3EBC (purple) | White | Yellow | White |

### Visual Hierarchy Patterns
1. **Brand color for CTAs only** — buttons, badges, active states
2. **Black/dark gray for text** — titles, prices
3. **Gray for secondary info** — delivery time, ratings, descriptions
4. **Green for discounts/savings** — percentage off, "You saved ₹X"
5. **Red/orange for urgency** — delivery ETA, cart badges, offers
6. **White/light backgrounds** — cards, content areas
7. **Subtle shadows** — elevation for cards, floating elements
8. **Generous whitespace** — especially Zepto, Uber Eats — premium feel

---

## 8. Unique Interaction Patterns

### Pull-to-Refresh
- Native browser/app pull-to-refresh supported everywhere
- Custom animation with brand logo during refresh

### Swipe Gestures
- **Product cards:** Swipe left/right on horizontal carousels
- **Cart items:** Swipe left to delete (iOS-style)
- **Category chips:** Horizontal scroll with snap points
- **Restaurant lists:** Swipe for quick actions (favorite, reorder)

### Add-to-Cart Micro-Interactions
- **Blinkit:** Button morphs from "ADD" to quantity stepper (+/-) — no modal
- **Zepto:** Product detail overlay slides up from bottom (bottom sheet)
- **Swiggy:** Item "flies" to cart icon with animation
- **DoorDash:** Badge count bounces/pulses on add

### Search Interactions
- **Autocomplete:** All platforms show suggestions as you type
- **Recent searches:** Shown below search input
- **Popular/trending:** "Trending near you" suggestions
- **Voice search:** Swiggy, DoorDash support mic icon
- **Category shortcuts:** Search bar shows food category icons below

### Time/Context-Aware UI
- **Blinkit:** Dark theme at night, rain-themed during weather events
- **Swiggy:** "Late-night snacks" vs "Breakfast" suggestions based on time
- **DoorDash:** "Good evening! What are you craving?" greeting changes

---

## 9. Desktop vs Mobile Layout Differences

### Mobile-First (All Platforms)
- **Bottom navigation** replaces top nav
- **Full-width cards** — single column or 2-column grid
- **Pull-to-refresh** — native gesture
- **Bottom sheets** for modals, filters, options
- **Sticky cart bar** at bottom
- **Swipe gestures** for horizontal scrolling
- **Push notifications** for order updates

### Desktop Adaptations
- **Top navigation bar** with logo, search, categories, cart, profile
- **Sidebar cart** — slides in from right (DoorDash, Uber Eats)
- **Multi-column grid** — 3-4 product cards per row
- **Hover states** — card elevation, quick-view, add-to-cart on hover
- **Mega menus** for category navigation
- **No bottom nav** — replaced by top nav
- **Larger search bar** — often with autocomplete dropdown
- **Map integration** — DoorDash, Uber Eats show nearby restaurants on map

### Key Desktop Patterns
- **DoorDash:** Left sidebar cart that persists while browsing
- **Uber Eats:** Map view option alongside list view
- **Blinkit:** Full-width category grid, then product grid
- **Swiggy:** Horizontal scroll carousels for "Best in [category]"

---

## 10. Specific Recommendations for Faltu Buyer Web

### Priority 1: Core Shopping Experience

| Pattern | Source | Faltu Implementation |
|---------|--------|---------------------|
| Sticky header with location + search | All | `<header>` with `position: sticky`, location pill, search input, cart icon |
| Product card with ADD→stepper | Blinkit | Card component: image, brand, name, price, ADD button that morphs to +/- stepper |
| Skeleton loading for product grids | All | Pulse animation placeholders matching card dimensions |
| Floating cart bar on mobile | Uber Eats, DoorDash | Fixed bottom bar: item count + subtotal + "View Cart" button |
| Slide-over cart panel | All | Right-side panel (desktop), bottom sheet (mobile) |

### Priority 2: Navigation & Discovery

| Pattern | Source | Faltu Implementation |
|---------|--------|---------------------|
| Horizontal category chips | Swiggy, Uber Eats | Scrollable row below search, icons + labels, snap scroll |
| Time-based greeting/personalization | Swiggy, Blinkit | Dynamic hero text based on time of day |
| Search with autocomplete + recent | All | Debounced input, recent searches, trending suggestions |
| 5-tab mobile bottom nav | All standard | Home | Categories | Cart | Orders | Profile |

### Priority 3: Premium Feel

| Pattern | Source | Faltu Implementation |
|---------|--------|---------------------|
| Add-to-cart micro-animation | Swiggy | CSS animation: item flies to cart icon on add |
| Delivery ETA on product card | Blinkit | Show "Delivered in X mins" badge on cards |
| Free delivery progress bar | Zepto | Cart shows "Add ₹X more for free delivery" |
| Context-aware empty states | All | Empty cart shows reorder suggestions + browse CTA |
| Subtle shadows + whitespace | Zepto, Uber Eats | Cards with `box-shadow`, generous `padding`/`margin` |

### Priority 4: Responsive Design

| Pattern | Source | Faltu Implementation |
|---------|--------|---------------------|
| Mobile-first CSS | All | Base styles for mobile, `@media (min-width)` for desktop |
| Desktop: sidebar cart | DoorDash | Cart slides in from right, persists while browsing |
| Desktop: 3-4 column product grid | All | `grid-template-columns: repeat(auto-fill, minmax(220px, 1fr))` |
| Mobile: full-width cards, 2-col grid | All | `grid-template-columns: repeat(2, 1fr)` on mobile |
| Hover states on desktop cards | All | Elevation + quick-add overlay on hover |

### Priority 5: Loading & Error States

| Pattern | Source | Faltu Implementation |
|---------|--------|---------------------|
| Skeleton screens | All | SkeletonCard component with shimmer animation |
| Pull-to-refresh | All | Native `pull-to-refresh` or custom implementation |
| Infinite scroll | All | IntersectionObserver-based lazy loading |
| Empty state illustrations | All | SVG illustrations + message + CTA for each empty state |
| Error boundary with retry | All | Catch errors, show friendly message + "Retry" button |

---

## 11. What Makes These Apps Feel "Premium"

1. **Speed perception:** Skeleton screens make loading feel instant. No spinners.
2. **Micro-interactions:** Every tap has feedback — button morphs, badge bounces, panel slides.
3. **Whitespace:** Generous spacing between elements (Zepto, Uber Eats especially).
4. **Consistent typography:** Max 2 font weights, clear hierarchy (title > body > caption).
5. **Color restraint:** Brand color only for CTAs, rest is neutral.
6. **Image quality:** High-res, consistent aspect ratios, clean backgrounds.
7. **No loading spinners:** Skeleton screens everywhere.
8. **Instant add-to-cart:** No redirect, no modal — button transforms in place.
9. **Location awareness:** ETA and availability personalized to user's location immediately.
10. **Progressive disclosure:** Show summary first, details on tap. Don't overwhelm.

---

## 12. Anti-Patterns to Avoid

Based on user complaints from these platforms:

- **Hidden fees revealed at checkout** (Blinkit, Zepto) — always show total cost early
- **Forced login before browsing** (some platforms) — allow guest browsing
- **Cluttered homepage** (Blinkit) — too many banners, categories, offers at once
- **Over-promotion** (Swiggy) — offer-heavy homepage reduces product discoverability
- **Hard-to-cancel subscriptions** — clear cancellation flow
- **Default opt-ins** (bag charges, tips) — let users choose, don't default
- **Slow search** — autocomplete must be <200ms perceived latency
- **No offline/error handling** — graceful degradation when network fails

---

## Appendix: Platform Quick Reference

| Platform | Type | Est. Delivery | Key Differentiator |
|----------|------|---------------|-------------------|
| Swiggy | Food + Grocery | 30-40 min (food), 10 min (Instamart) | Multi-vertical super-app |
| Blinkit | Grocery/Q-Commerce | 10 min | Speed, yellow branding, dark stores |
| Zepto | Grocery/Q-Commerce | 10 min | Ultra-minimalist UI, highest app rating (4.7) |
| Instamart | Grocery | 10-15 min | Swiggy ecosystem, piggybacks on food app |
| DoorDash | Food delivery | 30-45 min | Best desktop UX, sidebar cart pattern |
| Uber Eats | Food + Grocery | 30-60 min | Global scale, map integration |
| Zomato | Food + Dining | 30-45 min | Dining discovery, Gold loyalty program |
| Getir | Grocery/Q-Commerce | 10-20 min | Purple branding, pioneer of quick commerce |
