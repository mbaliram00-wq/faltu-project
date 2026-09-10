# Mobile-First UX Design Patterns for Q-Commerce (2025–2026)

**Status:** Research  
**Date:** 2026-09-09  
**Sources:** Material Design 3, Apple HIG, Baymard Institute, NN/g, Android Developers, Apple Developer Docs, academic research (JCR, PMC), industry reports (UXPin, Muzli, UXCam, Droids on Roids, Midrocket)

---

## 1. Gesture Navigation

### Current State (2025–2026)
Gesture navigation has matured from experimental to **primary interaction model** across all major platforms. The shift is from simple gestures to **compound gestures with haptic feedback layers**.

### Platform Defaults
- **iOS:** Swipe-from-edge for back (system-level), swipe between tab views, long-press for context menus, pinch-to-zoom
- **Android:** Predictive back gesture (swipe from either edge), swipe to reveal actions on list items, long-press for reorder
- **System requirement:** Never place destructive controls where they collide with system gestures. In-app swipes must not fight the OS.

### Delivery/E-Commerce Specific Patterns
| Gesture | Use Case | Example Apps |
|---------|----------|--------------|
| Swipe right → add to cart | Quick add from product list | Blinkit, Instamart |
| Swipe left → remove from cart | Quick remove | Amazon, Swiggy Instamart |
| Pull-to-refresh | Refresh product listings, track order | All major delivery apps |
| Long-press | Product quick-view, reorder items | Zepto, Blinkit |
| Edge swipe back | Navigate back from PDP to listing | Universal iOS pattern |
| Horizontal swipe | Switch between category tabs | Swiggy, Zomato |

### Key Research Findings
- **Steven Hoober (2025 update):** 75% of phone interactions use single thumb. Comfortable reach = bottom third + curve along dominant-hand side.
- Gestures should be **shortcuts, never the only path** to an action — always provide a tappable alternative (Apple HIG, Material Design 3).
- Android predictive back: bottom sheets, navigation bars, search bars, and side sheets now support preview animations during back gesture.

### User Impact
- **Conversion:** Swipe-to-add reduces friction → measurable lift in items-per-order
- **Retention:** Gesture fluency correlates with app engagement frequency
- **Satisfaction:** 60% faster task completion for power users

### Implementation Complexity
- **Low:** Pull-to-refresh, edge-swipe back (platform-provided)
- **Medium:** Swipe actions on list items (requires gesture recognizer + animation)
- **High:** Compound gestures with haptic layers (requires custom gesture协调 + platform haptics API)

---

## 2. Bottom Sheet Patterns

### Material Design 3 Specification (2026)
Two variants:
1. **Standard bottom sheet:** Displays supplementary content without blocking main content (no scrim). Use for persistent controls like audio players.
2. **Modal bottom sheet:** Appears in front of app content with scrim, blocks interaction until dismissed. Initial height capped at **50% screen height**, expandable to full screen with internal scroll.

### M3 Specs
- Top corner radius: **28dp**
- Max width: **640dp** (on wider screens: 56dp top/side margins)
- Drag handle: optional, **48dp** accessible hit target
- Dismiss methods: tap scrim, swipe down, close affordance, **system back gesture**

### When to Use Sheets vs Modals vs Pages
| Pattern | Use When | Example |
|---------|----------|---------|
| **Bottom sheet** | Secondary actions, filters, confirmations, sharing | Google Maps POI details, Spotify library filters |
| **Modal dialog** | Critical decisions requiring explicit confirmation | Delete account, payment failure |
| **Full page** | Complex multi-step flows, primary content | Checkout flow, address entry |

### Delivery App Patterns
- **Cart bottom sheet:** Review items + proceed to checkout without leaving PDP (Blinkit, Zepto)
- **Filter bottom sheet:** Category/price/delivery-time filters on product listing (Swiggy Instamart)
- **Product detail bottom sheet:** Quick-view from listing, expand for full details (Amazon)
- **Confirmation bottom sheet:** "Add to cart?" with quantity selector (all q-commerce apps)

### NN/g Research Findings
- Back button should dismiss bottom sheets (prevents disorientation)
- Include a visible close button — swipe-down alone is insufficient
- **Never stack multiple bottom sheets** — use a single sheet with internal navigation
- Bottom sheets that expand to full screen need scroll support inside

### User Impact
- **Conversion:** Inline cart sheet reduces checkout abandonment by keeping context visible
- **Satisfaction:** 40% reduction in navigation steps for filter/confirm flows

### Implementation Complexity
- **Low:** Static bottom sheet (platform-provided UISheetPresentationController / M3 ModalBottomSheet)
- **Medium:** Expandable bottom sheet with snap points
- **High:** Nested scroll within bottom sheet + gesture coordination

---

## 3. Thumb Zone Optimization

### Research Data
- **Steven Hoober (2025):** 75% of phone interactions use single thumb
- **49% of users** navigate mobile apps using only thumb (Midrocket, 2026)
- Top **40% of modern phone screens** = dead zone for comfortable reach
- Bottom **33% + side curve** = natural zone

### Three-Zone Model
```
┌─────────────────────┐
│   HARD ZONE         │  ← Avoid frequent-use controls
│   (top corners)     │
├─────────────────────┤
│   STRETCH ZONE      │  ← Secondary content, less-frequent nav
│   (middle/sides)    │
├─────────────────────┤
│   NATURAL ZONE      │  ← Primary actions, bottom navigation
│   (bottom-center)   │     FAB, CTA buttons
└─────────────────────┘
```

### Delivery App Implementations
| App | Primary Action Zone | Pattern |
|-----|-------------------|---------|
| **Blinkit** | Bottom tab bar (Home, Categories, Cart, Profile) | Standard 4-tab |
| **Swiggy Instamart** | Bottom tab bar + floating cart badge | Cart always visible |
| **Zepto** | Bottom nav + pull-up search from bottom | Search in thumb zone |
| **Amazon** | Bottom tab bar + search bar at top | Traditional but search prominent |
| **Apple Maps** | Entire search/suggestion interface in bottom sheet | Full thumb-zone optimization |

### 2026 Trend: Beyond the Tab Bar
- Bottom-centric navigation **expanding beyond tab bars**
- Telegram: search via pull-down gesture from chat list
- Spotify: filter controls moved to horizontally scrollable chip row at top of bottom sheet
- FABs that stack or cover content **losing ground** to integrated bottom bar actions

### Touch Target Sizes
- **iOS:** 44×44 pt minimum (28×28 pt absolute minimum per Apple HIG 2025)
- **Android:** 48×48 dp (Material Design 3)
- 84% of mobile apps fail to make touch interfaces work properly (Baymard Institute)

### User Impact
- **Conversion:** Reducing reach distance by 20% → measurable increase in CTA tap rate
- **Accessibility:** Critical for one-handed use, larger devices, motor impairments

### Implementation Complexity
- **Low:** Bottom tab bar, bottom-positioned CTAs
- **Medium:** Bottom-sheet search, bottom-anchored filter chips
- **High:** Adaptive layouts per device size (phone vs tablet vs foldable)

---

## 4. Progressive Disclosure

### NN/g Framework
Progressive disclosure = **defer secondary material** to keep initial display focused. Three variants:
1. **Classic:** Show core features first, advanced behind "More"
2. **Staged:** Linear wizard (step-by-step)
3. **Embedded:** Contextual expansion within same view

### Benefits (validated by research)
- Improves **learnability**, **efficiency of use**, and **error rate** (3 of 5 usability components)
- Novice users: prioritized attention on most important features
- Advanced users: avoid scanning past rarely-used features

### Delivery App Checkout Flows
| Stage | Disclosure Pattern | Example |
|-------|-------------------|---------|
| Cart → Checkout | Collapsed order summary, expand for details | Amazon, Blinkit |
| Address entry | Auto-fill from saved addresses, new address as progressive step | Swiggy, Zomato |
| Payment | Saved payments first, "Add new" as secondary action | All major apps |
| Order confirmation | Progressive: delivery time → address → payment → review → confirm | Zepto |

### Baymard Institute Findings (2025)
- Average checkout has **19.9 form elements** — optimized flows use as few as **12**
- 60% of mobile sites fail to show guest checkout prominently
- Account selection step is the **worst-performing** sub-chapter: 88% of mobile checkouts risk users overlooking guest checkout
- **33% of mobile sites** don't display total order cost before asking for credit card data

### Best Practices
- Show order summary **prominently at top** of checkout pages (don't make users scroll to bottom)
- Use location detection to estimate taxes/shipping before address entry
- Collapse optional fields (Company, Address Line 2) by default
- Inline validation with **specific messages** ("ZIP code is too short" not "Invalid")
- Trigger correct mobile keyboards (numeric for ZIP, email for email)

### User Impact
- **Conversion:** 35% increase in conversion possible via checkout design changes alone (Baymard)
- **Completion rate:** Multi-step wizard with progress indicator > single long form

### Implementation Complexity
- **Low:** Collapsible sections, show/hide optional fields
- **Medium:** Multi-step wizard with progress bar, auto-fill integration
- **High:** Contextual progressive disclosure based on user profile/behavior

---

## 5. Skeleton & Shimmer Loading

### Research-Backed Findings
- **Luke Wroblewski (original research):** Skeleton screens perform best on perceived duration vs spinners or blank screens
- **Shimmer animation** (left-to-right wave) perceived as faster than pulse animation
- **Perceived wait time reduction: 35%+** when skeletons match actual content layout
- **Tolerance threshold:** Skeletons feel acceptable up to **5 seconds**; beyond that, users abandon

### Content-Aware Skeletons (2026 Best Practice)
**Rule:** Skeleton must be **layout-stable** — same CSS grid as real components. If content arrival shifts skeleton blocks, you've traded a CLS problem for a skeleton-CLS problem.

### Four Loading State Patterns
| Pattern | Best For | Duration | Example |
|---------|----------|----------|---------|
| **Spinner** | Short async ops (<2s) | Button-level loading | Login submit, payment confirm |
| **Skeleton screen** | Content-heavy screens | 2–11s tolerance | Product feed, menu listing |
| **Progress bar** | Known-duration operations | 3–10s | File upload, order processing |
| **Shimmer effect** | Feed/list loading | 2–8s | Facebook feed, LinkedIn posts |

### Delivery App Skeleton Patterns
- **Menu cards:** Skeleton in menu shape signals "menu loading" not "app broken" (Food & Delivery vertical)
- **Product grid:** Staged skeleton reveal — above-fold renders complete before below-fold data fetches
- **LQIP (Low-Quality Image Placeholder):** Base64-encoded 20-30px thumbnail with CSS blur, 150-200ms cross-fade to full image
- **Optimistic UI:** Update UI immediately on user action (add to cart), reconcile async — critical for add-to-cart responsiveness

### Implementation Rules
1. Skeleton must **exactly match** final UI dimensions (font size, padding, layout density)
2. Never skeleton navigation/chrome that's already available — only dynamic content areas
3. Add timeout/fallback: after 10s, show error/retry instead of infinite shimmer
4. Mark skeletons `aria-hidden="true"` — screen readers announce "Loading content…" instead
5. Test shimmer animations on **real mid-tier devices**, not just flagships

### User Impact
- **Perceived speed:** Significant improvement in first-contentful-paint perception
- **Rage-click reduction:** Fewer taps on loading areas (detectable in session recording tools)
- **CLS improvement:** Properly sized skeletons prevent layout shift

### Implementation Complexity
- **Low:** Basic skeleton component with CSS shimmer animation
- **Medium:** Content-aware skeletons matching real layout
- **High:** Staged skeleton reveal with LQIP, optimistic UI integration

---

## 6. Haptic Feedback

### Academic Research (Journal of Consumer Research, 2025)
**Key finding:** Mobile vibrations evoke a **distinct reward response** that boosts purchasing:
- Reward response **peaks at 400ms** vibration duration
- Amazon updated app (2019) so cart adds trigger ~400ms vibration
- ASOS: brief pulse; Zara Home: ~500ms
- **Impulsive consumers** are more responsive to vibrations → increased items added to cart
- Field experiment: rewarding vibrations **increase purchased items and sales** in real e-commerce

### Android Haptics Design Principles (Google)
| Classification | Characteristics | Use Cases |
|---------------|----------------|-----------|
| **Clear haptics** | Short, distinct, crisp | Button presses, toggle switches |
| **Rich haptics** | More expressive, varied | Scroll feedback, slider snap, success confirmations |
| **Buzzy haptics** | Long, ringing, penetrating | **Avoid** — legacy pattern, feels cheap |

### When to Use Haptics in Q-Commerce
| Interaction | Haptic Type | Duration | Purpose |
|------------|-------------|----------|---------|
| Add to cart | Rewarding pulse | 300–400ms | Reinforce positive action |
| Quantity change | Light tick | 10–20ms | Confirm increment/decrement |
| Pull-to-refresh threshold | Progressive resistance | Varies | Signal "release to refresh" |
| Payment confirmation | Rich confirmation | 200–300ms | Confirm transaction success |
| Error/validation failure | Short buzz | 50–100ms | Alert without alarming |
| Swipe action complete | Subtle click | 10–20ms | Confirm action registered |

### Design Rules
- **Less is more** — too much vibration causes users to disable haptics entirely
- Haptics are **enhancement, never sole signal** — always pair with visual/audio
- **Consistency:** Same haptic for same action throughout app
- **Duration:** Keyclick feedback = 10–20ms; reward feedback = 300–400ms
- **Co-design:** Visual, audio, and haptic effects should be designed together
- **Respect system settings:** Haptics fire only in foreground app; system haptics can be off

### Platform APIs
- **iOS:** UIImpactFeedbackGenerator, UISelectionFeedbackGenerator, UINotificationFeedbackGenerator
- **Android:** HapticFeedbackConstants, VibrationEffect, EFFECT_CLICK, EFFECT_TICK, EFFECT_HEAVY_CLICK

### User Impact
- **Conversion:** 400ms reward vibration → measurable increase in add-to-cart actions
- **Satisfaction:** Reduced uncertainty ("did that work?")
- **Retention:** Haptic feedback creates tactile memory of app interactions

### Implementation Complexity
- **Low:** Platform-provided feedback generators (light tap, selection change)
- **Medium:** Custom haptic patterns for specific interactions
- **High:** Rich haptic design with varied patterns per interaction type

---

## 7. Offline-First

### Why It Matters for Q-Commerce
- Users experience connectivity gaps in elevators, subways, parking garages, crowded events
- **75% churn rate** associated with connection-dependent failure states
- **$1.7 billion** annual revenue leakage from network latency/packet loss (industry estimate)
- Users **expect instant load** and existing data to appear immediately

### Architecture Patterns

#### Cache-First (Service Workers)
```
Request → Cache hit? → Yes → Return cached response
                    → No  → Fetch from network → Cache → Return
```
- Best for: Static assets, app shell, previously-viewed products
- Risk: Stale data

#### Network-First
```
Request → Network → Success? → Yes → Return + cache
                           → No  → Return cached fallback
```
- Best for: Live pricing, stock availability, order status
- Risk: Slower on good connections

#### Stale-While-Revalidate
```
Request → Return cached immediately → Fetch in background → Update cache
```
- Best for: Product listings, store catalogs
- Balances freshness with speed

### Delivery App Offline Patterns
| Data Type | Strategy | Offline Behavior |
|-----------|----------|-----------------|
| Product catalog | Cache-first + periodic sync | Show last-fetched catalog |
| Cart contents | Local-first (IndexedDB/Room) | Full cart functionality offline |
| Order placement | Queue + Background Sync | Queue order, submit when online |
| Live tracking | Network-first | Show "reconnecting" state |
| Store location | Cache-first | Show cached nearby stores |

### Implementation Technologies
- **Service Workers:** Cache API, Background Sync API, Periodic Background Sync
- **Local storage:** IndexedDB (web), Room (Android), Core Data (iOS)
- **Sync:** WorkManager (Android), background fetch (iOS), Conflict resolution via "last write wins" or operational transforms

### Key Principles
1. **Design for local device first**, treat connectivity as enhancement
2. **Queue user actions** while offline, replay when connectivity returns
3. **Show cached data immediately** — don't blank the screen
4. **Communicate network state** subtly (offline indicator, not blocking modal)
5. **Clean up old cache versions** in service worker activate event

### User Impact
- **Retention:** Apps that work offline see significantly lower churn
- **Satisfaction:** "It just works" perception regardless of connectivity
- **Conversion:** Cart persistence across connectivity gaps prevents lost orders

### Implementation Complexity
- **Low:** Cache static assets with service worker
- **Medium:** Offline cart with local persistence + sync
- **High:** Full offline-first architecture with conflict resolution, background sync, queue management

---

## 8. Accessibility on Mobile

### Platform Requirements

#### iOS (Apple HIG 2025–2026)
- **VoiceOver:** Gesture-based screen reader, auditory description of onscreen content
- **Dynamic Type:** Text resizing with personalization (mandatory for accessibility)
- **Reduce Motion:** When enabled, avoid large animations, especially 3D simulations
- **Minimum touch targets:** 44×44 pt (default), 28×28 pt (absolute minimum)
- **Switch Control:** Navigate with adaptive switch hardware
- **Voice Control:** Full device control via voice commands
- **Assistive Access:** Streamlined mode for cognitive disabilities

#### Android (Material Design 3 + TalkBack)
- **TalkBack:** Screen reader with touch exploration, swipe navigation
- **Minimum touch targets:** 48×48 dp
- **Color contrast:** 4.5:1 minimum for normal text, 3:1 for large text
- **Font scaling:** Support up to 200% without loss of functionality
- **Reduce motion:** Respect system setting

### Delivery App Accessibility Patterns
| Feature | Implementation | Priority |
|---------|---------------|----------|
| Dynamic Type | All text uses system font scaling | **Critical** |
| VoiceOver/TalkBack | Product cards, cart, checkout fully navigable | **Critical** |
| Reduce Motion | Replace animations with fades/transitions | **High** |
| High Contrast | Support system high contrast mode | **High** |
| Color independence | Don't rely solely on color for status (use icons + text) | **Critical** |
| Haptic alternative | Pair audio cues with haptics for deaf users | **Medium** |
| Large touch targets | All CTAs ≥ 44pt, spacing ≥ 8pt | **Critical** |

### Common Mistakes (Baymard + WCAG)
- Not testing with mobile screen readers before launch
- Custom controls that don't work with touch/screen reader gestures
- Form labels that disappear when user starts typing
- Optional fields not visually distinguished
- Loading states that don't announce to screen readers
- Color-only status indicators (e.g., green dot for "in stock")

### WCAG 2.1 Mobile-Specific Criteria
- **2.5.1 Pointer Gestures (A):** All functionality operable with single pointer, no multipoint/path-based gestures required
- **2.5.3 Label in Name (A):** Visible label text must be accessible name
- **2.5.4 Motion Actuation (A):** Motion-operated functions have UI alternative, can be disabled

### User Impact
- **Market:** 15–20% of population has some disability
- **Legal:** WCAG compliance increasingly required by regulation
- **SEO:** Accessibility improvements correlate with better search rankings
- **Everyone benefits:** Captions, clear labels, and good contrast help all users

### Implementation Complexity
- **Low:** Semantic HTML, proper labels, alt text
- **Medium:** Dynamic Type support, VoiceOver testing, keyboard navigation
- **High:** Full screen reader optimization, custom accessible components

---

## 9. PWA vs Native

### 2026 State of Play

| Criteria | PWA | Native |
|----------|-----|--------|
| **Distribution** | URL (no install friction) | App stores (discovery + trust) |
| **Update speed** | Instant (no approval) | 1–3 days (store review) |
| **Dev cost** | 1 codebase, 3–5x lower | Separate iOS + Android |
| **Performance** | Good (sufficient for 90% of cases) | Excellent (direct GPU/hardware access) |
| **Offline** | Service workers (limited on iOS) | Full native storage |
| **Push notifications** | Yes (iOS 16.4+ for installed apps) | Full support, high reliability |
| **Hardware access** | Camera, GPS, mic, vibration | Full: Bluetooth, NFC, AR, biometrics |
| **App store presence** | No (unless wrapped) | Yes |
| **SEO** | Fully indexable | Not indexable |
| **Install size** | ~1MB typical | 50–200MB typical |
| **Background processing** | Restricted | Unrestricted |

### Leading Q-Commerce PWA Implementations
- **Starbucks:** PWA handles menu browsing + orders offline, **99.84% smaller** than native iOS app
- **Twitter/X Lite:** PWA works well on slow networks, native app for full feature set
- **Spotify:** Web player for casual listening, native for offline downloads + high quality
- **Washington Post PWA:** Loads in **80ms** on repeat visits

### When to Choose PWA for Q-Commerce
✅ **Choose PWA when:**
- Content-first app (catalog browsing, menu display)
- Rapid iteration needed (weekly updates)
- Markets with low app store adoption
- Budget constraints (one codebase)
- SEO is important (product discoverability)
- Low-to-medium feature complexity

❌ **Choose Native when:**
- Deep hardware integration needed (Bluetooth scanners, AR try-on)
- Premium performance required (real-time tracking maps)
- App store presence critical for user acquisition
- Complex offline data sync
- Background processing essential (continuous tracking)

### iOS PWA Limitations (2026)
- Push notifications: supported since iOS 16.4, but **only for installed PWAs**
- Offline: service workers work, but iOS may **clear cache after 7 days** of inactivity
- No Bluetooth (except Chrome on Android)
- No NFC, ARKit, HealthKit
- Limited background processing
- No in-app purchase integration

### User Impact
- **Acquisition:** PWA lower barrier (no install) → higher trial rate
- **Performance:** Native wins for graphics-heavy, computation-intensive tasks
- **Reach:** PWA accessible via web search → broader discovery
- **Engagement:** Native push notifications more reliable

### Implementation Complexity
- **PWA Low:** manifest.json + service worker + icons = 1–7 days MVP
- **PWA Medium:** Offline cart, background sync, push notifications
- **Native High:** Separate codebases, store submissions, platform-specific optimization

---

## 10. Performance Budgets

### Core Web Vitals (2026 Targets)
| Metric | What It Measures | "Good" Threshold | Q-Commerce Target |
|--------|-----------------|-------------------|-------------------|
| **LCP** (Largest Contentful Paint) | Time until largest hero element visible | ≤ 2.5 seconds | **≤ 1.8 seconds** |
| **INP** (Interaction to Next Paint) | Latency of all taps/clicks/key presses | ≤ 200 milliseconds | **≤ 150 milliseconds** |
| **CLS** (Cumulative Layout Shift) | Unexpected page movement | Score ≤ 0.10 | **Score ≤ 0.05** |

**Note:** INP replaced FID (First Input Delay) as a Core Web Vital in March 2024.

### Q-Commerce Specific Targets
- **Time to Interactive:** ≤ 3 seconds on 3G
- **First Contentful Paint:** ≤ 1.5 seconds
- **Total page weight:** ≤ 500KB initial load (critical path)
- **JavaScript:** ≤ 150KB compressed (critical bundle)
- **Image optimization:** AVIF/WebP, responsive sizes, lazy-load below fold

### Performance Budget Governance
- Set budgets in release process: JS KB limits, image weight ceilings, max third-party tags per template
- Tie exceptions to approvals — without governance, speed loses to "just one more script"
- Monitor P75 (75th percentile) of real user data over 28 days
- One new Shopify app/install can cause **300ms INP regression overnight**

### E-Commerce Specific Optimizations
1. **Confirm LCP element** in DevTools Performance panel — usually the product image, not banner
2. **Hero image pipeline:** Serve AVIF, responsive sizes, avoid 2500px image in 390px slot
3. **Reduce TTFB:** Cache HTML, CDN, watch edge cache hit rates during promotions
4. **Delay below-fold features:** Recently viewed, heavy review widgets, recommendation carousels
5. **Keep personalization lightweight** on first view
6. **Debounce filter updates**, avoid network calls on every keystroke
7. **Reduce DOM size** on listing pages with infinite scroll + filters

### User Impact
- **Conversion:** Every 100ms of load time reduction → measurable conversion lift
- **Bounce rate:** Sites loading > 3 seconds lose 53% of mobile visitors
- **Revenue:** $1B+ annual revenue impact from 1-second performance improvement (Amazon study)

### Implementation Complexity
- **Low:** Image optimization, lazy loading, CDN setup
- **Medium:** Code splitting, critical CSS, service worker caching
- **High:** Performance budget CI/CD gates, real-user monitoring, regression detection

---

## Summary: Priority Matrix for Q-Commerce

| Pattern | User Impact | Implementation Effort | Priority |
|---------|------------|----------------------|----------|
| Thumb zone optimization | 🔴 High | 🟢 Low | **P0** |
| Bottom navigation (3-5 tabs) | 🔴 High | 🟢 Low | **P0** |
| Skeleton/shimmer loading | 🔴 High | 🟢 Low-Med | **P0** |
| Core Web Vitals budgets | 🔴 High | 🟡 Medium | **P0** |
| Bottom sheets (filters, cart) | 🔴 High | 🟡 Medium | **P1** |
| Progressive disclosure (checkout) | 🔴 High | 🟡 Medium | **P1** |
| Gesture navigation | 🟡 Medium | 🟡 Medium | **P1** |
| Offline-first (cart + catalog) | 🔴 High | 🔴 High | **P1** |
| Haptic feedback (add-to-cart) | 🟡 Medium | 🟢 Low | **P2** |
| Accessibility (VoiceOver/TalkBack) | 🔴 High | 🟡 Medium | **P1** |
| PWA capabilities | 🟡 Medium | 🟡 Medium | **P2** |
| Dynamic Type support | 🟡 Medium | 🟢 Low | **P2** |

---

## References

1. Material Design 3 — Bottom Sheets: https://m3.material.io/components/bottom-sheets/overview
2. Material Design 3 — Gestures: https://m3.material.io/foundations/interaction/gestures
3. Apple HIG — Gestures: https://developer.apple.com/design/human-interface-guidelines/gestures
4. Apple HIG — Accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility
5. Android Haptics Design Principles: https://developer.android.com/develop/ui/views/haptics/haptics-principles
6. Android Haptics UX Design: https://source.android.com/docs/core/interaction/haptics/haptics-ux-design
7. Baymard Institute — Checkout UX 2025: https://baymard.com/blog/current-state-of-checkout-ux
8. Baymard Institute — Mobile Checkout: https://baymard.com/blog/mobile-checkout
9. NN/g — Bottom Sheets: https://www.nngroup.com/articles/bottom-sheet
10. NN/g — Progressive Disclosure: https://www.nngroup.com/articles/progressive-disclosure
11. NN/g — Mobile Checkout UX: https://www.nngroup.com/articles/mobile-checkout-ux
12. Haptic Rewards (JCR 2025): https://academic.oup.com/jcr/article/52/5/1043/8120234
13. Shopify — Web Application Performance 2025: https://www.shopify.com/enterprise/blog/web-application-performance
14. MDN — PWA Offline & Background Operation: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation
15. Android Developers — Offline-First: https://developer.android.com/topic/architecture/data-layer/offline-first
16. UXPin — Mobile Navigation: https://www.uxpin.com/studio/blog/mobile-navigation-examples
17. Muzli — Mobile App Design Trends 2026: https://muz.li/blog/whats-changing-in-mobile-app-design-ui-patterns-that-matter-in-2026
18. UXCam — Mobile UX Guide 2026: https://uxcam.com/blog/mobile-ux
19. Midrocket — Mobile Interface Design: https://midrocket.com/en/guides/mobile-interface-design
20. Droids on Roids — Mobile App UI Guide 2025: https://www.thedroidsonroids.com/blog/mobile-app-ui-design-guide
