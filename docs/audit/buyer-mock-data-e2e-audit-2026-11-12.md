# Buyer mock-data and E2E audit — 2026-11-12

**Status: Audit findings recorded; no buyer application behavior changed in this pass.**  
**Scope:** buyer-mobile mock/data boundaries, buyer-app domain shell, buyer-web mock/fallback surfaces, Maestro buyer E2E fixtures and orchestration.

## Findings

| ID | Severity | Area | Evidence / risk | Recommendation |
|---|---|---|---|---|
| BUYER-MOCK-01 | P1 | Offline cart replay | `CartProvider.replayQueue` drains the entire AsyncStorage queue before replay. On a transient network failure, it re-enqueues only the failed operation and continues processing later operations. Queue order can therefore be violated (for example, an add is re-queued while a later remove or setQty is applied). Re-enqueued operations also omit the original `idempotencyKey`. | Replay in FIFO order; on the first network failure, preserve the failed operation and all remaining operations without executing later ones. Preserve idempotency keys. Add interrupted-replay and exactly-once retry tests. |
| BUYER-MOCK-02 | P1 | E2E target isolation | `scripts/e2e-fixtures.mjs`, `scripts/e2e-buyer.sh`, and `.maestro/grocery/stock.mjs` accept `API_URL` and call mutating endpoints but have no buyer-specific target guard. The existing guard introduced in the seed hardening work is not invoked here. | Apply a local/test-target policy before every E2E mutation, with explicit remote opt-in and production denial. Keep health checks read-only. |
| BUYER-MOCK-03 | P1 | Shared buyer fixtures | Most flows use one seeded buyer id and clear the server cart before each flow. This resets only cart state; orders, addresses, sessions, notifications and other buyer-owned records may persist between runs. Fresh-account support exists but is not integrated into the default journey runner. | Prefer run-scoped accounts and unique tags for journeys that assert account history or ownership. Explicitly declare which flows intentionally use the seeded buyer and what they reset. |
| BUYER-MOCK-04 | P1 | Fake backend signing key | `.maestro/search/bin/fake-backend.mjs` hardcodes the Docker development JWT signing secret and can mint a valid bearer token for the seeded buyer. Its current scope is local E2E and the docs say the token is not verified while the fake is running, but committing a shared signing secret expands its exposure and reuse risk. | Replace with an ephemeral per-run secret shared with the isolated test backend, or use an unsigned/non-auth fixture response only where the app never relies on token verification. Ensure the value is never a deployable secret. |
| BUYER-MOCK-05 | P2 | Offline E2E coverage | Maestro docs explicitly mark offline cart E2E blocked by unreliable emulator network cutting; current coverage is a queue unit test. The unit tests validate coalescing but not provider replay ordering, queue restoration after app termination, auth/account switching, or retry idempotency. | Add deterministic fetch/network injection tests around CartProvider replay and test the physical device's airplane-mode path separately. |
| BUYER-MOCK-06 | P2 | Offline API stub | `.maestro/home/offline-api-stub.mjs` returns a fixed fake token `e2e-offline-stub`; it is a test-only runner preflight/fixture stub, not a usable authenticated token. Its contract is implicit. | Assert the app never receives this token as valid auth, and document this as a preflight-only stub. Consider returning a structured 503 for non-fixture routes. |
| BUYER-MOCK-07 | P2 | API base URL fallback | Buyer-mobile `apiBaseUrl.ts` falls back to `http://localhost:3000` when `EXPO_PUBLIC_API_URL` is absent. That is convenient locally but unsafe as a generic production fallback: a misconfigured production build may ship a loopback endpoint rather than failing configuration validation. | Fail closed for production/release builds when API URL is missing or not HTTPS; allow localhost only for explicit development builds. Add build-variant tests. |
| BUYER-MOCK-08 | P2 | Test coverage / test runner split | Buyer-mobile uses a separate `vitest.tsx.config.ts` for `*.test.tsx`; historical QA/lessons show root test runs can miss app-specific environment failures. | Require app-local `pnpm --filter @faltu/buyer-mobile test`, `test:tsx`, and `build` on every buyer-mobile change. Keep test-catalog sync in the same PR. |

## Positive controls verified from source

- Buyer mobile's `useBuyerApi` calls the shared API client; no buyer mock API provider/fallback was found in the inspected bootstrap or API hook.
- `withRetry` retries only transient status/error cases; it does not fabricate responses.
- `ConfigProvider` falls back to declared default flags after backend failure; it does not synthesize catalog/order data.
- Buyer web promo offers are now API-backed according to the current buyer-data audit.
- Maestro runs serially under a lock, clears the seed buyer cart between ordinary flows, and has wrappers for controlled backend outage / recovery and stock setup/undo. These mitigate interference but do not create isolated accounts or isolated databases.

## Implementation update — 2026-11-12

Implementation follow-up is committed in this draft PR:

| Finding | Execution status | Change |
|---|---|---|
| BUYER-MOCK-01 | **Implemented; tests added** | Cart queue now retains each operation until acknowledgement, replays FIFO, stops at transient failures, preserves add idempotency keys and bodies, and uses queue IDs so a stale acknowledgement cannot erase a newer quantity target. HTTP 408/429/5xx after retry exhaustion are classified as retryable. |
| BUYER-MOCK-02 | **Implemented; tests added** | Added a shared buyer E2E target guard. Runner, buyer fixture script, stock/pin/cart fixture helpers and direct-mutation wrappers invoke it. Remote test endpoints require `ALLOW_REMOTE_E2E_TARGETS=yes`; `NODE_ENV=production` and documented `*.faltu.com` production hosts are always refused. |
| BUYER-MOCK-03 | **Partially implemented** | Dev E2E login and fixture commands accept a run-scoped buyer ID. The README documents creating a fresh buyer and restarting Metro with that ID. The shared seed buyer remains the fallback; full per-suite automatic provisioning and cleanup are not wired. |
| BUYER-MOCK-04 | **Implemented** | Removed the monolith's shared JWT signing secret and crypto signing code from the search fake backend. Its fixture endpoint returns a non-authenticating sentinel token. |
| BUYER-MOCK-05 | **Partially implemented** | Added queue-level replay, interruption, idempotency, concurrent-target and transient-status regression tests. Actual offline Maestro E2E remains blocked by emulator network-cut limitations. |
| BUYER-MOCK-06 | **Documented / constrained** | The offline API stub remains a runner preflight fixture on port 3999; its token is a sentinel, not a usable JWT. The app's backend outage is driven through the separate device API mapping. |
| BUYER-MOCK-07 | **Implemented; tests added** | Buyer release builds now require an absolute HTTPS API URL and reject loopback hosts. Missing URL fallback to localhost is development-only. |
| BUYER-MOCK-08 | **No code change required in this pass** | The separate buyer-mobile TSX test runner remains a required gate alongside the app's regular tests and build; execution evidence is still pending. |

**Important limitation:** this is source-level implementation only. No local workspace test, app build, CI test step, Maestro run, moto g85 session, or disposable backend integration was executed in this session. The regression tests are added but must still run successfully before merge. Shared seed-account history is still not fully isolated unless a run-scoped buyer is configured before Metro starts.

## Execution / verification limits

- Repository inspection was performed via GitHub source reads; no local checkout or local test execution was available in this session.
- No buyer application code, test fixtures or database records were modified by this audit report.
- Maestro E2E and moto g85 physical-device flows remain unverified in this session. Previous repository QA records explicitly mark backend-dependent E2E as not run.
- Do not interpret static audit findings as executed test results.

## Recommended fix order

1. Fix buyer E2E target guards before running mutating fixtures against configurable URLs.
2. Fix replay ordering/idempotency and add provider-level regression tests.
3. Isolate buyer accounts and inventory state per run; make seeded-buyer tests explicit.
4. Remove the committed JWT signing secret from fake backend fixture code.
5. Fail closed on missing production API URL.
6. Run buyer mobile unit + TSX tests + build, then complete Maestro smoke and full regression on a SecureStore-capable device (moto g85) against a disposable local DB/Redis stack.
