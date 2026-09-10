# Accessibility Standards & Design System Trends — 2025-2026 Research

**Status:** Research | **Date:** 2026-09-09 | **Scope:** WCAG, EU/ADA compliance, design tokens, inclusive design, testing tooling

---

## 1. WCAG 2.2 — New Success Criteria

### Current State
WCAG 2.2 published as W3C Recommendation October 2023, updated December 2024, approved as ISO/IEC 40500:2025. Adds **9 new success criteria** over WCAG 2.1 (6 at A/AA, 3 at AAA). Removes 4.1.1 Parsing. Total: 86 criteria (55 at A/AA level).

### New A/AA Criteria (Required for AA Conformance)

| SC | Name | Level | Key Requirement |
|---|---|---|---|
| 2.4.11 | Focus Not Obscured (Minimum) | AA | Focused element not entirely hidden by sticky headers/footers/cookie banners |
| 2.5.7 | Dragging Movements | AA | Any drag functionality must have single-pointer alternative |
| 2.5.8 | **Target Size (Minimum)** | AA | Interactive targets ≥ **24×24 CSS pixels** (spacing exception for smaller targets) |
| 3.2.6 | Consistent Help | A | Help mechanisms in consistent location across pages |
| 3.3.7 | Redundant Entry | A | Don't ask users to re-enter previously provided info |
| 3.3.8 | Accessible Authentication (Minimum) | AA | No cognitive function test required for login (no CAPTCHAs without alternative) |

### Key: Target Size 24px (SC 2.5.8)
- Minimum **24×24 CSS pixels** for pointer input targets
- Exception: targets with sufficient **spacing** (24px diameter circles around targets don't intersect)
- Exceptions: inline text, user-agent controls, essential presentations
- **AAA target** (SC 2.5.5): 44×44px
- **Impact on buyer app:** All interactive elements (buttons, links, form controls, nav items) must meet 24px minimum. Cart buttons, category tiles, product cards need audit.

### Key: Focus Appearance (SC 2.4.13, AAA)
- Focus indicator ≥ area of **2px thick perimeter** of unfocused component
- **3:1 contrast ratio** between focused/unfocused pixel states
- Simplest compliance: solid 2px outline with `:focus-visible`
- **Impact on buyer app:** Design system focus styles must use at least 2px outlines; no thin 1px hairlines.

### Key: Focus Not Obscured (SC 2.4.11, AA)
- Focused element must not be entirely hidden behind sticky headers, fixed footers, or cookie banners
- **Impact on buyer app:** Sticky bottom nav (common in delivery apps) must use `scroll-padding-top/bottom` or similar to keep focused elements visible.

### Impact on Buyer App
- Audit all tappable/interactive elements for 24×24px minimum
- Implement `scroll-padding` for sticky nav/header to avoid focus obscuring
- Add single-pointer alternatives for any drag/swipe gestures (e.g., swipe-to-delete in cart)
- Ensure login flow doesn't require CAPTCHA without text alternative
- Consistent help/contact location across all screens

---

## 2. WCAG 3.0 (Silver) — Scoring Model

### Current State
WCAG 3.0 Working Draft published March 3, 2026. Still **several years from Recommendation** (estimated 2028-2030). Conformance chapter is at **Exploratory** stage — least mature part.

### Structure (March 2026 Draft)
- **12 guideline categories**, flat structure (POUR replaced)
- **44 guidelines** total
- **92 Core Requirements** (all must be met at baseline)
- **61 Supplemental Requirements** (increasing proportion for higher levels)
- **28 Assertions** (procedural guarantees organizations document)
- **1 Best Practice** (new category, no conformance impact)
- **Total: 182 items**

### Conformance Levels: Bronze / Silver / Gold
Bronze/Silver/Gold names are **back** in March 2026 draft (were absent from 2024-2025 drafts).

| Level | What It Requires |
|---|---|
| **Bronze** (minimum) | All Core Requirements + some portion of Supplemental + Assertions per functional performance statement |
| **Silver** | Larger portion of Supplemental/Assertions than Bronze |
| **Gold** | Larger portion than Silver |

**Critical caveat:** Threshold percentages are **still "to be determined"**. No points-based scoring — it's threshold-based against requirement sets.

### Key Differences from WCAG 2.x
- Conformance judged **per functional performance statement** (visual, auditory, cognitive, motor) — not whole site
- Conformance scope = **views/processes**, not full pages
- APCA contrast algorithm is **candidate** but not finalized (still Exploratory in the draft)
- WCAG 2.2 AA compliance expected to meet "most of" WCAG 3 minimum, but re-evaluation required

### Regulatory Status
- **Nothing references WCAG 3.0 yet** — ADA, EAA, Section 508 all reference WCAG 2.x
- Not expected to become law until 2028-2030 at earliest
- Working Group chartered through April 2026, publishes ~2 drafts/year

### Impact on Buyer App
- **No immediate compliance obligation** — WCAG 2.1/2.2 AA remains the standard
- Design for WCAG 2.2 AA now; WCAG 3 will be backward-compatible
- Track APCA as design quality tool alongside WCAG 2 contrast ratios
- Conformance will shift from page-level to process-level — design system must be accessible at component level

---

## 3. EU Accessibility Act — June 2025 Enforcement

### Current State
European Accessibility Act (Directive 2019/882) **enforcement began June 28, 2025**. Applies to all EU member states via national law transposition.

### Covered Products & Services
**Products:** Computers/OS, payment terminals, ATMs, ticketing machines, smartphones, TV equipment, e-readers

**Services:** E-commerce, banking, transport ticketing/info, e-books, electronic communications, audiovisual media access

### Technical Standard
**EN 301 549 V4.1.0** (June 2026 revision) — incorporates WCAG 2.1 AA for web content, plus additional hardware/software accessibility requirements. Parallel to US Section 508 but with differences.

### Key Requirements
- Service providers must make accessibility info **easily accessible** in written and oral form
- Must have procedures for **ongoing compliance** maintenance
- Products must bear **CE marking** after conformity assessment
- Technical documentation kept for **5 years**

### Exemptions
- **Microenterprises** (<10 employees, <€2M turnover): exempt from service accessibility requirements (but must comply if importing/distributing covered products)
- **Legacy products:** self-service terminals in use before June 2025 can continue until end of economic life (max 20 years)
- **Legacy services:** pre-existing contracts may continue until expiry (max 5 years to June 2030)

### Enforcement
- Each member state enforces independently with own penalties
- Penalties must be "effective, proportionate and dissuasive"
- Market surveillance can **withdraw non-compliant products**
- Consumers have **standing to bring enforcement actions** before courts
- Criminal penalties possible in some member states

### Impact on Buyer App
- **E-commerce is explicitly covered** — buyer app must meet EN 301 549 / WCAG 2.1 AA for EU markets
- Must publish accessibility statement describing conformance
- Ongoing monitoring and documentation required
- Dual US/EU exposure: ADA Title III + EAA for any app serving both markets
- **No EU-wide fine ceiling** — penalties vary by member state

---

## 4. ADA Compliance — Lawsuits & Standards

### 2025 Litigation Landscape
- **8,667 ADA Title III federal lawsuits** filed in 2025 (Seyfarth Shaw data)
- **27% increase** from 2024's ~6,800
- **4,928 web accessibility lawsuits** in state + federal courts (UsableNet)
- **26,253 total** when including state court filings (AudioEye analysis)
- **Daily rate: ~32 lawsuits per business day**

### Top States
1. New York — 1,021 federal filings
2. Florida — 961 (nearly doubled from 2024)
3. Illinois — 585 (746% increase from 2024)
4. California — 2,650+ state court filings, $5.15M record settlement

### Settlement Economics
| Type | Typical Range |
|---|---|
| Demand letter | $1K-$25K (median $4K) |
| Out-of-court settlement | $25K-$150K (avg $30K) |
| Court judgment | $55K-$150K (avg $85K) |
| Class action | $225K-$6M+ |
| Legal defense (no damages) | $5K-$125K |

### Landmark Cases (2025-2026)
- **Fashion Nova ($5.15M):** DOJ blocked settlement for lacking concrete remediation, no monitoring, disproportionate attorney fees. DOJ demands: specific WCAG criteria, documented testing, ongoing monitoring.
- **Home Depot ($65K + operational):** In-store payment terminals must add audio/tactile access within 4 years.
- **Pearson Education ($150K):** Employee platform accessibility; 3-year consent decree with web accessibility consultant.
- **American Airlines ($200K):** Screen reader accommodation; must integrate WCAG into new reservation software.

### DOJ Enforcement Signals
- **April 2026 Title II deadline** extended to April 2027 (≥50K pop. entities) / April 2028 (smaller)
- **WCAG 2.1 Level AA** remains the mandated technical standard
- DOJ opposes "paper compliance" — vague promises without concrete steps fail
- Quarterly monitoring plans becoming standard
- Overlay widgets **rejected** — FTC fined AccessiBe $1M in January 2025 for false compliance claims
- **38.5% of sued businesses already had accessibility widgets** in place

### Pro Se AI Lawsuits
- Federal pro se filings up **40% year-over-year**
- ChatGPT, Copilot, Gemini enabling zero-cost ADA complaint drafting
- Barrier to filing has effectively disappeared

### Impact on Buyer App
- **E-commerce is the #1 targeted industry** (78% of lawsuits)
- Must have: documented WCAG 2.1 AA audit, remediation tracking, quarterly monitoring
- Accessibility widgets alone are insufficient — courts reject them
- Maintain compliance documentation for legal defense
- If serving US + EU markets: dual ADA/EAA exposure

---

## 5. Design Token Standards — W3C DTCG Specification

### Current State
**Design Tokens Format Module 2025.10** — first stable version published October 28, 2025 by the W3C Design Tokens Community Group (DTCG). Candidate Recommendation status. Considered stable for production use.

### Specification Highlights
- **JSON-based** format for exchanging design tokens between tools
- **Vendor-neutral** — no single vendor controls the format
- Supports **theming and multi-brand** (light/dark, accessibility variants, brand themes)
- **Modern color spaces:** Display P3, Oklch, all CSS Color Module 4 spaces
- **Rich token relationships:** inheritance, aliases, component-level references
- **Cross-platform:** one token file → iOS, Android, web, Flutter code
- **Extensions mechanism:** vendor-specific data preserved across tools

### Three Modules
1. **Format Module** — JSON structure for token files
2. **Color Module** — color type definitions and value formats
3. **Resolver Module** — token value resolution logic

### Tool Adoption
**Already supporting/implementing:**
- Style Dictionary (reference implementation)
- Tokens Studio
- Terrazzo
- Penpot
- Figma
- Sketch
- Framer
- Knapsack
- Supernova
- zeroheight

### Key Token Types
Tokens defined with `$type` property: `color`, `dimension`, `fontFamily`, `fontWeight`, `duration`, `cubicBezier`, `number`, `strokeStyle`, `transition`, `gradient`, `shadow`

### Impact on Buyer App
- Adopt DTCG format for design token architecture
- Enables single source of truth for light/dark themes, brand variants
- Cross-platform token pipeline (web + mobile apps)
- Accessibility variant tokens (high contrast, large text) natively supported
- Tool interoperability reduces design-dev drift

---

## 6. Design System Maturity — 2025-2026

### Material Design 3 / M3 Expressive (Google)
**May 2025:** M3 Expressive launched — evolution of Material 3, not a replacement.

Key accessibility features:
- **Dynamic color** designed to meet accessibility contrast by default via tonal palettes
- **Color roles** enforce accessible contrast (on-primary, on-primary-container, etc.)
- **Typography accessibility:** adaptive type scale, font size categories scale across devices
- **Foldable/large screen** accessibility guidance
- **Motion physics:** spatial + effects springs (must respect `prefers-reduced-motion`)
- **18,000+ participant research** — expressive designs scored higher on usability, spotted key UI elements 4x faster

### Carbon Design System (IBM)
- **Accessibility-first philosophy** — follows IBM Accessibility Checklist (WCAG AA, Section 508, European standards)
- All components follow perceivable, operable, understandable principles
- **Keyboard focus visible and intuitive** by default
- **Theme tokens** maintain WCAG AA contrast
- **Reduced-motion** settings respected out of the box
- Higher default contrast than Material with fewer manual tweaks needed
- Active issue: screen reader readonly status announcement gaps (June 2026)

### Shopify Polaris 2025
- Continued focus on accessibility testing in component library
- Token-based theming aligned with DTCG patterns
- WCAG 2.1 AA compliance across components

### Design System Accessibility Comparison
| Feature | Material 3 | Carbon | Polaris |
|---|---|---|---|
| Accessibility-first | Adaptive (needs tuning) | Built-in | Token-driven |
| Default contrast | Meets AA via tokens | Exceeds AA | Meets AA |
| Reduced motion | Respect preference | Respect preference | Respect preference |
| Screen reader | Good with ARIA | Excellent, thorough | Good |
| Dark mode | Dynamic color tokens | Theme tokens | Token-based |
| WCAG compliance | Requires developer input | Fewer manual steps | Token-enforced |

### Impact on Buyer App
- Design system should encode accessibility at token level (contrast, spacing, target size)
- Components should ship accessible defaults, not require post-hoc fixes
- Adopt DTCG-compatible token architecture for cross-platform consistency
- Accessibility testing built into component lifecycle

---

## 7. Color & Contrast — APCA vs WCAG 2.x

### WCAG 2.x Contrast (Current Legal Standard)
- **Formula:** (L1 + 0.05) / (L2 + 0.05) — relative luminance ratio
- **Thresholds:** 4.5:1 body text, 3:1 large text (AA); 7:1 / 4.5:1 (AAA)
- **Polarity-blind:** identical ratio for dark-on-light and light-on-dark
- **Binary:** one threshold per text size (normal/large only)
- Referenced by ADA, EAA, Section 508 — **the legal standard today**

### APCA (WCAG 3 Candidate)
- **Signed Lc value** (−108 to +106): polarity-aware
- **Font-size/weight lookup tables** — not binary thresholds
- **Perceptual lightness curve** — compresses high end, expands mid-tones
- Better predicts real readability, especially for **dark mode**

### APCA Thresholds (Bronze Simple Mode)
| Lc | Use Case |
|---|---|
| Lc 90 | Preferred for body text (14-16px/400) |
| Lc 75 | Minimum for body text (18px/400, 16px/500+) |
| Lc 60 | Content text, not body (24px/400, 16px/700) |
| Lc 45 | Large/heavy text (36px/400, 24px/700), non-text UI |
| Lc 30 | Absolute floor for any text (placeholder, disabled) |
| Lc 15 | Invisibility threshold — treat as invisible |

### Where They Disagree
1. **Dark mode:** WCAG 2 treats #fff-on-#1A1A2E and #1A1A2E-on-#fff identically (15.83:1). APCA scores them differently (~+93 vs ~-101). **Dark mode body text often fails APCA while passing WCAG.**
2. **Mid-tone tints:** #767676 on #fff passes WCAG 2 AA (4.54:1) but fails APCA for body text (Lc 71.6 < Lc 75).
3. **Large bold display:** Can fail WCAG 2 AA (below 4.5:1) yet be perfectly readable per APCA.
4. **Symmetry assumption:** WCAG 2 is symmetric; human vision isn't.

### Practical Recommendation
- **WCAG 2 AA** → legal compliance documentation
- **APCA** → design QA, especially for dark mode
- **Audit both** — when WCAG passes but APCA flags caution, users will notice
- **Dark mode:** lean on APCA — WCAG 2 is least reliable on light-on-dark pairs
- APCA not legally binding yet — WCAG 3 target date 2028-2030

### Impact on Buyer App
- Use WCAG 2 AA as legal floor
- Run APCA checks for dark mode palette — especially body text
- Don't just invert light palette for dark mode — APCA Lc values change
- Document both WCAG ratios and APCA Lc values in design system
- Brand colors need dark-mode variants built at palette creation, not retrofitted

---

## 8. Motion & Animation — prefers-reduced-motion

### WCAG Requirements
| SC | Level | Requirement |
|---|---|---|
| 2.2.2 Pause, Stop, Hide | A | Auto-playing motion >5s beside other content must have pause/stop/hide control |
| 2.3.1 Three Flashes | A | No content flashes >3 times/second |
| 2.3.3 Animation from Interactions | AAA | Non-essential interaction-triggered motion must be disableable |

### prefers-reduced-motion
- CSS media feature exposing OS "Reduce Motion" setting
- Values: `reduce` (user wants less motion), `no-preference`
- ~25% of iPhone users have it enabled (Apple 2021 data)
- Supported across all modern browsers since January 2020

### Implementation Patterns

**Pattern 1: Global Safety Net (retrofit)**
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```
Use `0.01ms` not `0` — keeps `animationend` events firing for JS cleanup.

**Pattern 2: Opt-in (recommended for new work)**
```css
@media (prefers-reduced-motion: no-preference) {
  .card { animation: slide-in 0.4s ease-out; }
}
```
Motion runs only when user has NOT asked for less.

**Pattern 3: JavaScript**
```js
const query = window.matchMedia('(prefers-reduced-motion: reduce)');
function applyMotionPreference() {
  if (query.matches) { /* skip/shorten animations */ }
  else { /* run rich motion */ }
}
applyMotionPreference();
query.addEventListener('change', applyMotionPreference); // live response
```

### Common Mistakes
- **Ignoring the setting entirely** — most common failure
- **Nuking all motion** — "reduce" means less, not frozen; use fades instead of hard cuts
- **Only guarding CSS** — JS/WAAPI/GSAP animations need `matchMedia` check
- **Motion as only signal** — error shake must have text equivalent too
- **Infinite loops under reduce** — `animation-duration: 0.01ms` with `animation-iteration-count: infinite` causes rapid flicker

### Design System Architecture
- Global reset layer (universal) + restoration layer (essential animations only)
- Essential motion: focus indicators, loading spinners, state changes → express as opacity/instants
- Decorative motion: parallax, page transitions, hero animations → disable under reduce
- Design system tokens: `motion` prop or theme token set by app root provider

### Impact on Buyer App
- All animations must respect `prefers-reduced-motion`
- Cart add/remove transitions, page transitions, skeleton shimmers need reduced variants
- Swipe gestures: provide button alternatives
- Auto-playing hero/banner: pause control required
- Add Playwright/Lighthouse CI assertion for reduced-motion compliance

---

## 9. Inclusive Design — Dyslexia, Cognitive Load, Neurodiversity

### Dyslexia Fonts — Evidence-Based Position
**OpenDyslexic:** Mixed research. 2018 study found it performed **substantially worse** than Arial for word reading (effect size -88.65%). Strong subjective preference but no objective reading speed gains.

**Better alternatives (evidence-backed):**
| Font | Designed For | Evidence |
|---|---|---|
| **Atkinson Hyperlegible** | Character disambiguation for low vision | Strong for low vision; helps dyslexia indirectly |
| **Lexend** | Faster reading via wider proportions | Stronger WPM studies than OpenDyslexic |
| **Standard sans-serif** (Arial, Helvetica, Verdana) | General readability | Consistent baseline; eye-tracking studies support |
| **Comic Neue** | Friendlier Comic Sans alternative | Anecdotal popularity with dyslexic readers |

**Expert consensus:** Dyslexia is language-based, not vision-based. Font choice matters less than **spacing, line height, alignment, and contrast**.

### WCAG 2.2 SC 1.4.12 Text Spacing — Mandatory Minimums
When user applies text spacing overrides:
- **Line height:** ≥ 1.5× font size
- **Paragraph spacing:** ≥ 2× font size
- **Letter spacing:** ≥ 0.12× font size
- **Word spacing:** ≥ 0.16× font size

### Typography Best Practices (Evidence-Based)
- **Body size:** 16px minimum, 17-18px preferred
- **Line height:** 1.5× minimum (reduces inter-line interference)
- **Line length:** 60-80 characters per line (500-700px at 16px)
- **Alignment:** Left-aligned (ragged right) — justified text creates "rivers" harmful to dyslexic readers
- **Font choice:** Familiar sans-serif with good x-height, open apertures, distinct characters

### Cognitive Load & Neurodiversity Design
~10-20% of global population is neurodivergent (ADHD, autism, dyslexia, dyscalculia).

**Key principles:**
- **Reduce cognitive load:** simple, organized designs using Gestalt principles
- **Clear, direct language** across product
- **Reduce guesswork:** clear instructions, info tips on form fields
- **Avoid unnecessary time limits**
- **Visual cues** with icons + colors alongside text
- **Consistency** in navigation and interaction patterns
- **Progressive disclosure** — don't overwhelm with options

### Reading Preferences Panel (Best Practice)
Instead of "dyslexia mode" (requires self-identification), offer a **Reading Preferences** panel:
- Typeface choice (system, humanist sans, OpenDyslexic)
- Letter/word spacing controls
- Line height adjustment
- Background tints (cream, soft pastels to reduce glare)
- Applied through semantic text styles (one setting restyles app)
- **Frame without diagnosis** — serves everyone without disclosure toll

### Impact on Buyer App
- Text spacing overrides must not break layout (WCAG 1.4.12)
- Body text ≥ 16px, line height ≥ 1.5
- Left-aligned product descriptions
- Reading preferences panel for long-form content (order details, terms)
- Reduce cognitive load in checkout: clear steps, minimal options per screen
- Consistent navigation patterns across buyer flows

---

## 10. Testing & Tooling — axe-core, Lighthouse, CI

### axe-core 4.13.0 (August 2026)
**Major release** — biggest change in years:
- **ElementInternals support** — first accessibility tool to support this web standard (with RedHat, Adobe)
- New Swedish and Finnish translations
- **10 false positives closed** (all critical ones)
- 13 updates for latest web standards
- ~100 rules across WCAG and best-practice tags

**Release cadence:** minor every 3-5 months, security updates for 18 months.

### Lighthouse Accessibility
- **Powered by axe-core** under the hood — inherits coverage AND blind spots
- Score is weighted binary pass/fail aggregate — **100 ≠ WCAG compliant**
- Manual audits (keyboard, focus order, screen-reader meaning) never affect score
- **SSR gotcha:** must audit rendered, hydrated page — not static shell

### axe-core vs Lighthouse CI for PR Gating

| Decision Axis | axe-core | Lighthouse CI |
|---|---|---|
| **Verdict stability** | Identical across 5 runs | 2 of 5 may flip |
| **Failure specificity** | Rule ID, impact, CSS selector, outer HTML | Audit name + report link |
| **Policy granularity** | Per rule + impact level | Per audit state + category score |
| **Cost per URL** | ~2.8s, one page load | ~31s, 3 runs to stabilize |

**Recommendation:** axe-core as **blocking check**, Lighthouse CI as **advisory trend signal**.

### CI Configuration Pattern
```js
// axe-gate.mjs — block on serious + critical
const results = await axe.run(page, {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] }
});
const blocking = results.violations.filter(v => 
  ['critical', 'serious'].includes(v.impact)
);
process.exit(blocking.length > 0 ? 1 : 0);
```

```js
// lighthouserc.js — advisory trend
module.exports = {
  ci: {
    collect: { url: ['http://localhost:3000/'], numberOfRuns: 3 },
    assert: { assertions: {} }, // empty — never block
    upload: { target: 'temporary-public-storage' }
  }
};
```

### Testing Architecture
1. **axe-core in CI** — deterministic, blocks merges on serious/critical
2. **Lighthouse CI** — trend signal, `continue-on-error: true`
3. **Playwright a11y tests** — custom assertions for reduced-motion, focus management
4. **Manual testing** — keyboard navigation, screen reader (VoiceOver/NVDA), real user testing
5. **Linter** — axe-linter VSCode extension for catching issues in code review

### Key Gaps (What Automated Tools Miss)
- Keyboard operability and focus order
- Screen reader semantic meaning
- Logical reading order
- Live region timing
- Real user cognitive load
- `prefers-reduced-motion` compliance (custom Playwright assertion needed)

### Impact on Buyer App
- Add axe-core as CI gate (serious/critical blocking)
- Add Lighthouse CI for trend tracking (non-blocking)
- Custom Playwright test: `prefers-reduced-motion` compliance
- Manual keyboard + screen reader testing for checkout flow
- axe-linter in VSCode for developer feedback
- Track accessibility regression over sprints via Lighthouse scores

---

## Summary: Priority Actions for Buyer App

### Immediate (WCAG 2.2 AA Compliance)
1. **Audit all interactive elements** for 24×24px minimum target size
2. **Implement scroll-padding** for sticky nav to prevent focus obscuring
3. **Add single-pointer alternatives** for swipe/drag gestures
4. **Test text spacing overrides** — SC 1.4.12 compliance
5. **Ensure login** doesn't require CAPTCHA without alternative
6. **Consistent help/contact** location across all screens

### Design System Level
7. **Adopt DTCG token format** for cross-platform consistency
8. **Encode accessibility at token level** — contrast, spacing, target size, motion
9. **Dark mode palette** — validate with both WCAG 2 AA and APCA
10. **prefers-reduced-motion** — global reset + restoration pattern
11. **Typography:** 16px body, 1.5× line height, left-aligned, 60-80 CPL

### Compliance & Legal
12. **Document WCAG 2.1 AA audit** with specific violations and remediation
13. **Quarterly monitoring plan** — courts require ongoing testing
14. **EAA compliance** — publish accessibility statement for EU markets
15. **No reliance on overlay widgets** — FTC enforcement precedent

### Testing Infrastructure
16. **axe-core in CI** — blocking gate on serious/critical violations
17. **Lighthouse CI** — trend dashboard (non-blocking)
18. **Playwright a11y tests** — reduced-motion, focus management, keyboard nav
19. **Manual testing** — screen reader + keyboard for checkout flow

### Forward-Looking
20. **Track WCAG 3.0** — design for process-level conformance now
21. **APCA as design QA** — especially for dark mode
22. **Neurodiversity considerations** — reduce cognitive load, reading preferences
23. **ElementInternals** — axe-core 4.13 supports it; use for custom components

---

## Sources
- W3C WCAG 2.2 Recommendation (October 2023, updated December 2024)
- W3C WCAG 3.0 Working Draft (March 3, 2026)
- DTCG Design Tokens Specification 2025.10
- EU Directive 2019/882 (European Accessibility Act)
- EN 301 549 V4.1.0 (June 2026)
- Seyfarth Shaw ADA Title III Report (2025)
- UsableNet ADA Lawsuit Tracker (2025-2026)
- AudioEye 2026 Web Accessibility Litigation Report
- axe-core CHANGELOG (v4.10-v4.13)
- Lighthouse CI documentation
- APCA documentation (git.apcacontrast.com)
- Material Design 3 Expressive (May 2025)
- Carbon Design System accessibility guidelines
- W3C Media Queries Level 5 (prefers-reduced-motion)
- Journal of Research in Reading (2018) — OpenDyslexic study
- British Dyslexia Association typography guidance
- LogRocket inclusive design guide (July 2026)
