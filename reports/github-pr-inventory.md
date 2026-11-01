# GitHub PR Inventory — mbaliram00-wq/faltu-project

**Generated:** 2026-11-01T23:32:57.051Z · **Account:** mbaliram00-wq · **Default branch:** master

## Summary

| Metric | Count |
|---|---|
| PRs discovered | 76 |
| Already integrated into master | 38 |
| Not integrated | 38 |
| Open | 23 |
| Closed unmerged | 16 |
| Merged | 37 |
| Drafts | 36 |
| Non-draft, non-integrated (import-ready) | 2 |
| Conflicting vs master (not integrated) | 0 |
| Fork PRs | 0 |
| Head refs unavailable | 0 |

## Verification & method

- Local repo: `/home/bali/bali/faltu-project`, origin `git@github.com:mbaliram00-wq/faltu-project.git` (SSH)
- `gh auth status`: logged in as **mbaliram00-wq**, scopes `repo`; repo permissions admin/maintain
- `(76)` PRs retrieved via REST `/pulls?state=all&per_page=100` — **1 page, complete** (76 < 100)
- GraphQL cross-check omitted ~half of the PRs (known API limitation, documented — REST retained as source of truth)
- Integration evidence per PR: head-SHA ancestry or merge-commit presence in `origin/master` (never branch-name heuristics), plus patch-id (`git cherry`) fallback
- CI status from merged `/commits/{sha}/status` + `/check-runs` for all 75 distinct head SHAs
- Missing numbers 25,26,28,29,31,32,53,54,59,68,71 = **issues**, verified via `pull_request` key absence
- No forks; all head repos belong to this repo; **no deleted head repos**; all head SHAs present in local object store after fetch

## All PRs (76 rows)

| # | Title | State | Base | Head | Merged? | Files | CI | Disposition | Note |
|---:|---|---|---|---|---|---:|---|---|---|
| 1 | Rebuild | closed |  | undefined | yes | 167 | pending | already-integrated | in master (head_sha_ancestor) |
| 2 | Merge pull request #1 from mbaliram00-wq/rebuild | closed |  | undefined | yes | 0 | pending | already-integrated | in master (head_sha_ancestor) |
| 3 | Rebuild | closed |  | undefined | yes | 94 | pending | already-integrated | in master (head_sha_ancestor) |
| 4 | feat(partner): store command center + KDS pass + order/inventory fixes | closed |  | undefined | yes | 1339 | pending | already-integrated | in master (head_sha_ancestor) |
| 5 | Rebuild | closed |  | undefined | yes | 540 | pending | already-integrated | in master (head_sha_ancestor) |
| 6 | Rebuild | closed |  | undefined | yes | 3 | pending | already-integrated | in master (head_sha_ancestor) |
| 7 | Rebuild | closed |  | undefined | yes | 464 | pending | already-integrated | in master (head_sha_ancestor) |
| 8 | Rebuild | closed |  | undefined | yes | 9 | pending | already-integrated | in master (head_sha_ancestor) |
| 9 | feat(restaurant-mobile): role-specific dev-login buttons for all staf… | closed |  | undefined | yes | 2 | pending | already-integrated | in master (head_sha_ancestor) |
| 10 | restaurant partner app | closed |  | undefined | yes | 0 | pending | already-integrated | in master (head_sha_ancestor) |
| 11 | Rebuild | closed |  | undefined | yes | 114 | pending | already-integrated | in master (head_sha_ancestor) |
| 12 | chore(data): prune dead docs, diagrams, flink infra, archive refs | closed |  | undefined | yes | 54 | pending | already-integrated | in master (head_sha_ancestor) |
| 13 | clean | closed |  | undefined | yes | 0 | pending | already-integrated | in master (head_sha_ancestor) |
| 14 | Rebuild | closed |  | undefined | yes | 660 | pending | already-integrated | in master (head_sha_ancestor) |
| 15 | docs: evidence-based Swiggy auth architecture and Faltu UI/UX | closed |  | undefined | yes | 1 | pending | already-integrated | in master (head_sha_ancestor) |
| 16 | Chore/deep clean | closed |  | undefined | yes | 96 | pending | already-integrated | in master (head_sha_ancestor) |
| 17 | docs(database): add evidence-backed REA hardening plan | closed |  | undefined | yes | 1 | pending | already-integrated | in master (head_sha_ancestor) |
| 18 | test(images): use portable temporary directory | closed |  | undefined | yes | 1 | pending | already-integrated | in master (head_sha_ancestor) |
| 19 | fix(auth): retain refresh revocation across rotations and repair integration env | closed |  | undefined | yes | 8 | pending | already-integrated | in master (head_sha_ancestor) |
| 20 | docs(testing): refresh test catalog after auth coverage | closed |  | undefined | yes | 1 | pending | already-integrated | in master (head_sha_ancestor) |
| 21 | fix(auth): register session middleware before protected routes | closed |  | undefined | yes | 4 | pending | already-integrated | in master (head_sha_ancestor) |
| 22 | ci: apply pending migrations after baseline initialization | closed |  | undefined | yes | 1 | pending | already-integrated | in master (head_sha_ancestor) |
| 23 | fix(ci): use delivery proof flow and build workspace packages in Docker | closed |  | undefined | yes | 4 | pending | already-integrated | in master (head_sha_ancestor) |
| 24 | fix(api): harden catalog mutation validation and add REA audit | closed |  | undefined | yes | 8 | pending | already-integrated | in master (head_sha_ancestor) |
| 27 | docs(audit): execute Swiggy roles and applications REA plan | closed |  | undefined | yes | 8 | pending | already-integrated | in master (head_sha_ancestor) |
| 30 | fix(authz): harden payout recipient and role boundaries | closed |  | undefined | yes | 17 | pending | already-integrated | in master (head_sha_ancestor) |
| 33 | docs(audit): REA Swiggy API parity plan for Faltu | closed |  | undefined | yes | 7 | pending | already-integrated | in master (head_sha_ancestor) |
| 34 | fix(partner): surface unknown order states safely | closed |  | undefined | yes | 6 | pending | already-integrated | in master (head_sha_ancestor) |
| 35 | fix(partner-web): refresh after stale order transitions | closed·draft | undefined | undefined | no | 3 | pending | duplicate-or-superseded | superseded by #87 |
| 36 | fix(security): scope dispatch GPS access by store | closed |  | undefined | yes | 13 | pending | already-integrated | in master (head_sha_ancestor) |
| 37 | fix(partner-web): preserve orders on refresh failure | closed·draft | undefined | undefined | no | 2 | pending | duplicate-or-superseded | superseded by #87 |
| 38 | fix(partner-web): fail closed on outlet sync errors | closed |  | undefined | yes | 2 | pending | already-integrated | in master (head_sha_ancestor) |
| 39 | fix(order): enforce store authorization on order lists | closed |  | undefined | yes | 6 | pending | already-integrated | in master (head_sha_ancestor) |
| 40 | fix(catalog): restrict staff reactivation to admins | closed·draft | undefined | undefined | no | 3 | pending | duplicate-or-superseded | superseded by #85 |
| 41 | fix(catalog): validate staff role assignments | OPEN·draft | undefined | undefined | no | 5 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: scripts/demo-e2e.mjs, scripts/demo-e2e.mjs, scripts/demo-e2e.mjs |
| 42 | fix(ci): sync generated test catalog counts | closed | undefined | undefined | no | 2 | pending | duplicate-or-superseded | superseded by #44 |
| 43 | fix(auth): reject unassigned staff during login and refresh | OPEN·draft | undefined | undefined | no | 5 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: scripts/demo-e2e.mjs, scripts/demo-e2e.mjs, scripts/demo-e2e.mjs |
| 44 | fix(ci): sync test catalog counts | closed |  | undefined | yes | 3 | pending | already-integrated | in master (merge_commit_in_master) |
| 45 | fix(auth): require partner ownership for login and refresh | OPEN·draft | undefined | undefined | no | 5 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: scripts/demo-e2e.mjs, scripts/demo-e2e.mjs, scripts/demo-e2e.mjs |
| 46 | test(order): cover database-backed order authorization | OPEN | undefined | undefined | no | 2 | pending | imported (final) | conflicts: docs/TEST_CATALOG.md, docs/TEST_CATALOG.md, docs/TEST_CATALOG.md |
| 47 | fix(docker): build buyer app workspace before monolith | closed |  | undefined | yes | 1 | pending | already-integrated | in master (merge_commit_in_master) |
| 48 | fix(security): scope ops websocket events to store roles | closed·draft |  | undefined | no | 15 | pending | already-integrated | in master (head_sha_ancestor) |
| 49 | fix(api): detect OpenAPI method and operationId drift | OPEN·draft | undefined | undefined | no | 2 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: docs/openapi.json, docs/openapi.json, docs/openapi.json |
| 50 | test(auth): prevent self-service role escalation | OPEN·draft | undefined | undefined | no | 2 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: docs/TEST_CATALOG.md, docs/TEST_CATALOG.md, docs/TEST_CATALOG.md |
| 51 | fix(payment): reconcile Razorpay refund webhooks atomically | closed |  | undefined | yes | 19 | pending | already-integrated | in master (head_sha_ancestor) |
| 52 | fix(ci): make test catalog verification date-stable | closed·draft | undefined | undefined | no | 1 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 55 | feat(payment): add durable refund order-side-effect outbox | closed |  | undefined | yes | 12 | pending | already-integrated | in master (head_sha_ancestor) |
| 56 | fix(security): scope websocket events and revoke stale entitlements | OPEN·draft | undefined | undefined | no | 26 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: apps/backend/ws-gateway/src/gateway.ts, apps/backend/ws-gateway/src/gateway.ts, apps/backe |
| 57 | fix(dark-store): reconnect WebSocket after outlet switch | closed·draft | undefined | undefined | no | 3 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 58 | Audit/ops role boundaries 2026 10 29 | closed |  | undefined | yes | 32 | pending | already-integrated | in master (head_sha_ancestor) |
| 60 | fix(dark-store): enforce picker-owned fulfillment workflow | OPEN·draft | undefined | undefined | no | 24 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 61 | docs(audit): REA Swiggy buyer app UX and journey parity | closed·draft | undefined | undefined | no | 1 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 62 | fix(buyer): fail closed on checkout payment amount mismatch | closed·draft | undefined | undefined | no | 2 | pending | duplicate-or-superseded | superseded by #67 |
| 63 | fix(buyer): protect cart and enforce server-priced checkout quotes | closed·draft | undefined | undefined | no | 30 | pending | duplicate-or-superseded | superseded by #67 |
| 64 | feat(checkout): require server quote before order payment | closed·draft | undefined | undefined | no | 29 | pending | duplicate-or-superseded | superseded by #67 |
| 65 | fix(buyer): enforce server-authoritative checkout amount | closed·draft | undefined | undefined | no | 2 | pending | duplicate-or-superseded | superseded by #67 |
| 66 | feat(buyer): complete support case history and replies | closed·draft | undefined | undefined | no | 3 | pending | duplicate-or-superseded | superseded by #86 |
| 67 | feat(checkout): consolidate server-authoritative checkout and payment integrity | closed |  | undefined | yes | 41 | pending | already-integrated | in master (head_sha_ancestor) |
| 69 | fix(buyer-mobile): add quoteCartCheckout API assertion + checkout flow docs (iss | OPEN | undefined | undefined | no | 2 | pending | candidate-for-import |  |
| 70 | docs(rider): define eight-phase delivery partner readiness plan | OPEN·draft | undefined | undefined | no | 1 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 72 | test(rider): cover pickup handover enforcement | closed·draft | undefined | undefined | no | 4 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 73 | feat(dark-store): add gated grocery pickup handover | OPEN·draft | undefined | undefined | no | 12 | pending | candidate-for-import — blocked on its stacked base branch |  |
| 74 | fix(rider): make pickup handover retry-safe | OPEN·draft | undefined | undefined | no | 11 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 75 | fix(order): validate and gate delivery proof image uploads | closed·draft | undefined | undefined | no | 9 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 76 | feat(rider): localize Hindi rider workflows and recovery states | OPEN·draft | undefined | undefined | no | 9 | pending | candidate-for-import — author draft: needs author confirmation | conflicts: apps/delivery-app/src/rider-labels.ts, apps/delivery-app/src/rider-labels.ts |
| 77 | feat(rider): harden photo proof and add grocery pickup handover | OPEN·draft | undefined | undefined | no | 37 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 78 | feat(rider-onboarding): add KYC lifecycle and statutory safeguards | OPEN·draft | undefined | undefined | no | 11 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 79 | feat(rider-operations): add Phase 6 shift and attendance foundations | OPEN·draft | undefined | undefined | no | 6 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 80 | feat(rider-reliability): harden GPS metadata and offline recovery | OPEN·draft | undefined | undefined | no | 10 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 81 | fix(payouts): protect rider clawback and payout integrity | OPEN·draft | undefined | undefined | no | 4 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 82 | feat(cod): record tender and recover exact COD collection attempts | OPEN·draft | undefined | undefined | no | 34 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 83 | fix(ci): repair catalog, coverage, baseline and gateway build gates | OPEN·draft | undefined | undefined | no | 8 | pending | candidate-for-import — author draft: needs author confirmation |  |
| 84 | feat(buyer): add buyer support case history and timeline | closed·draft | undefined | undefined | no | 3 | pending | duplicate-or-superseded | superseded by #86 |
| 85 | fix(catalog): restrict staff reactivation to administrators | OPEN·draft | undefined | undefined | no | 3 | pending | candidate-for-import — blocked on its stacked base branch |  |
| 86 | feat(buyer): complete support case history and replies | OPEN·draft | undefined | undefined | no | 3 | pending | candidate-for-import — blocked on its stacked base branch |  |
| 87 | fix(partner-web): preserve order board and recover stale transitions | OPEN·draft | undefined | undefined | no | 5 | pending | candidate-for-import — blocked on its stacked base branch |  |

## Forks & unavailable refs

Fork PRs: **0**. Deleted head repos: **0**. Head SHAs missing from local store: **0**.
Head refs stale (branch advanced beyond PR SHA): 15 — #1, #2, #3, #4, #5, #6, #7, #8, #9, #10, #11, #12, #13, #21, #33

## Pagination proof

REST: `/pulls?state=all&per_page=100&sort=created&direction=asc` → single array page with 76 items; `--paginate` produced no second page (array concatenation verified). Number range #1–#87 with issues #25,26,28,29,31,32,53,54,59,68,71 excluded (verified as issues). GraphQL `pullRequests` first:100 returned only 39 nodes with `hasNextPage:false` — flagged as **incomplete pagination via GraphQL API**; not used.

## Disposition legend

- **already-integrated** — merge evidence in `origin/master` (head-SHA ancestry or merge commit present) — no import needed.
- **candidate-for-import** — non-draft, non-integrated, not superseded.
- **candidate-for-import — author draft: needs author confirmation** — closed-unmerged or open drafts; per task policy these require explicit author confirmation before import.
- **candidate-for-import — blocked on its stacked base branch** — PRs #73,#84,#85,#86,#87 target base `fix/test-catalog-date-determinism-master-2026-11-01` (not in master today; the base branch is a superset of master).
- **duplicate-or-superseded** — see supersede column; superseding PRs are either already merged or later reworks.
- **unavailable** — head SHA not fetchable (none found).

## Notes for import plan

- The 2026-11-01 wave builds on base branch `fix/test-catalog-date-determinism-master-2026-11-01`, itself **{superset of master}** containing ~8 extra commits (refund outbox migrations, rider UX tests, `scripts/sync-test-catalog.mjs`).
- Many PRs' CI shows `pending` — CI could not be treated as authoritative here; integration evidence is git-level.
- Worktree had one untracked file `.tmp-q.mjs`; left untouched.

## Final phase update (post-import)

- Imported: **#46** (merge `e7537804`), **#69** (merge `50bba4be`) onto `integration/import-all-github-prs` @ `8394ca7d...` base.
- Verification: see `reports/github-pr-verification.md` — remaining failures proven pre-existing at base `8394ca7d` via isolated base worktree reproduction.
