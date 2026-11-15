# Buyer-mobile UX execution backlog — 2026-11-15

## Scope

Only the Faltu buyer mobile app for grocery / quick commerce and restaurant delivery. This is the current execution backlog for buyer-mobile UX. It is not a proposal catalogue and does not expand Faltu into dine-in, table booking or unrelated services.

Status is evidence-based: code on a draft PR is not shipped; an E2E definition is not a passing device test.

## Ranked work

| Priority | Area | Status | Evidence / current source | Acceptance criteria | Verification |
|---|---|---|---|---|---|
| P1 | Bhojpuri voice recognition honesty | **Implemented on draft PR #243; checks pending** | `apps/buyer-mobile/src/voice/locale.ts`, `apps/buyer-mobile/src/voice/useVoiceSession.ts`, `apps/buyer-mobile/src/screens/SearchScreen.tsx`; issue #241 | Disclose Hindi (India) recognizer fallback; every Bhojpuri transcript requires buyer review even at high ASR confidence; Hindi and English remain unchanged | `pnpm --filter @faltu/buyer-mobile test`, typecheck, then device ASR phrase suite |
| P1 | Address selection at 1.8× text | **Blocked on device validation** | `apps/buyer-mobile/.maestro/address/run-large-font.sh`; issue #238 | Seeded address selection, long locality/landmark, GPS denied/no address and successful selection; no clipping or overlap; checkout CTA reachable; restore font scale | Run on compact Android emulator, inspect captured screenshots, repeat on physical Android |
| P1 | Core purchase funnel | **Partially covered; runtime proof pending** | `apps/buyer-mobile/src/screens/HomeScreen.tsx`, `SearchScreen.tsx`, `ProductDetailScreen.tsx`, `CartScreen.tsx`, `CheckoutScreen.tsx`; existing Maestro suites | Home → search/product → cart → checkout → address → payment failure/retry; verify quantity, stock/price changes, cart replacement consent, keyboard, sticky CTA, retries and no duplicate submit | `pnpm --filter @faltu/buyer-mobile test`, `pnpm --filter @faltu/buyer-mobile test:tsx`, then serial Maestro on emulator and physical device |
| P1 | Global-search outlet eligibility | **Open issue; not changed in this slice** | Issue #199; search/store results path must preserve delivery eligibility rather than imply any listed outlet can serve the chosen pin | Only show eligible deliverable outlets as "delivering here"; unavailable/unknown stores must have honest labels and cannot imply delivery | Unit/contract tests plus GPS/serviceability E2E in multiple Bihar service zones |
| P2 | Device connectivity vs Faltu API health | **Deferred pending native dependency decision** | `apps/buyer-mobile/src/infrastructure/networkProbe.ts`, `apps/buyer-mobile/src/components/NetworkBanner.tsx`; buyer-mobile package currently has no NetInfo or Expo Network dependency | Distinguish device offline from API/DNS/TLS/service failure; keep probe bounded and avoid duplicate polling | Add approved native connectivity dependency with lockfile update, test offline / API-down / slow / foreground-resume |
| P2 | Home screen decomposition | **Deferred; avoid cosmetic refactor** | `apps/buyer-mobile/src/screens/HomeScreen.tsx` already consumes HomeContext and dedicated shelf/components | Extract only cohesive sections with independent tests and demonstrable reduction in coupling | Before/after module tests, screen layout contract tests, profiler evidence |
| P2 | UX roadmap hygiene | **This backlog is now canonical for buyer-mobile execution** | `docs/research/UX_ACTION_PLAN.md` remains a broad multi-app proposal catalogue | Do not implement proposal rows from the broad document without checking current code and explicit product status | Update this backlog with each verified change; source code remains truth |

## Commands

From the repository root:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
apps/buyer-mobile/.maestro/run-all.sh
```

The Maestro command requires a booted Android emulator plus the local monolith and Metro setup documented in `apps/buyer-mobile/.maestro/README.md`. It has not been run as part of this source-only GitHub session.

## Merge gates

- Do not merge PR #243 until current-head buyer-mobile tests and typecheck execute and pass.
- Do not close #238 until emulator screenshots at 1.8× and physical Android validation are attached and reviewed.
- Do not claim Bhojpuri ASR support from locale mapping alone; native-speaker phrase accuracy needs measurement on supported Android devices.
- Do not introduce network dependencies without updating the workspace lockfile and validating Expo SDK compatibility.
- Keep the buyer experience limited to food delivery and grocery / quick commerce.
