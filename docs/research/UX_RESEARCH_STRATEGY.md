# UX Research Strategy — Swiggy-Style Transformation Validation

**Last Updated:** 2026-08-25
**Status:** Planned
**Owner:** UX Research
**For:** Faltu Product & Engineering

> Grounded in: IMPLEMENTATION_STATUS.md, UX_RESEARCH_SYNTHESIS.md (2026-07-19), UX_ACTION_PLAN.md, UI_UX_SYSTEM.md, ANALYTICS_INSTRUMENTATION.md, ACCESSIBILITY.md

---

## 1. Research Objectives

### Primary
1. Validate transformed UX meets buyer expectations for hyperlocal 10-minute delivery
2. Identify remaining pain points in food/grocery dual-mode flows
3. Measure task-completion improvement over current buyer-web baseline
4. Ensure cross-mode (food ↔ grocery) experience feels seamless, not bolted-on

### Secondary
1. Validate search discoverability (lexical + semantic RRF fusion results)
2. Test cart/checkout efficiency against Blinkit/Zepto benchmarks
3. Assess order tracking clarity and WISMO reduction potential
4. Evaluate personalization comfort level (AI recommendations, substitution acceptance)
5. Confirm accessibility compliance (WCAG 2.2 AA baseline from ACCESSIBILITY.md)

---

## 2. Research Questions Matrix

| # | Question | Method | Priority | Depends On |
|---|----------|--------|----------|------------|
| RQ1 | Can users complete a food order end-to-end without help? | Usability test | P0 | buyer-web prototype |
| RQ2 | Can users complete a grocery order end-to-end without help? | Usability test | P0 | buyer-web prototype |
| RQ3 | Do users understand and use food ↔ grocery mode switching? | Usability test | P0 | Mode switch UI |
| RQ4 | Is search discoverable and results relevant? | Usability + first-click | P0 | Search implementation |
| RQ5 | Does reorder-first home screen reduce time-to-first-order? | A/B test | P1 | Analytics SDK |
| RQ6 | Do users trust AI substitution suggestions? | Interview + usability | P1 | Substitution UI |
| RQ7 | Is one-screen checkout faster than multi-step? | A/B test | P1 | Checkout flow |
| RQ8 | Are accessibility barriers blocking any user segment? | Accessibility audit | P0 | Screen reader testing |
| RQ9 | Do users find the category hierarchy intuitive? | Card sorting | P1 | Category taxonomy |
| RQ10 | Does order tracking reduce anxiety and WISMO calls? | Interview + analytics | P2 | Tracking screen |

---

## 3. Current State Assessment

### What Exists (Grounded in Code)

| Surface | State | Notes |
|---------|-------|-------|
| `buyer-web` | Thin Vite shell (`src/main.ts`) | CSS tokens from `web-tokens`, `components.css` adopted |
| `buyer-app` | TS domain shell only | Headless UX logic: reorder-card, cart-micro, checkout-steps, eta-range |
| Analytics SDK | ✅ Built (`packages/analytics`) | Batching, offline queue, PII scrub, sampling |
| Design tokens | ✅ `tokens.css` + `components.css` | Light/dark, spacing, radius scales |
| Design system | Spec'd in `UI_UX_SYSTEM.md` | Single-accent teal, calm interfaces, motion-as-info |
| Existing research | 11 docs in `docs/research/` | Competitive analysis, trend research, app-by-app recommendations |
| Accessibility | Planned, not enforced | WCAG 2.2 AA target, no apps to test yet |

### What Needs Validation

The "Swiggy-style transformation" implies:
- Reorder-first home layout (vs catalog-first)
- One-screen checkout (vs multi-step wizard)
- Category rail navigation (vs grid)
- Food/grocery dual-mode with seamless switching
- Cart always visible (vs conditional)
- Search with semantic results
- Real-time order tracking with ETA ranges

---

## 4. Research Methods

### 4.1 Usability Testing (P0 — Weeks 2-3)

**Format:** Remote moderated, 60-min sessions
**Tool:** Maze or UserTesting (remote), or Figma prototype + screen share
**Participants:** 8 per mode (16 total) — see §5 for criteria

#### Food Mode Tasks

| Task | Scenario | Success Criteria | Key Metric |
|------|----------|-----------------|------------|
| T1 | "Order your favorite biryani for dinner" | Reorder card used or search finds biryani → add to cart → checkout | Time on task, completion |
| T2 | "Find a vegetarian restaurant nearby with good ratings" | Category filter or search → filter applied → restaurant selected | First-click location, time |
| T3 | "Track your current order" | Navigate to tracking → ETA visible → rider location shown | Completion, comprehension |
| T4 | "Add a starter and a dessert to your cart" | Two items added from different categories → cart shows both | Completion, error rate |
| T5 | "Reorder what you had last week" | Order history → reorder → cart populated | Time on task |

#### Grocery Mode Tasks

| Task | Scenario | Success Criteria | Key Metric |
|------|----------|-----------------|------------|
| T6 | "Buy milk, bread, and eggs" | Three items found and added | Completion, errors |
| T7 | "Find the cheapest brand of cooking oil" | Sort/filter by price → oil selected | First-click, time |
| T8 | "Add 2kg of rice to your cart" | Weight variant selected → added | Completion |
| T9 | "Check if bananas are available" | Search or category → availability shown | Time on task |
| T10 | "Complete your weekly grocery order" | Multi-item cart → checkout → payment | Completion, time |

#### Cross-Mode Tasks

| Task | Scenario | Success Criteria | Key Metric |
|------|----------|-----------------|------------|
| T11 | "Switch from food to grocery ordering" | Mode switch used → new catalog visible | Discovery time, errors |
| T12 | "Use the same cart for food and grocery items" | Add items in both modes → cart reflects both | Completion, comprehension |

#### Post-Task Metrics (Per Task)
- **Completion rate** (binary: completed / not completed)
- **Time on task** (seconds)
- **Error count** (wrong clicks, wrong pages, back-tracking)
- **Satisfaction** (1-5 Likert: "How easy was this?")
- **Confidence** (1-5 Likert: "How confident are you that you did it right?")
- **Think-aloud protocol** (continuous verbal commentary)

#### Post-Session
- **System Usability Scale (SUS)** — 10-item standardized questionnaire
- **Single Ease Question (SEQ)** — "Overall, how easy or difficult was it?"
- **Custom questions** — mode switching comfort, search relevance, cart clarity

---

### 4.2 A/B Testing (P1 — Weeks 4-5)

**Tool:** In-house experiments module (`packages/modules/experiments`) or manual variant split
**Infrastructure:** Analytics SDK already built — events `catalog:product_viewed`, `order:placed` available

#### Test 1: Reorder-First vs Catalog-First Home

| | Variant A (Control) | Variant B (Treatment) |
|--|---------------------|----------------------|
| **Layout** | Category grid → product list | Reorder hero card → category rail → products |
| **Hypothesis** | Current layout works for exploratory browsing | Reorder-first reduces time-to-first-order for 70% who reorder |
| **Primary metric** | Time to first add-to-cart | Time to first add-to-cart |
| **Secondary** | Items per session, conversion rate | Items per session, conversion rate |
| **Duration** | 2 weeks | 2 weeks |
| **Sample** | n=500 per variant (power 0.8, α=0.05, MDE 10%) |

#### Test 2: One-Screen vs Multi-Step Checkout

| | Variant A (Control) | Variant B (Treatment) |
|--|---------------------|----------------------|
| **Flow** | Address → Payment → Confirm (3 steps) | Address + Payment + Confirm (single scroll) |
| **Hypothesis** | Multi-step provides structure | Single screen reduces abandonment by 15-20% |
| **Primary metric** | Checkout completion rate | Checkout completion rate |
| **Secondary** | Time to checkout, errors | Time to checkout, errors |
| **Duration** | 2 weeks | 2 weeks |

#### Test 3: Category Rail vs Category Grid

| | Variant A (Control) | Variant B (Treatment) |
|--|---------------------|----------------------|
| **Navigation** | 2x4 category grid | Horizontal scrollable rail |
| **Hypothesis** | Grid shows all options at once | Rail focuses attention, reduces choice paralysis |
| **Primary metric** | Category exploration depth | Category exploration depth |
| **Secondary** | Time to product, search fallback rate | Time to product, search fallback rate |

---

### 4.3 Card Sorting (P1 — Week 3)

**Method:** Closed card sort (validate proposed hierarchy) + tree testing (verify findability)
**Tool:** Optimal Workshop
**Participants:** 20-30 (recruited from usability pool)

#### Food Categories (Proposed)

```
Restaurants
├── Biryani
├── Pizza
├── Chinese
├── South Indian
├── North Indian
├── Burgers
├── Rolls
├── Thali
├── Desserts
├── Beverages
└── See all restaurants
```

#### Grocery Categories (Proposed)

```
Staples
├── Rice & Atta
├── Dal & Pulses
├── Oil & Ghee
├── Salt & Sugar
├── Spices

Dairy & Bakery
├── Milk
├── Curd & Paneer
├── Bread
├── Eggs
├── Butter & Cheese

Fruits & Vegetables
├── Fresh Fruits
├── Fresh Vegetables
├── Herbs & Leaves

Snacks & Beverages
├── Chips & Namkeen
├── Biscuits & Cookies
├── Tea & Coffee
├── Juices & Drinks

Cleaning & Household
├── Detergents
├── Dishwash
├── Cleaning Tools
```

#### Metrics
- **Agreement rate** (% placing item in same category as proposed)
- **Tree test success rate** (find item within 3 clicks)
- **Time to find** (seconds)
- **Misclassification patterns** (where mental model diverges)

---

### 4.4 Heatmapping & Eye Tracking (P2 — Weeks 3-4)

**Tool:** Hotjar or FullStory (web), Lighthouse audits for structure
**Method:** Automated heatmap collection during usability sessions + independent heatmap study

#### Areas of Interest (AOIs)

| AOI | Element | Research Question |
|-----|---------|-------------------|
| Header | Location picker, profile | Do users notice location? Is profile accessible? |
| Search | Search bar, AI search icon | First thing users look for? Conversion from search? |
| Category rail | Horizontal categories | Used? Which categories scanned first? |
| Product cards | Price, image, add button | What draws eye? Price vs image dominance? |
| Cart button | Floating cart / bottom bar | Always noticed? Clarity of item count? |
| Mode switch | Food/Grocery toggle | Discovered without prompting? Understood? |
| CTA | "Order" / "Checkout" button | Visible above fold? Color contrast adequate? |
| Promotions | Banner, offer cards | Noticed? Clicked? Trusted? |

#### Metrics
- **Fixation duration** (per AOI)
- **Time to first fixation** (how quickly each AOI noticed)
- **Scan path** (sequence of attention movement)
- **Click heatmap** (where users actually click vs where they look)
- **Scroll depth** (how far down category/product pages)

---

### 4.5 User Interviews (P0 — Weeks 1-2, 4-5)

**Format:** 30-45 min semi-structured, remote or in-person
**Participants:** 12-15 across 6 segments

#### Segments

| Segment | Count | Criteria | Purpose |
|---------|-------|----------|---------|
| New user | 2-3 | Never used similar app | Onboarding, first impressions |
| Occasional user | 2-3 | Weekly q-commerce user | Habitual patterns, expectations |
| Power user | 2-3 | Daily user of Blinkit/Zepto/Swiggy | Competitive benchmarking, expectations |
| Food-focused | 2 | Primarily orders food | Food flow validation |
| Grocery-focused | 2 | Primarily orders groceries | Grocery flow validation |
| Mixed usage | 2-3 | Regularly uses both modes | Cross-mode validation |

#### Interview Guide Topics

**Opening (5 min)**
- How do you currently order food/groceries online?
- What app do you use most? Why?
- Walk me through your typical order.

**Current Pain Points (10 min)**
- What frustrates you about ordering online?
- What makes you abandon a cart?
- When was the last time you couldn't find something? What happened?

**Feature Evaluation (15 min)**
- Show prototype screenshots of: reorder card, mode switch, one-screen checkout
- "How would you use this?"
- "What would you expect to happen if you tapped here?"
- "Does this feel natural or forced?"

**Personalization & AI (5 min)**
- How do you feel about AI suggesting substitutions?
- Would you accept an AI substitution without checking? Why/why not?
- "AI suggests" label — does it increase or decrease trust?

**Closing (5 min)**
- What's the #1 thing that would make you switch to this app?
- Anything else you want to share?

---

### 4.6 Accessibility Audit (P0 — Weeks 2-3)

**Standard:** WCAG 2.2 Level AA (per ACCESSIBILITY.md target)
**Method:** Automated + manual testing

#### Automated Testing
- **axe-core** on buyer-web (web surface)
- **eslint-plugin-jsx-a11y** in CI (already planned in ACCESSIBILITY.md §3)
- **Lighthouse accessibility audit** via Chrome DevTools

#### Manual Testing
| Test | Method | Tool |
|------|--------|------|
| Keyboard navigation | Tab through all interactive elements | Browser keyboard |
| Screen reader (web) | VoiceOver + NVDA walkthrough | Screen reader software |
| Screen reader (mobile) | TalkBack (Android), VoiceOver (iOS) | Native tools |
| Color contrast | Verify all text meets 4.5:1 (normal) / 3:1 (large) | axe + manual |
| Touch targets | All interactive ≥ 44×44 pt | Manual measurement |
| Focus indicators | Visible focus on all interactive elements | Visual inspection |
| Reduced motion | All animations respect `prefers-reduced-motion` | System setting |

#### Accessibility-Specific Usability Tasks
- Complete a food order using keyboard only
- Complete a grocery order using screen reader only
- Switch modes using assistive technology
- Navigate checkout without visual cues

---

### 4.7 Analytics Baseline & Monitoring (P0 — Ongoing)

**Infrastructure:** Analytics SDK (`packages/analytics`) already built with batch, offline queue, PII scrub

#### Events to Instrument (Pre-Transformation Baseline)

```
# Discovery
catalog:category_viewed      { category_id, source }
catalog:product_viewed       { product_id, position, source }
catalog:search_submitted     { query, result_count, source }
catalog:search_result_clicked { query, product_id, position }
catalog:search_no_results    { query }

# Cart
cart:item_added              { product_id, quantity, source }
cart:item_removed            { product_id, quantity, reason }
cart:viewed                  { item_count, total_paisa }
cart:abandoned               { item_count, total_paisa, last_screen }

# Checkout
checkout:started             { item_count, total_paisa }
checkout:address_selected    { address_type }
checkout:payment_selected    { method }
checkout:completed           { total_paisa, payment_method, duration_ms }
checkout:abandoned           { last_step, duration_ms }

# Order
order:placed                 { order_id, item_count, total_paisa, mode }
order:tracking_viewed        { order_id, eta_min, eta_max }
order:reorder_tapped         { order_id, items_readded }

# Mode
mode:switched                { from, to, trigger }
```

#### Key Metrics to Track

| Metric | Definition | Target | Current Baseline |
|--------|-----------|--------|-----------------|
| Time to first add-to-cart | Seconds from session start to first cart add | < 30s | Measure pre-transform |
| Search-to-order conversion | % of searches that result in order | > 25% | Measure pre-transform |
| Cart abandonment rate | % of carts that reach checkout but don't complete | < 30% | Measure pre-transform |
| Checkout completion rate | % of checkouts that result in order | > 85% | Measure pre-transform |
| Mode switch rate | % of sessions with mode switch | Track | N/A (new feature) |
| Reorder rate | % of orders that are reorders | > 60% | Measure pre-transform |
| WISMO rate | Support tickets per order (order status inquiries) | < 2% | Measure pre-transform |
| Time on task (search) | Seconds from search submit to first result click | < 5s | Measure pre-transform |
| Category exploration depth | Avg categories viewed per session | Track | Measure pre-transform |

---

## 5. Participant Recruitment

### Usability Test Criteria

| Criterion | Requirement | Rationale |
|-----------|-------------|-----------|
| Age | 18-55 | Core q-commerce demographic |
| Location | Urban India (Gurgaon/Noida/Delhi) | Serviceability zone |
| Phone | Android or iOS smartphone | Platform coverage |
| q-commerce experience | At least 1 order in past 30 days on any platform | Ensures baseline familiarity |
| Tech literacy | Can use smartphone apps independently | Minimum usability threshold |
| No accessibility needs (unless testing a11y) | Avoid confounding variables | Separate a11y cohort |

### Accessibility-Specific Cohort

| Criterion | Requirement |
|-----------|-------------|
| Visual impairment | Screen reader user (blind or low-vision) |
| Motor impairment | Switch access or voice control user |
| Cognitive | Self-reported difficulty with complex interfaces |

### Recruitment Sources

1. **UserTesting.com panel** — fastest for general population
2. **Local recruitment** — Delhi-NCR, 18-45, smartphone + q-commerce user
3. **Accessibility organizations** — National Association for the Blind (India), local disability groups
4. **Internal** — Non-builder team members (avoid builder bias)

### Sample Size Justification

- **Usability testing:** 8 per mode = 16 total (Nielsen Norman: 5-8 users per persona uncovers ~85% of issues; 2 personas × 8 = 16)
- **Card sorting:** 20-30 participants (Optimal Workshop recommendation for 50-100 cards)
- **Interviews:** 12-15 (diminishing returns beyond 12 for qualitative)
- **A/B test:** n=500 per variant (power 0.8, α=0.05, MDE 10% — calculated from expected conversion rate ~25%)

---

## 6. Research Timeline

```
Week 1:  Analytics baseline + competitive audit
         └─ Instrument events, collect 7-day baseline
         └─ Review existing UX_RESEARCH_SYNTHESIS.md findings
         └─ Update competitive benchmarking

Week 2:  Interviews + accessibility audit
         └─ 12-15 user interviews (segments §5)
         └─ Automated axe + Lighthouse audit
         └─ Manual keyboard/screen reader testing
         └─ Begin card sorting recruitment

Week 3:  Usability testing + card sorting
         └─ 16 usability sessions (8 food, 8 grocery)
         └─ 20-30 card sorting sessions
         └─ Heatmap collection during sessions
         └─ First-click testing for search

Week 4:  Analysis + A/B test design
         └─ Thematic analysis of interviews
         └─ Task performance statistical analysis
         └─ Card sort agreement analysis
         └─ A/B test hypothesis refinement
         └─ Heatmap and eye-tracking analysis

Week 5:  A/B test launch + post-launch monitoring
         └─ Deploy A/B variants (reorder-first, one-screen checkout)
         └─ Monitor metrics from analytics SDK
         └─ Collect qualitative feedback during rollout
         └─ Synthesize findings into recommendations report
```

---

## 7. Deliverables

### Deliverable 1: Research Plan Document
- Methodology details for each method
- Participant recruitment criteria and screening scripts
- Session scripts and task scenarios
- Timeline and milestones
- Team roles (moderator, observer, note-taker)

### Deliverable 2: Baseline Report
- Current UX metrics from analytics SDK
- Competitive benchmarking (Blinkit, Zepto, Swiggy Instamart)
- Pain point inventory from interviews
- Accessibility gap analysis

### Deliverable 3: Usability Test Results
- Task success rates per task
- Error categorization and frequency
- User quotes and behavioral observations
- Priority-ordered issue list with severity ratings
- SUS scores and satisfaction data

### Deliverable 4: A/B Test Design
- Hypothesis per variant with expected lift
- Success metrics and measurement plan
- Sample size calculation and duration
- Statistical analysis plan (frequentist or Bayesian)
- Stopping rules and guardrail metrics

### Deliverable 5: Recommendations Report
- Quick wins (implement this sprint)
- Medium-term improvements (next quarter)
- Long-term enhancements (next 6 months)
- Ongoing metrics to track and alert thresholds
- Prioritized by: user impact × implementation effort

---

## 8. Research Tools

| Purpose | Tool | Cost | Notes |
|---------|------|------|-------|
| Remote usability testing | Maze | Free tier + paid | Task flow analysis, heatmaps |
| Session recording | Hotjar | Free tier | Heatmaps, session replay |
| Card sorting / tree testing | Optimal Workshop | Free tier | 10 responses free |
| Analytics | In-house `@faltu/analytics` | Built | Batch, offline, PII scrub |
| Surveys | Google Forms | Free | SUS, SEQ, custom |
| A/B testing | In-house experiments module | Built | Stats engine exists |
| Accessibility audit | axe-core + Lighthouse | Free | Automated + manual |
| Prototyping | Figma | Team plan | Testable prototypes |
| Screen reader testing | VoiceOver (macOS/iOS), NVDA (Windows) | Free | Manual walkthrough |

---

## 9. Ethical Considerations

| Concern | Mitigation |
|---------|------------|
| Informed consent | Written consent before session; explain recording, right to withdraw |
| Data privacy | No PII stored in research notes; anonymize transcripts; GDPR/DPDP compliant |
| Bias prevention | Randomize task order; avoid leading questions; balanced gender/age in sample |
| Compensation | ₹500-1000 gift card per session (market rate for Delhi-NCR) |
| Accessibility | Accommodate needs (screen reader sessions, extra time, alternative formats) |
| Reporting | Present findings objectively; disclose limitations; separate facts from interpretation |
| Storage | Encrypted storage; access limited to research team; retention 12 months |

---

## 10. Success Criteria for Research Program

| Criterion | Target | Measurement |
|-----------|--------|-------------|
| Research adoption | ≥ 80% of P0 recommendations implemented | Track in sprint planning |
| Task completion improvement | ≥ 15% increase in food/grocery order completion | A/B test results |
| Time-to-first-order reduction | ≥ 20% faster for reorder-first layout | Analytics comparison |
| Cart abandonment reduction | ≥ 10% decrease | Pre/post comparison |
| SUS score | ≥ 70 (good) for transformed UX | Post-usability survey |
| Accessibility | 0 critical axe violations | axe-core CI gate |
| WISMO ticket reduction | ≥ 20% decrease in order status inquiries | Support ticket tracking |

---

## Appendix A: Existing Research Integration

This strategy builds on prior work:

| Document | Date | Reuse In This Strategy |
|----------|------|----------------------|
| `UX_RESEARCH_SYNTHESIS.md` | 2026-07-19 | Competitive benchmarks, trend data, app-by-app recs |
| `UX_ACTION_PLAN.md` | 2026-07-19 | Component-level diffs, file paths, implementation sequence |
| `RESEARCH_FINDINGS_2026-07-17.md` | 2026-07-17 | q-commerce trends, regulatory changes, Blinkit/Zepto patterns |
| `RESEARCH_FINDINGS_2026-07-18.md` | 2026-07-18 | UX patterns, calm interfaces, motion design |
| `UI_UX_SYSTEM.md` | 2026-08-18 | Design tokens, component specs, accessibility requirements |
| `ANALYTICS_INSTRUMENTATION.md` | 2026-07-24 | Event taxonomy, SDK architecture, funnel definitions |
| `ACCESSIBILITY.md` | 2026-07-25 | WCAG 2.2 AA target, testing tools, release gate |

## Appendix B: Competitive Benchmarks

| Metric | Blinkit | Zepto | Swiggy Instamart | Faltu Target |
|--------|---------|-------|-------------------|-------------|
| Time to first order (new user) | ~45s | ~50s | ~55s | < 30s |
| Search-to-order conversion | ~28% | ~25% | ~22% | > 25% |
| Cart abandonment | ~35% | ~32% | ~38% | < 30% |
| Reorder rate | ~65% | ~60% | ~55% | > 60% |
| Checkout completion | ~82% | ~80% | ~75% | > 85% |

> Note: Competitive benchmarks from UX_RESEARCH_SYNTHESIS.md trend analysis. Faltu targets set aspirationally based on best-in-class.

---

**Research Date:** 2026-08-25
**Next Review:** 2026-09-01 (Week 1 baseline complete)
**Owner:** UX Research
**Stakeholders:** Product, Engineering, Design
