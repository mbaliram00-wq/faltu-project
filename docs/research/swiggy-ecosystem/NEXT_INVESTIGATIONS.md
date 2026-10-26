# Next Investigations (Swiggy Ecosystem)

## Blocked (cannot proceed from this environment)
1. **Java decompilation** — jadx not configured (`REA_JADX_MCP_JAR`). Install jadx 1.5.x + set env, then re-run `inspect_android_package` on all 4 APKs for code-level flows.
2. **Resource decoding** — apktool not configured (`REA_APKTOOL_COMMAND`). Needed for strings.xml, layouts, navigation graphs.
3. **Consumer web journeys** — `www.swiggy.com` behind AWS WAF challenge. Need an Indian egress IP / real browser session / Playwright with stealth, or a user-provided HAR.
4. **Instamart web** — location-gated; needs a city route slug or geolocation-accepted browser session.
5. **Dineout web** — connection failed; retry or use partner portal.
6. **Engineering blog** — `bytes.swiggy.com` timed out; retry.
7. **Frida runtime** — not yet checked (`list_frida_devices`); needed for dynamic behavior if static insufficient.

## Missing artifacts (user action)
8. Install on device: Choice Delivery Partner, Instamart standalone, Toing, Dineout, CREW (only main + partner + delivery + vendor currently installed).
9. iOS partner app ("Swiggy Owner") not analyzable without macOS tooling (Mach-O) — Ghidra can open Mach-O; pull IPA if available.

## REA tasks once blockers resolved
10. Open each base.apk with `open_binary` + `inspect_artifact` (member inventory) — already possible; do for partner/delivery/vendor to confirm DEX counts and asset lists.
11. `trace_android_references` on key classes (e.g., `in.swiggy.android.activities.HomeActivity`, `MenuV2Activity`) for navigation graph.
12. `project_android_application_graph` from inspect evidence for component graph.
13. `capture_adb_screen` + `read_adb_logcat` for unauthenticated flows (home, search, menu, cart) once user installs and unlocks device.
14. `export_evidence_bundle` to persist all evidence to `docs/research/swiggy-ecosystem/evidence/` for traceability.
15. Runtime: start each app via `start_adb_app`, capture screens, stop; logcat filtered to package.

## Unanswered questions
- Order state machine exact transitions and cancellation policy logic.
- Substitution UX and picker-level substitution.
- Payment state machine and refund automation.
- Dispatch rider assignment algorithm (only host names observed).
- ETA model (likely Valhalla/OSRM? unknown).
- Search ranking and personalization.
- Serviceability radius and city detection.
- Partner onboarding KYC flow details.
- Rider earnings/incentive structure.
- Dineout reservation and bill-pay flow.
- Swiggy One membership lifecycle.
- Toing positioning and feature delta vs main app.
- CREW travel integration.
- Instamart standalone vs in-app feature delta.

## Checklist status (Phase 0–8)
- Phase 0 environment: ✅ complete (REA 207 tools; adb device; Ghidra/Hopper; jadx/apktool missing; WAF block).
- Phase 1 inventory: ✅ partial (4 apps deep; 7 more store-only).
- Phase 2 research plan: ✅ complete (this doc set).
- Phase 3 app investigation: 🟡 partial (main + 3 apps static; no decompilation).
- Phase 4 customer journeys: 🟡 partial (static component-derived; web blocked).
- Phase 5 partner/delivery: 🟡 partial (static; no runtime).
- Phase 6 system architecture: 🟡 inferred (hosts + components; backend unknown).
- Phase 7 UX benchmark: 🟡 partial (store reviews + ratings; no runtime metrics).
- Phase 8 Faltu gap matrix: ✅ complete (initial version).