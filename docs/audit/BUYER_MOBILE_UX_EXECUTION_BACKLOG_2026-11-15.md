# Buyer-mobile UX execution backlog — 2026-11-19 update

## Scope

Only Faltu buyer mobile for restaurant delivery and grocery / quick commerce. No dine-in, table booking or unrelated services.

Status is evidence-based: code on a draft PR is not shipped; an authored test is not a passing test; a defined Maestro flow is not proof of a passing device run.

## Ranked remaining work

| Priority | Area | Status | Evidence / current source | Acceptance criteria | Verification |
|---|---|---|---|---|---|
| P1 | Global-search outlet eligibility | **Implemented in source on draft PR #283; runtime proof pending** | `apps/buyer-mobile/src/state/SearchContext.tsx`, `screens/SearchScreen.tsx`, `utils/searchOutletAvailability.ts`; issue #199 | Each outlet is checked for the exact selected pin; city-scope/missing/error responses remain unknown; stale-pin responses cannot replace current state; product quick-add stays disabled until exact-store availability is confirmed; unknown results have a targeted retry which does not re-run catalog search; quote/checkout remain the authoritative gate | Unit/source tests authored. Still run buyer-mobile tests/typecheck, search GPS/serviceability tests and Food/Grocery E2E in multiple Bihar service zones. Keep issue #199 open until verified. |
| P1 | Core purchase funnel | **Partially covered; execution blocked by GitHub Actions runner allocation and no device session** | `HomeScreen.tsx`, `SearchScreen.tsx`, `ProductDetailScreen.tsx`, `CartScreen.tsx`, `CheckoutScreen.tsx`; existing Maestro suites | Home → search/product → cart → checkout → address → payment failure/retry; verify quantity, stock/price changes, cart replacement consent, keyboard, sticky CTA, retries and no duplicate submit | Run `pnpm --filter @faltu/buyer-mobile test`, `test:tsx`, `build`; then serial Maestro on emulator and physical Android. Not run in this connector-only session. |
| P1 | Address selection at 1.8× text | **Blocked on device validation** | `apps/buyer-mobile/.maestro/address/run-large-font.sh`; issue #238 | Long Bihar locality/landmark, GPS denied/no saved address, successful selection; no clipping/overlap; checkout CTA reachable; restore device font scale | Run on compact Android emulator, inspect screenshots, repeat on a physical Android device. Flow exists; not executed here. |
| P1 | Bhojpuri voice recognition honesty | **Implemented on draft PR history; native-speaker and device review pending** | `apps/buyer-mobile/src/voice/locale.ts`, `useVoiceSession.ts`, `SearchScreen.tsx`; issue #241 | Disclose Hindi (India) recognizer fallback; every Bhojpuri transcript requires buyer review even at high ASR confidence; do not claim Bhojpuri-specific ASR | Native-speaker review and on-device phrase accuracy suite required. |
| P2 | API reachability and retry | **Improved in source on draft PR #283; true device connectivity distinction deferred** | `infrastructure/networkProbe.ts`, `components/NetworkBanner.tsx`, `App.tsx`, `ProductDetailScreen.tsx` | UI says API unreachable rather than asserting device offline; slow API and unreachable API remain distinct; buyer can retry the bounded health check; status and retry copy localized | Probe/banner tests authored. True device-offline vs DNS/TLS/backend separation requires a selected Expo Network or NetInfo dependency, lockfile change, Expo SDK compatibility checks and permission/network fault tests. No such dependency is currently installed. |
| P2 | Long-catalog/Home performance | **Benchmark before refactoring** | Search uses `FlatList`; Grocery Store Detail uses `SectionList`; Home remains a `ScrollView` with nested lists/grids and a capped initial restaurant directory | Measure realistic catalog/store sizes, memory, frame drops, first useful content and image work on low-end Android. Only then virtualize the Home shelves or tune batch/window/cache settings. Do not replace list structures without profiler evidence. | Capture baseline and after screenshots/profiles; test large catalog, rapid service-mode switch and low-memory device. Not measured in this session. |
| P2 | Buyer Web responsive visual QA | **Pending browser validation** | `apps/buyer-web` and PR #283 web changes | Food/Grocery routes fit mobile and desktop widths; keyboard/focus, errors, loading, checkout and tracking states remain clear | Run web build/tests plus browser QA at narrow/mobile and desktop viewports. No browser session available in this connector-only session. |
| P2 | Home decomposition | **Deferred; avoid cosmetic refactor** | `apps/buyer-mobile/src/screens/HomeScreen.tsx` already consumes HomeContext and dedicated shelf/components | Extract only cohesive sections with independent tests and demonstrable reduction in coupling | Before/after module tests and profiler evidence. |
| P2 | Localization completion | **Provider wiring/key parity in PR; human review pending** | `apps/buyer-mobile/src/i18n/account.ts`, Buyer Web locale provider; execution note in `BUYER_SWIGGY_INFORMED_UX_EXECUTION_2026-11-19.md` | No untranslated high-frequency action/error/permission state; Bhojpuri wording reviewed by a native speaker; do not claim Maithili/Urdu until complete catalogs/layout QA exist | Dictionary parity is source-level only; review copy on real devices and run all locale journeys. |

## Exact verification commands

From the repository root:

```bash
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm --filter @faltu/buyer-web test
pnpm exec eslint apps/buyer-mobile
apps/buyer-mobile/.maestro/run-all.sh
```

The Maestro suite requires a booted Android emulator, local monolith and Metro setup documented in `apps/buyer-mobile/.maestro/README.md`. None of these local commands or device suites were executed in this GitHub connector session.

## CI blocker

The current PR #283 head `97c18109f0e090d39fdc25dbd3b2bf8e25901ea5` triggered CI run [44481978319](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978319), Security [44481978331](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978331), and Mobile CI [44481978323](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44481978323). The workflows report failure, but representative Gate, Integration, Buyer Mobile typecheck/test, Buyer Android build and Security jobs returned empty step arrays; log downloads returned `BlobNotFound`. No repository command execution is evidenced. This is consistent with the repository-wide runner-allocation issue #54; it is not a source-level failure diagnosis and not a pass.

Do not weaken required checks or merge PR #283 until the owner-side Actions policy/hosted-runner/billing/scheduler issue is resolved and the current-head checks actually execute.

## Merge gates

- Keep PR #283 in draft until current-head native/web build, tests, lint and integration checks execute and pass.
- Keep issue #199 open until global-search eligibility is verified in device/web flows, including GPS denied, API failure, stale location and multiple outlet radii.
- Do not close #238 until 1.8× emulator screenshots and physical Android validation are attached and reviewed.
- Do not claim Bhojpuri ASR support from locale mapping; the current recognizer falls back to Hindi (India).
- Do not add connectivity dependencies without an explicit SDK compatibility decision, lockfile update and fault-injection tests.
- Keep the buyer experience limited to restaurant delivery and grocery / quick commerce.
