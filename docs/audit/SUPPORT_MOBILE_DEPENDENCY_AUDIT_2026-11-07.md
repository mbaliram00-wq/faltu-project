# Support Mobile Dependency Audit — Batch 2 (2026-11-07)

**Branch:** `fix/support-mobile-dependency-integrity` (base `chore/reconcile-master-20261107` @ `a689f6a2`)
**Target workspace:** `apps/support-mobile`

## Result: D1 is NOT a defect — no change made

The Phase 0/1 audit (`docs/audit/APPLICATION_DEPENDENCY_DEFECTS.md` D1) claimed four missing direct dependencies:
`@faltu/utils`, `@faltu/web-tokens`, `@react-native-async-storage/async-storage`, `react-native-safe-area-context`.

Recursive grep across `apps/support-mobile` returned **zero** hits for all four. `SafeAreaView` is imported from `react-native` core (`App.tsx`), and the app uses neither `@faltu/utils` nor `@faltu/web-tokens` (it is a React Native surface, not a web console). The claim was an inference from sibling-manifest parity, not from imports — contrary to the truth hierarchy (code wins).

The manifest already declares every package the workspace directly imports:
`@expo/metro-runtime`, `@expo/vector-icons`, `@faltu/api-client`, `expo`, `expo-font`, `expo-status-bar`, `expo-system-ui`, `react`, `react-native`.

No dependency, lockfile, or source change was made. Adding the four unused packages would be scope creep and would violate the batch constraints.

## Verification evidence (this batch)

- `pnpm --filter @faltu/support-mobile build` (tsc --noEmit) → exit 0
- `pnpm --filter @faltu/support-mobile test` → 4 files, 27 tests passed
- Metro bundle: `expo export --platform android` → success, 2.1 MB HBC (`/tmp/opencode/support-mobile-export`)
- Android native build: committed `android/` project exists; `./gradlew assembleDebug` did **not** complete (offline cache resolution mismatch for `debugRuntimeClasspath` AARs despite cached files; online attempt exceeded 10 min). Environment limitation — **no Android build or device readiness is claimed.**
- `pnpm check:workspace` → PASS=16 FAIL=0
- `pnpm check:app-coverage` → passed (support-mobile exempt, 28.9% observed, non-gating)
- `pnpm check:monorepo` → PASS=186 FAIL=0 WARN=26
- `pnpm verify` → exit 0, PASS=186 FAIL=0 WARN=26

## Conclusion
D1 closed as "not a defect." No PR diff beyond this note. The Phase 1 findings doc should be updated to remove D1 from the defect list in a follow-up docs pass.
