# Open PR review tracker — 2026-12-06

**Status:** Partial — the merged set was verified at its exact heads; the remaining open PRs are stale, duplicated, or blocked on an owner decision.

Sanitized. No secret values, production data or customer data are recorded here.
Statuses: **VERIFIED** (executed at the recorded SHA), **PARTIAL**, **BLOCKED**, **NOT RUN**.

## Snapshot

| Field | Value |
| --- | --- |
| Repository | `mbaliram00-wq/faltu-project` (public) |
| `master` | `af6f4df71` |
| Actions | runners allocate; `CI` and `Security` are green on `master` |
| Branch protection / rulesets | unavailable to this account (HTTP 403); required checks are not enforced server-side |
| Approving reviews | none recorded on any PR; independent QA/security notes are in the PR bodies |

## Merged this cycle

| PR | Squash SHA | Evidence |
| --- | --- | --- |
| #430 | `1b14d29d0` | CI ✅, Security ✅ (Gitleaks allowlist), Mobile CI ✅. Support 50/50 unit, 10/10 guarded integration; independent security review APPROVE. |
| #415 | `d5e4f43f4` | CI ✅, Mobile CI ✅, Security ✅. Vite 8.4.1 in the seven web apps plus lockfile; the full gate builds all of them. |
| #429 | `0d3fb3ed2` | CI ✅ (gate, integration, image builds), Security ✅. At head `13333df06`: inventory 78/78 unit and 57/57 guarded integration on disposable Postgres 17 + Redis 7 (DB created, seeded, dropped by the harness). Independent security review APPROVE WITH RESIDUAL RISK. |
| #434 | `af6f4df71` | CI ✅, Security ✅. Cart 127/127 (4 new recovery tests), pre-push `pnpm verify` exit 0 at `e85910f13`. Mobile CI red only on the Gradle plugin-resolution flake below; the change is backend-only. |

#429 was opened with "DO NOT MERGE" in the title pending real-DB evidence. That evidence was executed before merging; the residual risks are recorded below.

### #429 residual risks (accepted, not blockers)

- R1: `admin` is accepted by `canManageStore` without re-reading the account row. Pre-existing on every inventory route; a revoked admin session keeps authority until expiry.
- R2: `StockOperation` has no `actorId`; journal tenant scoping is a property of the server-built key string.
- R3: a naked `PENDING` claim written by the old code (24h TTL) that never committed can 409 for its remaining TTL. Clients can mint a new key.
- R4/R5/R6: empty-`sub` session namespace (not shown reachable), replay bodies may be fresh rather than byte-identical, and a same-key/different-body retry returns the journal's `409` code instead of the cached-path code.

## Closed as superseded

| PR | Reason |
| --- | --- |
| #425 | All content squash-merged via #430; `git diff 79bbab929 origin/master` shows no unique implementation. |
| #424 | Stale Docker snapshot superseded by #425 → master; missing ~19k lines of current master. |
| #432 | Conflicted 100-commit integration branch. #430 merged; #426 now has its own focused PR (#434). A conflicted PR has no merge ref, so GitHub runs no CI on it. |

## Security incident — Gitleaks (owner actions open)

- 14 findings, no live credential in current source. Values were never printed, committed or shared.
  - 12 blobs from a committed local pnpm store at `f76837e0a` (removed in `a99471e41`, now gitignored). Third-party package test fixtures.
  - 2 synthetic supplier idempotency header values at `aec6253c` / `4b419934`.
- Suppression is narrow: exact fingerprints in `.gitleaksignore` plus a path/regex allowlist in `.gitleaks.toml`, passed explicitly with `--config` in `security.yml`. Default rules and all other findings stay active; the scanner was not disabled.
- **Owner actions:** confirm none of the flagged values was ever a live account, PSP or cloud key; rotate anything that was ever real even though it is removed; decide whether history cleanup is required. No history rewrite was performed.
- Not verified: GitHub secret-scanning and push-protection state for the now-public repository.

## `master` workflow health

- `CI` ✅, `Security` ✅, `Mobile CI` ✅ at `1b14d29d0`.
- `Docker` ❌ — the Trivy image scan fails on unfixed Debian HIGH advisories (CVE-2026-76642, util-linux). No ignore file or severity relaxation was added. Needs an owner risk decision or a base-image change.
- `Mobile CI` flake — `org.gradle.toolchains.foojay-resolver-convention:1.0.0` failed to resolve in `buyer-mobile` at `13333df06`. Plugin-repository resolution, unrelated to the diff; the same job passed on `master`.

## Open PRs

| PR | Head | Status | Next action |
| --- | --- | --- | --- |
| #422 consolidated candidate | `692bdadb6` | **BLOCKED** | Duplicates open #409/#420/#417 and carries the support-case idempotency migration. Do not merge as-is; split the unique support migration/route work onto `master`. |
| #420 tender guard | `0952d6bff` | **PARTIAL** | Contained in #422; close only after the split. |
| #417 buyer tracking | `1a13c6a23` | **BLOCKED** | Contained in #422. |
| #409 auth/checkout/support | `dee95fae9` | **BLOCKED** | Contained in #422. |
| #402 restaurant ops | `304044a5d` | **NOT RUN** | Unique. Needs rebase + device/emulator acceptance. |
| #410 restaurant web | `b1a977ca2` | **PARTIAL** | 89/89 tests and build exit 0 locally; rebase and rerun CI. |
| #411 buyer web | `9cadf6422` | **PARTIAL** | 147/149 tests, build exit 0 locally; two failures need classification before merge. |
| #413 react-dom alignment | `726d4bae8` | **NOT RUN** | Security ✅; CI/Mobile CI red. Rebase after #415, rerun. |
| #414 plugin-react 6.3 | `e73b2d8d8` | **BLOCKED** | Requires Vite 8; #415 is now merged, so rebase and rerun. |
| #416 CodeQL bump | `dbff48e1b` | **NOT RUN** | One-line action bump; rebase and rerun CI. |
| #431 npm minor/patch group | `67cd0c89e` | **NOT RUN** | CI and Mobile CI red; do not merge without a green rerun. |

## Remaining priorities

| Item | State |
| --- | --- |
| #172 inventory reconciliation | Not started; needs owner-defined acceptance. |
| #32 route-role matrix | Documentation draft on `docs/authorization-role-matrix` (`3be265af8`); not PR'd because its claim that `API_CONTRACT_MATRIX.md` holds the exhaustive per-route role allowlist is not proven. |
| #306 payment audit | Not started; needs payments-ledger ownership and PSP/bank evidence. |
| #412 dependency bumps | The Dependabot PR is closed/conflicting; #431 is its replacement. |
| Android acceptance | No device or emulator evidence in this cycle. |

## Verification commands used

```bash
# #429 at 13333df06, disposable services
DATABASE_URL=postgresql://faltu:werpassword@localhost:5434/faltudb \
TEST_DATABASE_URL=postgresql://faltu:werpassword@localhost:5434/faltudb_integration_test \
TEST_REDIS_URL=redis://127.0.0.1:6380/0 REDIS_URL=redis://127.0.0.1:6379/0 \
pnpm exec vitest run --config vitest.integration.ts packages/modules/inventory
# 3 files, 57 tests passed; disposable DB dropped

# #434 at e85910f13
pnpm exec vitest run packages/modules/cart        # 127/127
git push                                          # pre-push pnpm verify, exit 0
```
