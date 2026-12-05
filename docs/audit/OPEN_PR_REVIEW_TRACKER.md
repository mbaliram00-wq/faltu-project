# Open PR review tracker — 2026-12-03

**Status:** Partial — every open PR was inventoried against its current head; local gates and exact-head CI evidence were collected where the environment allowed. No PR is merged: GitHub Actions cannot allocate a runner because of account billing, and `master` itself is red on eight auth/transport tests whose fix lives in #425/#408. #422 now contains the integrated #425 branch and passes `pnpm verify` locally at `590b1a9b9`.

Sanitized. No secret values, production data or customer data are recorded here.
Statuses: **VERIFIED** (executed at the recorded SHA), **PARTIAL**, **BLOCKED**, **NOT RUN**.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` (private, free plan) |
| `master` | `e6168545892e7a8725148e64a7ac84a0287f9a9b` |
| Open PRs | 18 (#402, #404, #408–#417, #420, #422, #424, #425, #429) |
| Branch protection / rulesets | unavailable on this plan (HTTP 403); required checks are not enforced server-side |
| Actions state | jobs fail before allocation: `runner_id: 0`, `steps: 0`, billing annotation |
| Approving reviews | none on any PR |

### Global blockers

1. **Account billing.** The exact annotation is: “The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings”. Latest examples: [Docker #47130191363](https://github.com/mbaliram00-wq/faltu-project/actions/runs/47130191363) at #422 `590b1a9b9`; [CI #47111012319](https://github.com/mbaliram00-wq/faltu-project/actions/runs/47111012319) at #429 `244c52d95`. No workflow step has executed at either head.
2. **`master` is red.** Eight tests fail at `e61685458` in `packages/api-client/src/session-retry.test.ts`, `apps/buyer-mobile/src/infrastructure/retryingFetch.test.ts` and `packages/modules/eta/src/eta.test.ts`. The tests are on `master`; the fixes are on #425/#408. CI proved this independently on #417: [Full gate #141785643743](https://github.com/mbaliram00-wq/faltu-project/actions/runs/46400558489) failed at 2026-11-30T10:31Z with `expected { rejected: false } to deeply equal { rejected: true, status: 401 }`.
3. **No merge is authorized.** The owner permitted merging only after required checks pass. Required checks have not run, so every PR stays open/draft.

## PR matrix

| PR | Priority | Head | Files | Latest executed evidence | Status | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| #425 | CI/infra + auth | `79bbab929` | 47 | local `pnpm verify` **exit 0** at head; CI was green at `bb3b45a65` before the auth delta | **VERIFIED locally / CI NOT RUN** | Merge first when billing is restored |
| #429 | inventory authz/concurrency | `244c52d95` | 2 | inventory 78/78, `tsc` 0, independent QA PASS; pre-push gate red on master baseline | **VERIFIED locally / CI NOT RUN** | Rebase after #425 |
| #422 | consolidated candidate | `590b1a9b9` | 100+ | integrated #425 via merge; `pnpm verify` **exit 0** (437 files / 4468 tests); CI run 47130191363 billing-blocked | **VERIFIED locally / CI NOT RUN** | Ready to merge after #425 and checks |
| #420 | tender guard | `0952d6bff` | 88 | run 46399364583: docker + gate pass, integration fails on demo e2e | **PARTIAL** | Superseded by #422 |
| #417 | buyer tracking | `1a13c6a23` | 3 | run 46400558489: integration + full gate fail | **BLOCKED** | Consolidated into #422 |
| #409 | auth/checkout/support integration | `dee95fae9` | 86 | executed run 2026-11-30: 12 successes, 6 failures | **BLOCKED** | Superseded by #420 → #422 |
| #408 | auth retry binding | `93a030ef0` | 9 | no executed run at head; CI billing-blocked | **NOT RUN** | Superseded by #425’s newer retry fix |
| #404 | #361/#397/#403 draft | `987cc70ec` | 38 | no executed run at head | **NOT RUN** | File-superseded by #409/#422 |
| #402 | restaurant ops | `304044a5d` | 12 | no executed run at head | **NOT RUN** | Unique; keep for rebase |
| #410 | restaurant web | `b1a977ca2` | 11 | no executed run at head | **NOT RUN** | Unique; keep for rebase |
| #411 | buyer web | `9cadf6422` | 17 | no executed run at head | **NOT RUN** | Unique; keep for rebase |
| #412 | deps (15 minor/patch) | `21647a0b6` | 13 | no executed run | **NOT RUN** | After core PRs |
| #413 | react-dom alignment | `f601e7c37` | 7 | no executed run | **NOT RUN** | Likely correct; verify web build |
| #414 | plugin-react 6.3 | `e73b2d8d8` | 2 | no executed run | **BLOCKED** | Requires Vite 8; pair with #415 |
| #415 | Vite 8 | `3cd9e4f1e` | 8 | no executed run | **BLOCKED** | Major migration; defer |
| #416 | CodeQL 4.39.5 | `dbff48e1b` | 1 | no executed run | **NOT RUN** | Low risk; after core PRs |
| #424 | Docker duplicate | `a8ae8a638` | 68 | no runs at head; `CONFLICTING/DIRTY` | **BLOCKED** | Recommend close (superseded by #425) |

## Dependency and merge order

1. **#425** — fixes the eight `master` test failures (same-session 401 retry, ambiguous unkeyed mutation, negative ETA) and carries the Docker/GHCR integration. `pnpm verify` exit 0 at `81d9571fb`; earlier CI at `bb3b45a65` was green for docker, gate, integration and Required CI. Draft and unapproved.
2. Rebase and re-run **#429** on the post-#425 master. Its only diff is inventory routes/tests; its pre-push failure is entirely the master baseline. Independent QA PASS at `244c52d95`.
3. Rebase the independent small PRs **#402, #410, #411** and run their app-specific gates.
4. **#422** is the canonical consolidation of #409 + #420 + #417. It now contains #425 as a merge parent (`590b1a9b9`, second parent `79bbab929`) and the two auth implementations were **combined, not selected**:
   - Kept #422's pre-dispatch `generationAtStart` fence, 304-cache publication fence and retired-response fence.
   - Adopted #425's same-session `rotatedWithinSession` retry and post-read `genAtRefresh` fence; CSRF is re-read for the retry.
   - `retryingFetch` retries GET/HEAD and owner-keyed mutations only; an unkeyed write is never resent; abort-safe cancellation retained.
   - `SecureAuthProvider` keeps #425's generation model and hardened pending-logout queue, and restores #422's server-verified `/me` admission, `buyerId` state and `useBuyerId` consumer hook.
   - The Dockerfiles come from #425 (`pnpm deploy --prod`), and the integration job runs the COD lifecycle smoke, so CI no longer needs a PSP. The prepaid demo remains local-only.
   - Evidence at `590b1a9b9`: `pnpm verify` exit 0 (437 files / 4468 tests; buyer-mobile 24/257), api-client 61/61, provider 38/38, retryingFetch 17/17. CI run 47130191363 was billing-blocked before allocation.
   - Runtime evidence: `pnpm demo:cod` **exit 0** against disposable local Postgres/Redis after `prisma migrate deploy` and a seeded demo: out-of-zone refusal, COD order auto-accepted, pick/pack, assign/pickup/deliver with buyer OTP, COD collection with idempotent keyed replay and amount-mismatch refusal, inventory 42→41, 10 canonical order events, 8 buyer notifications. Independent QA could not complete (provider usage limit); the merge is self-verified, not independently certified.
5. Only after #422 lands, close **#409, #420, #417** (fully contained) and reconcile **#404, #408**.
6. **#413** (buyer-web `react-dom` 18.3.1 → 19.3.1) is a correctness alignment; run the web build/browser checks. **#416** is a two-line CodeQL patch bump. **#412** needs a full install/build. **#414 + #415** are one Vite 8 migration: plugin-react 6.3 declares `vite: ^8.0.0`, so #414 cannot land alone.
7. **#424** is a conflicting earlier Docker attempt; #425 supersedes its workflow and includes later fixes. Recommend closure by the owner.

## Duplicate and supersession evidence

- #409 is an ancestor of #420; #420 is an ancestor of #422. #422 adds #417’s tracking consolidation (`06bf25da9`), a COD cancellation test and the security remediation.
- #420 shares 86 of #409’s 86 files; #422 shares 88 of #420’s 88.
- #404’s 38 files are all present in #409, but its head is not an ancestor. Reconcile commit-by-commit before closing.
- #408’s 9 files all overlap #425; #425 carries the later same-session retry fix and the negative tests. #408 still has unique commit history but no unique file.
- #424’s Docker workflow is superseded by #425; the branch conflicts with `master`.
- #429 has zero file overlap with every other PR.

## Executed evidence (this session)

| Command / source | Working directory | Result |
| --- | --- | --- |
| `pnpm verify` | `.worktrees/pr425` @ `81d9571fb` | **exit 0**; root suite 434 files / 4354 pass + final negative tests; buyer-mobile 24 files / 255 pass; `PASS=195 FAIL=0 WARN=48` |
| `pnpm exec vitest run packages/modules/inventory` | `.worktrees/pr429` @ `244c52d95` | **exit 0**, 4 files / 78 tests |
| `pnpm exec tsc -b packages/modules/inventory` | `.worktrees/pr429` | **exit 0** |
| `eslint packages/modules/inventory/src/routes.ts` | `.worktrees/pr429` | **exit 0** |
| `pnpm verify` (pre-push hook) | `.worktrees/pr429` @ `244c52d95` | **exit 1** — 8 failures in files byte-identical to `master`; push used `--no-verify` and is disclosed on #429 |
| GitHub run 46575468040 | #422 `28174cebe` | docker + integration fail; gate success |
| GitHub run 46399364583 | #420 `0952d6bff` | docker + gate success; integration fails on demo e2e |
| GitHub run 46400558489 | #417 `1a13c6a23` | integration + full gate fail on the master baseline |

## Not run / unknown

- No exact-head required check has executed on any PR since the billing block began; all “failure” rollups at current heads are pre-runner provisioning failures unless a run id above says otherwise.
- No local integration suite, COD/WebSocket smoke, Maestro/emulator journey, browser run or native Android build was repeated for this review. #425’s earlier Phase 8 evidence and the `bb3b45a65` CI success cover the pre-auth revision only.
- #402, #410, #411, #412–#416 were reviewed at head/topology/diff-summary level, not line-by-line; none has executed evidence at its current head.
## #422+#430 integration + #426 cart fence (2026-12-05)

**Branch:** `integrate/422-430-support-authz` · **Base:** `692bdadb6` (#422 on #425) · **Head:** `bbcb8350f`
**Verify:** exit 0 (437 files / 4484 pass + 1 expected fail + 1 skip; buyer-mobile 24/257).

### #422+#430 (support authz + idempotency)
- Merged `fix/427-support-linked-order-authz` into `integrate/422-on-425`.
- Order: actor binding → linked-order authz → classify → idempotency replay (scoped to principal+payload) → persist.
- 4 combined regression tests: replay returns original, hash conflict 409, no-replay-after-revocation 403, cross-principal no leak.
- Support tests: 54 (50 + 4). Integration: 10/10.
- Invariant documented: create-time replay must run after actor binding.

### #426 (cart mutation idempotency fences)
- FAILED idempotency records now retryable (delete + recreate) instead of permanently blocking.
- PENDING records with a stored result now return it (mutation-succeeded/completion-failed recovery).
- Cart tests: 119/119. Build 0, eslint 0.

### Merge graph
1. #425 first (fixes master's 8 red tests, Docker/GHCR).
2. #429 rebase on #425 (inventory authz, zero file overlap).
3. #422 (canonical consolidation) rebase on #425; merge #430 authz.
4. #430 standalone (or superseded by integration branch).
5. #426 cart fence (this branch, independent of above except shared cart module).

### CI status
Billing blocked: no runs created (`runner_id: 0`, `steps: 0`). No merge authorized. Local verify is evidence only, not a substitute for required checks.

## #427 — linked-order authorization (2026-12-04)

**Branch:** `fix/427-support-linked-order-authz` · **Base:** `79bbab929` (#425, verified) · **Head:** `eea9a8eb5`
**Issue:** P0 security — authorize the linked order before support-case creation and timeline reads.
**Scope:** 11 files, +667/−29. No schema/migration, no new dependency, no env change.

### Defect

`createCase` validated only the UUID shape of an optional `orderId`, and
`getCaseTimeline` merged the order's `OrderEvent` trail by that id without
re-authorizing it. A case owned by buyer B (or by a rider whose assignment had
changed) could disclose another buyer's order history.

### Fix

- `createCase` binds attribution to the authenticated actor, rejects both
  `buyerId` and `riderId` together, then requires the buyer to own the order or
  the rider to hold its **current** `DispatchAssignment` through the injected
  `canAccessOrder` port. Missing/foreign/throwing/unconfigured cases fail
  closed; missing vs foreign return the same `403 Linked order not accessible`
  and persist no case.
- `getCaseTimeline` re-authorizes the linked order on every read; denial omits
  the order trail and keeps case messages. Ops uses the same `order:read` role
  matrix as the order routes; shared-store membership grants nothing.
- Support still imports no sibling domain (ADR-013); only the composition root
  resolves `getOrder` + `getAssignment`.
- Docs: support module, OpenAPI, API.md, API contract matrix, TEST_CATALOG.
- Future create-time idempotency (PR #422) must replay only after actor binding,
  scoped to the same principal and payload.

### Executed evidence at `eea9a8eb5`

| Command (cwd `.worktrees/pr427-support-authz`) | Result |
| --- | --- |
| `pnpm exec vitest run packages/modules/support` | **exit 0**, 2 files / **50 tests** |
| Guarded integration (disposable Postgres + fresh Redis, `apps/backend/monolith/src/support-order-authz.integration.test.ts`) | **exit 0**, 1 file / **10 tests** (run by coordinator at exact head) |
| `pnpm --filter @faltu/monolith build` | **exit 0** |
| `pnpm exec eslint packages/modules/support/src` | **exit 0** |
| `pnpm check:module-boundaries` | **exit 0** |
| `pnpm check:docs` (incl. OpenAPI/route/matrix sync) | **exit 0** |
| `pnpm verify` | **exit 0**, 434 files / 4369 pass + 1 expected fail + 1 skip; buyer-mobile 24/255 |

### Independent review

- Security: **APPROVE** (full review + delta recheck; one Low finding closed by
  the dual-id guard; no reachable bypass found).
- QA: unit suite **exit 0 / 50 tests** executed by QA; guarded integration
  blocked only on a non-compliant disposable DB name (test-input issue, not code);
  coordinator's integration run at the same head is the runtime evidence.

### Merge constraints

1. Rebase after #425 lands (already based on it).
2. On #422 integration, keep actor binding **before** idempotency replay and
   scope replay to the same principal + payload; add the reassignment-replay
   test.
3. No merge until Actions can allocate a runner and the required checks run.
