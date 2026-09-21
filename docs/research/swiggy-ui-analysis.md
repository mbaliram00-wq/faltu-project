# Swiggy Web UI Research — Deep Analysis

**Date:** September 2026
**Sources:** Web scraping, design system documentation (Obvious.in), product teardowns, brand asset databases, 60fps.design animation catalog, clone repositories, and UX case studies.

---

## 1. Homepage Layout

### Structure (top to bottom)

| Section | Description |
|---------|-------------|
| **Header** | Swiggy logo (left), location bar with dropdown (center-left), search bar (center), sign-in/help (right). On mobile: hamburger menu, location, cart icon. |
| **Service Mode Tabs** | Horizontal tab bar below header: **Food**, **Instamart**, **Dineout**, **Scenes**, **Giftables** (web). Mobile also shows **Genie**, **Swiggy One**. Active tab underlined in orange. |
| **Promo Carousel** | Full-width auto-rotating banner carousel (3-5 slides). Gamified promotions (e.g., "Rewards Carnival"), seasonal offers, Swiggy One upsells. Dot indicators at bottom. |
| **Category Grid ("What's on your mind?")** | Horizontal scrollable row of circular/rounded icons. Cuisine types (Biryani, Pizza, Burger, etc.) and dietary filters (Veg Only, Healthy). Each icon has label below. 8-12 visible on desktop, swipeable on mobile. |
| **Service Quick Links** | Row of 6 small icons: Reorder, 99 Store, EatRight, Swiggy Care, etc. Same visual weight — a known UX weakness (reorder should be elevated). |
| **Restaurant Cards Grid** | 2-column grid on desktop, single column on mobile. Each card: restaurant image (top), restaurant name, rating badge, delivery time, cuisines, distance, promo offers. Cards have 8px border-radius. |
| **Offer Banners** | Interspersed between restaurant rows. Full-width promotional cards for bank offers, Swiggy One deals. |
| **Footer** | Company info, download app CTAs, city links, social media. Minimal on web; more extensive on mobile. |

### Key Observations
- Homepage is **promotion-first, retrieval-last** — past orders are not surfaced above the fold
- Reorder icon exists but has same visual weight as "99 Store" and "EatRight"
- Category tabs control which content section loads below (server-driven UI)
- Personalized content loads based on location + order history

---

## 2. Color Palette

### Primary Brand Colors

| Color | Hex | RGB | Usage |
|-------|-----|-----|-------|
| **Swiggy Orange (Primary)** | `#FC8019` | (252, 128, 25) | Logo, CTAs, primary buttons, active states, highlights |
| **International Orange (alt)** | `#FF5200` | (255, 82, 0) | Alternate brand reference (slightly different hue) |
| **FE5005 Orange** | `#FE5005` | (254, 80, 5) | Some brand assets use this variant |
| **Black** | `#000000` | (0, 0, 0) | Primary text, headers |
| **White** | `#FFFFFF` | (255, 255, 255) | Backgrounds, card surfaces |

### Semantic/UI Colors

| Color | Hex | Usage |
|-------|-----|-------|
| **Green (Veg)** | `#0F8A0F` | Veg food indicator, positive ratings |
| **Red (Non-Veg)** | `#E23744` | Non-veg indicator |
| **Rating Green** | `#48C479` | Restaurant rating badges |
| **Text Primary** | `#1B1B1B` | Headings, restaurant names |
| **Text Secondary** | `#93959F` | Subtitles, cuisines, metadata |
| **Text Tertiary** | `#A0A0A0` | Placeholder text, tertiary info |
| **Background** | `#F2F2F2` | Page background |
| **Card White** | `#FFFFFF` | Card surfaces |
| **Border/Light Gray** | `#E8E8E8` | Dividers, borders |
| **Orange Gradient** | `#FF5200 → #FC8019` | Gradient backgrounds for promos |

### Color Distribution (from brandfetch logo analysis)
- Orange: dominant accent
- Black: text and iconography
- White: backgrounds and spacing

---

## 3. Typography

### Font Family
Swiggy uses a **system font stack** on web:
```css
font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
```

On mobile (native), they use platform-specific fonts (San Francisco on iOS, Roboto on Android).

### Type Scale (estimated from production)

| Element | Size | Weight | Line Height | Color |
|---------|------|--------|-------------|-------|
| H1 (Page Title) | 28-32px | 700 (Bold) | 1.2 | `#1B1B1B` |
| H2 (Section Title) | 20-24px | 700 (Bold) | 1.3 | `#1B1B1B` |
| H3 (Card Title) | 16-18px | 600 (SemiBold) | 1.3 | `#1B1B1B` |
| Body | 14-16px | 400 (Regular) | 1.5 | `#1B1B1B` |
| Subtitle | 12-14px | 400 (Regular) | 1.4 | `#93959F` |
| Caption/Small | 10-12px | 400 (Regular) | 1.3 | `#93959F` |
| Button Text | 14-16px | 600 (SemiBold) | 1.0 | `#FFFFFF` (on orange) |
| Badge Text | 12-14px | 700 (Bold) | 1.0 | Varies |
| Price | 16-18px | 700 (Bold) | 1.2 | `#1B1B1B` |
| Price Strike | 12-14px | 400 (Regular) | 1.2 | `#93959F` (strikethrough) |

### Design System (Obvious.in built ~200 components)
- Components built for iOS, Android, and Web simultaneously
- Design tokens for color themes (new products = one line of code to change theme)
- Reduced UI development time by 36%
- QA sessions reduced by 40%

---

## 4. Component Patterns

### Cards

**Restaurant Card:**
- Border-radius: 8px
- Box-shadow: `0 1px 6px rgba(0,0,0,0.1)`
- Image: top, 160-180px height, object-fit cover
- Content padding: 12-16px
- Rating badge: green pill, white text, positioned top-left on image
- Delivery time: small pill, positioned top-right
- Hover: slight shadow increase, cursor pointer

**Item Card (Menu):**
- Horizontal layout: image left (60-80px square, 8px radius), details right
- Veg/Non-veg indicator: small square icon with colored dot
- Add button: outlined or filled, positioned bottom-right

**Promo/offer Card:**
- Full-width, 8px border-radius
- Background: gradient or solid orange
- White text overlay
- Auto-rotating in carousel

### Buttons

| Type | Style |
|------|-------|
| **Primary (CTA)** | Background: `#FC8019`, text: white, border-radius: 8-12px, padding: 10-14px 24px, font-weight: 600 |
| **Secondary** | Border: 1px solid `#FC8019`, text: `#FC8019`, background: transparent |
| **Ghost** | No border, text: `#FC8019`, background: transparent |
| **Disabled** | Background: `#E8E8E8`, text: `#A0A0A0` |
| **Add to Cart** | Green (`#0F8A0F`) or orange, white text, pill-shaped |
| **Icon Button** | 36-40px square, centered icon, ghost or filled |

### Input Fields

- Border: 1px solid `#E8E8E8`
- Border-radius: 8-12px
- Padding: 10-12px 14px
- Font-size: 14-16px
- Focus state: border-color changes to `#FC8019`, subtle shadow
- Placeholder color: `#A0A0A0`
- Search bar: full-width with search icon (left), clear icon (right)

### Modals / Bottom Sheets

**Bottom Sheet (primary overlay pattern):**
- Slides up from bottom, rounded top corners (16-20px)
- Drag handle: small gray bar at top (40px wide, 4px height, centered)
- Backdrop: semi-transparent black overlay
- Used for: item customization, address selection, coupon application, reorder confirmation
- Content scrollable within sheet
- Max height: ~80vh

**Modal (less common):**
- Centered on screen
- Used for: confirmations, alerts, critical actions
- Backdrop: semi-transparent overlay
- Close: X button top-right or tap outside

### Shimmer/Skeleton Loading
- Gray shimmer animation on placeholders
- Used for restaurant cards, menu items while loading
- Animation: linear gradient sweep left-to-right

---

## 5. Navigation

### Desktop Header
```
[Logo] [Location ▼] [Search bar...............] [Sign In] [Help] [Cart(0)]
```

### Mobile Header
```
[☰] [Location ▼] [Cart(0)]
```

### Bottom Navigation (Mobile)
```
[Food] [Instamart] [Dineout] [Scenes] [Profile]
```
- Active tab: orange color + filled icon
- Inactive: gray outline icon
- Badge on cart icon shows item count

### Breadcrumbs
- Minimal use: `Home > Restaurant Name` on restaurant pages
- Back button (← arrow) on sub-pages
- No deep breadcrumb trails

### Back Navigation
- Web: browser back + on-page back arrow (top-left)
- Mobile: Android system back + swipe-right gesture
- iOS: edge swipe + back arrow

---

## 6. Search UX

### Search Bar Design
- Full-width input with magnifying glass icon (left)
- Clear/X button (right, appears when text entered)
- Placeholder: "Search for restaurant or food"
- On focus: expands, shows recent searches

### Autocomplete
- Real-time suggestions as user types
- Categorized results: Dishes, Restaurants, Cuisines
- Each result: icon + name + subtitle (restaurant name, rating, ETA)
- Dish results show: dish name, restaurant name, price, rating

### Filters & Sorting
- Available on restaurant listing pages
- Filters: Veg Only, Rating 4.0+, Pure Veg, Cost (Low to High / High to Low)
- Sort: Relevance, Rating, Delivery Time, Cost
- Filter chips: horizontal scroll, toggle style
- Active filters: filled orange, inactive: outlined

---

## 7. Restaurant Page

### Layout
```
[Back] [Restaurant Name] [♥] [Search]
[Image Banner]
[Rating] [Delivery Time] [Cost for Two] [Info Icons]
[Offers Section]
[Menu Categories Tab Bar - sticky]
[Category: Starters]
  [Item Card] [Item Card] ...
[Category: Main Course]
  [Item Card] ...
```

### Category Navigation
- Sticky horizontal tab bar below restaurant info
- Scrollable category names
- Active category highlighted
- Clicking jumps to that section in menu
- Dynamic header color changes per category (e.g., Food category → themed color)

### Item Card
- Dish image (left, 80-100px square, rounded)
- Dish name (bold, 14-16px)
- Price (bold, with original price struck through if discounted)
- Description (gray, 12px, 2 lines max, ellipsis)
- "ADD" button (outlined, becomes quantity stepper when item added)
- Veg/Non-veg indicator (small colored square)

### Add to Cart Interaction
- Tap "ADD" → button transforms into quantity stepper (- 1 +)
- Bottom bar appears: "1 item | ₹XXX | View Cart →"
- Smooth slide-up animation
- No page navigation — stays on menu
- Item customization opens in bottom sheet (not modal)

---

## 8. Cart / Checkout

### Cart Drawer/Bottom Sheet
- Slides up from bottom (mobile) or slides in from right (desktop)
- Cart items list with quantity steppers
- Item images, names, prices
- Remove item: swipe-left or trash icon
- "Add more items" link back to restaurant

### Bill Breakdown
```
Item Total          ₹189
Delivery Fee        ₹35 → Free (via One)
Tip                 Not Added
GST & Other Charges ₹37.95
─────────────────────────
To Pay              ₹247
```
- Note: "GST & Other Charges" is bundled (not itemized) — known UX weakness
- Membership fee auto-added with "Remove" option (not opt-in)

### Checkout Flow
1. **Cart Review** → items, quantities, bill breakdown
2. **Address Selection** → saved addresses in bottom sheet, or add new
3. **Payment Selection** → UPI, Cards, Wallets, COD, Net Banking
4. **Order Confirmation** → "Place Order" button (orange, full-width)

### Payment Selection
- Radio-button style list
- UPI: Google Pay, PhonePe, Paytm, etc.
- Cards: saved cards + add new
- Wallets: Swiggy Pay, Amazon Pay
- Cash on Delivery
- Each option: icon + name + radio circle
- Selected: filled orange circle

---

## 9. Order Tracking

### Status Steps (horizontal timeline)
```
● Order Placed → ● Confirmed → ● Preparing → ● Ready → ● Picked Up → ● Delivered
```
- Completed steps: filled green/orange
- Current step: animated/pulsing
- Upcoming steps: gray outline

### Map Integration
- Full-width map (Google Maps)
- Delivery partner location: real-time dot with animation
- Route line from restaurant to delivery address
- Restaurant marker and destination marker

### ETA Display
- Large ETA text: "25 min"
- Progress bar below timeline
- Live updates via WebSocket
- Push notifications at each state change

### Delivery Partner Card
- Photo, name, rating
- Call/Chat buttons
- Vehicle type and number

---

## 10. Mobile Responsiveness

### Breakpoints (estimated)
| Breakpoint | Layout |
|------------|--------|
| < 480px | Single column, full-width cards, bottom nav |
| 480-768px | Single column, slightly wider margins |
| 768-1024px | 2-column grid for restaurants |
| > 1024px | 3-column grid, full desktop header |

### Mobile-Specific Patterns
- **Bottom navigation** (fixed, 5 tabs)
- **Pull-to-refresh** on home feed
- **Swipeable carousels** for promos and categories
- **Sticky header** with search on restaurant pages
- **Bottom sheets** instead of modals (thumb-friendly)
- **Large touch targets** (minimum 44px)
- **One-handed operation** optimized

### Desktop-Specific Patterns
- **Hover states** on cards (shadow lift, color change)
- **Sidebar** for filters on restaurant listing
- **Multi-column** restaurant grid
- **Full search bar** in header (always visible)
- **No bottom nav** — header-based navigation

---

## 11. Animations / Transitions

### Micro-interactions Catalog (from 60fps.design)

| Interaction | Animation |
|-------------|-----------|
| **Category Tab Switch** | Header background color morphs to match category theme; circular spinner appears; content slides up from bottom |
| **Search Indent** | Search bar smoothly indents when focused |
| **Add to Cart** | Button morphs into quantity stepper; cart bar slides up from bottom |
| **Item Remove** | Swipe-to-delete with red background reveal |
| **Pull to Refresh** | Diwali/seasonal themed custom loader animation |
| **Order Placed** | Success animation: loader → checkmark transition |
| **Rating Submit** | Check animation on vote |
| **Scratch Card** | Interactive scratch-to-reveal animation |
| **DineCash Toggle** | Smooth toggle with color transition |
| **Splash Screen** | Logo animation on app launch |
| **Bottom Sheet** | Spring-physics slide-up with backdrop fade |
| **Card Shimmer** | Skeleton loading with shimmer sweep |
| **Slide to Pay** | Slider interaction for payment confirmation |
| **Confetti** | Celebration particles on order success |

### Animation Principles
- **Spring physics** for bottom sheets and modals (not linear easing)
- **60fps target** for all transitions
- **Stagger animations** for list items appearing
- **Color morphing** for theme transitions (category-based)
- **Minimal jank** — native animations on mobile

---

## 12. Dark Mode

### Current Status (as of 2026)

**Swiggy does NOT have an official dark mode on web.** The web app (swiggy.com) is light-mode only.

**On mobile apps:** Dark mode is available on iOS and Android (system-level toggle), but it's not a user-selectable toggle within the Swiggy app itself. It follows the system setting.

### Web CSS Variables (light mode only)
```css
:root {
  --swiggy-orange: #FC8019;
  --swiggy-black: #000000;
  --swiggy-white: #FFFFFF;
  --text-primary: #1B1B1B;
  --text-secondary: #93959F;
  --bg-page: #F2F2F2;
  --bg-card: #FFFFFF;
  --border-color: #E8E8E8;
}
```

---

## 13. Design System Architecture

### Built by Obvious.in (2020-2022)
- ~200 reusable UI components
- Multi-platform: iOS, Android, Web
- Design tokens for theming
- Reduced feature delivery time by **2.5x**
- QA time reduced by **40%**
- UI development time reduced by **36%**

### Server-Driven UI (SDUI)
- Backend generates UI layouts as JSON
- App renders client-side without App Store updates
- Enables rapid A/B testing of UI components
- Bottom sheet content, timing, and triggers configurable server-side
- Category tab themes change dynamically

### Component Count
- ~200 base components
- Platform-specific implementations (Swift/Kotlin/React)
- Design tokens centralized for cross-product theming

---

## 14. Key Design Decisions & Rationale

| Decision | Rationale |
|----------|-----------|
| **Bottom sheets over modals** | Extends context without interrupting; thumb-friendly on mobile |
| **SDUI architecture** | Enables rapid experimentation without app releases |
| **Category-driven theming** | Creates visual variety and context within single app |
| **Reorder as primary UX** | Addresses 4.5x → 15x monthly order frequency goal |
| **Bundled GST line** | Simplified display (but trade-off: less price transparency) |
| **Auto-added membership** | Revenue optimization (but trust concern with default-on charges) |
| **Veg/Non-veg indicators** | Critical for Indian market dietary requirements |

---

## 15. Sources & References

1. **Brandfetch** - Swiggy brand assets, colors, logos
2. **SchemeColor.com** - Swiggy logo hex values (#FC8019)
3. **Mobbin** - Swiggy UI patterns and color palette
4. **60fps.design** - 2080+ animation shots from Swiggy iOS app
5. **Obvious.in** - Design system case study (200 components, 2.5x faster delivery)
6. **GitHub clones** - React/Tailwind implementations revealing component structure
7. **Product teardown** (Shiva Shukla, Jul 2026) - Real session observations
8. **Digia.tech** - Bottom sheets analysis for repeat orders
9. **Dribbble** - Swiggy design team shots and animations
10. **Swiggy DRHP/IPO filing** - Engagement metrics and design philosophy
11. **Figma community** - Swiggy UI kits and redesigns
12. **Apple Developer** - Swiggy's transition to native (Sep 2026)

---

*This analysis is based on publicly available information, web observation, and third-party documentation. Swiggy's internal design system specifics may differ.*
