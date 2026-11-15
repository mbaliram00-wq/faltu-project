# Buyer-mobile UI/UX re-audit — 2026-11-15

## Scope and evidence

Reviewed the live `master` source after PR #236 merged as `752cc2031d3b11f4c0dae31dacc993cfeb636f32`. Read the buyer-mobile Home, Search, Product Detail, Cart, Checkout, Address Picker, LocationBar, NetworkBanner, theme/accessibility files, Maestro flows, and UX documentation.

This is a GitHub-source audit. No local checkout, Metro/backend session, Android emulator, physical device, screenshot review, TalkBack walkthrough, build or test command was available in this session. Findings below distinguish source presence from runtime proof.

## Executive assessment

The buyer-mobile architecture has useful foundations: distinct food/grocery contexts, catalog/search state separation, loading/empty/error handling, cart conflict confirmation, checkout recovery, address state handling, and accessibility identifiers. Do not replace these with a wholesale redesign.

The next quality gate is device-backed validation of the purchase funnel, address selection and accessibility. Current source and Maestro definitions alone cannot prove clipping, touch occlusion, keyboard overlap, screen reader order, or successful end-to-end navigation.

## Findings

### P1 — High-font and compact-screen validation is still incomplete
- PR #236 removed explicit 1.6x font scaling caps from the location bar and adjusted checkout/address text layout.
- A large-font address/checkout Maestro flow and wrapper exist, but issue #238 remains open and explicitly requires a controlled emulator run, screenshots at 1.8x, GPS-denied/no-address/long-locality cases, and a physical Android repeat.
- Impact: address selection and checkout are conversion-critical. A source-level selector contract does not prove the CTA remains visible or that long address lines do not overlap.
- Required: run the wrapper on a compact Android emulator at 1.8x, inspect both screenshots, verify CTA reachability, then repeat the critical path on a physical phone. Keep #238 open until artifacts are reviewed.

### P1 — Search voice language copy must not overstate Bhojpuri support
- SearchScreen maps both Hindi and Bhojpuri locales to the device recognizer locale `hi-IN`.
- Error copy supports unavailable language and fallback to typing, but the implementation does not demonstrate a Bhojpuri-specific recognition model or tested transcription quality.
- Impact: Bhojpuri-speaking users may interpret language selection as native support and get inaccurate product names/quantities.
- Required: describe Bhojpuri as an experimental Hindi-recognizer fallback until a representative Bhojpuri phrase set is tested. Preserve editable transcript, low-confidence confirmation, retry and typing fallback. Test common Bihar grocery/restaurant vocabulary and quantities before claiming support.

### P1 — Purchase funnel still needs end-to-end visual and interaction evidence
- The source already has cart conflict confirmation and a structured checkout; a new checkout redesign is not justified.
- The remaining risk is real rendering: keyboard overlap, long restaurant/product names, price/fee breakdown wrapping, quantity updates, address replacement, payment failure/retry and sticky CTA reachability.
- Required: targeted Maestro flows and screenshots for 320dp/compact widths, 1.0x and 1.8x font scale; verify loading, empty, API failure, offline, retry and double-tap prevention.

### P2 — Network banner reports service reachability, not device connectivity
- Network probe calls the Faltu `/health` endpoint. Its offline state can mean API unavailable, DNS/TLS/network failure, timeout or actual device offline.
- Impact: the banner can still leave the user without a clear distinction between connection and service outage.
- Required: use native connectivity state (e.g. NetInfo) alongside the API health probe; present distinct copy for device offline versus Faltu service unavailable. Keep API reachability separate from internet connectivity. Avoid more polling than necessary and test app foreground/background transitions.

### P2 — Home screen complexity needs measured decomposition, not a rewrite
- Home combines many responsibilities—feed composition, food filters, cart and reorder actions, live order strip, fee messaging, promo state and analytics—in a large screen module.
- Positive: source already uses HomeContext and dedicated components/shelf helpers; this is not a greenfield architecture.
- Required: extract only cohesive, independently testable sections when doing so removes meaningful coupling or enables regression tests. Do not split files solely to reduce line count.

### P1 — UX action plan is stale and should not drive implementation
- `docs/research/UX_ACTION_PLAN.md` contains older app paths and feature proposals mixed with items already implemented or removed.
- Impact: engineers can implement features against non-existent shells or duplicate existing functionality.
- Required: replace it with a status-based buyer-mobile backlog. Every row should name a real current file, status (shipped/partial/proposed/blocked/removed), evidence, acceptance criteria, risk and test command. Remove non-buyer vertical proposals from this buyer-only execution plan.

## Positive controls to preserve

- Home's food/grocery switch resets scroll position instead of leaving the shopper mid-feed.
- Home uses serviceability-aware messaging and avoids falsely promising that a city-level restaurant listing is deliverable to the selected address.
- Search has recent queries, voice failure states, filters, pull-to-refresh, result empty/error handling and a guarded suggestion call after a successful empty search.
- Cart conflict behavior asks before replacing the cart.
- Checkout already has a structured single-scroll confirmation; do not regress to a multi-step funnel without conversion evidence.
- Address selection exposes explicit test selectors and separate failure handling.
- Network banner no longer labels an API health failure as proof that the phone has no internet.

## Recommended execution order

1. Close the evidence gap in #238 with compact-emulator 1.8x screenshots and physical Android validation.
2. Run focused buyer funnel E2E: Home → Search/Product → Cart → Checkout → Address → Payment failure/retry.
3. Correct Bhojpuri voice-search disclosure and validate an India/Bihar vocabulary suite before marketing it as supported.
4. Split connectivity messaging into device network state and API health state.
5. Rewrite the buyer-mobile UX plan into a status/evidence/acceptance backlog and remove stale paths.
6. Only after the funnel is visually stable, consider bounded Home/Search component extraction.

## Verification and release gate

- GitHub PR #236 is merged. The merge itself does not prove current device accessibility.
- Issue #238 remains open.
- The commit workflow-run lookup returned no PR-triggered runs for the merge SHA. This is not proof of green CI.
- Do not claim emulator, physical-device, TalkBack, unit-test, typecheck or build success from this audit.
- Do not close #238 until emulator screenshots and physical Android evidence are attached and reviewed.
