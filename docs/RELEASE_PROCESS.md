# Release Process

**Last Updated:** 2026-12-26
**Status:** Partial — verify runner execution and branch protection for each candidate. Multi-environment promotion is planned.

> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [CHANGELOG.md](./CHANGELOG.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [API_VERSIONING.md](./API_VERSIONING.md)

---

## Android release hold (#423)

All five Android projects disable the release variant until an approved signing
identity is configured. Release APK and bundle tasks are unavailable. A debug
APK is for development only. Never distribute it as a release.

Expo prebuild can regenerate Gradle files from a template that uses debug
signing for release. After regeneration, run
`pnpm test scripts/android-release-signing.test.mjs` and inspect the native diff.
Retain this hold until the owner verifies signing continuity per application,
missing credentials prevent release builds, and an independent reviewer verifies
the final APK or bundle certificate against the approved identity. Re-enable
the release variant and replace the hold test together in that reviewed change.

## 1. Philosophy

Stage 1 source is maintained on **`master`** (the repository default branch as of 2026-11-15):

1. Open a focused PR targeting `master`.
2. Run `pnpm verify`, guarded PostgreSQL/Redis integration, migration-chain checks and Docker builds on the exact PR head.
3. Obtain code review and record the tested commit SHA and verification evidence.
4. Merge to `master` only after the checks above pass.
5. Publish the approved images, then obtain separate authorization for deployment.

The 2026-11-15 runner and branch protection observations are historical.
Keep the manual controls in §14 until current enforcement is confirmed.
Block release when checks lack execution evidence for the candidate revision.

No separate release branch is required today. Tags are optional for human-readable milestones.

## 2. Version numbering

| Artifact | Scheme (Stage 1) |
| --- | --- |
| npm workspace packages | `0.1.0` private; not published to npm |
| Docker images | CI builds both images locally. The [manual GHCR publisher](../.github/workflows/ghcr-publish.yml) pushes `ghcr.io/<repository>/monolith:<github.sha>` and `ghcr.io/<repository>/ws-gateway:<github.sha>`. |
| API | Unversioned paths (`/orders`); date-based versioning is **Planned** ([API_VERSIONING.md](./API_VERSIONING.md)) |
| CHANGELOG | Keep user-facing notes in [CHANGELOG.md](./CHANGELOG.md) |

The publish job uses the `production` environment and requires a manual `workflow_dispatch` with `confirm` set to `publish`. Match the run’s commit SHA to the approved revision and verify both tags before rollout. Publishing images does not deploy them. There is no repository `deploy.yml` workflow.

## 3. Pre-release checklist

- [ ] `pnpm verify` locally (or rely on CI): typecheck, test, lint, build, `check:api-contract`, `check:docs`
- [ ] Prisma migrations reviewed ([DATA_MIGRATION.md](./DATA_MIGRATION.md)) — expand/contract if needed
- [ ] API/OpenAPI/matrix still in sync if routes changed
- [ ] [CHANGELOG.md](./CHANGELOG.md) entry for breaking or user-visible changes
- [ ] Feature flags / env changes documented in PR and [ENV.md](./ENV.md)
- [ ] No secrets in diff
- [ ] For affected buyer Android changes, follow [Maestro acceptance](TESTING_STRATEGY.md#e2e-tests).
  Record the manual `smoke` or `regression` run link, tested SHA, APK SHA-256, suite exit and JUnit totals.
  For release candidates, require applicable regression, physical Android evidence and independent release signing checks.
  Any missing, skipped or failed required check blocks release.

## 4. Standard release procedure

```text
1. Open PR → CI gate + integration jobs pass
2. Code review + required checks
3. Merge to master after the exact-head checks and review are verified
4. After publishing approval, verify the monolith and ws-gateway tags in GHCR against the approved SHA. Obtain deployment approval before changing the target environment.
5. Apply reviewed DB migrations in target env (if any) BEFORE or as coordinated with app start
6. Roll / restart monolith then ws-gateway
7. Smoke: GET /health, GET /openapi.json, auth'd GET /orders
8. Update CHANGELOG if not done in PR
```

## 5. Hotfix procedure

1. Branch from the **deployed commit** (or `master` only if it matches production).
2. Minimal fix + tests.
3. Fast-track review; same CI gates.
4. Merge → deploy images.
5. Post-incident note if production was SEV-1/2.

Do **not** skip `check:api-contract` for API hotfixes.

## 6. Rollback

| Situation | Action |
| --- | --- |
| Bad app code, DB compatible | Redeploy previous image tag / previous SHA |
| Bad migration | Follow [DATA_MIGRATION.md](./DATA_MIGRATION.md) rollback; do not blindly `migrate reset` in prod |
| Bad config | Revert env; restart process |

Record rollback in the incident timeline ([INCIDENT_MANAGEMENT.md](./INCIDENT_MANAGEMENT.md)).

## 7. Release notes template

```markdown
## YYYY-MM-DD

### Added
-

### Changed
-

### Fixed
-

### Migrations
- [ ] none / [ ] describe

### Deploy notes
-
```

## 8. Feature flags

Stage 1 has no runtime flag service. Coordinate risky behavior with env vars and document in the PR. Planned system: [FEATURE_FLAGS.md](./FEATURE_FLAGS.md).

## 9. Database coupling

Rules:

1. **Expand** schema first (additive columns/tables).
2. Deploy code that writes both old and new if needed.
3. **Contract** (drop columns) only after code no longer reads them.
4. Never require a backward-incompatible migrate and app deploy in the wrong order.

Details: [DATA_MIGRATION.md](./DATA_MIGRATION.md).

## 10. Communication

| Audience | When |
| --- | --- |
| Engineering channel | Every production deploy |
| Support / product | User-visible or payment-related changes |
| On-call | Before risky deploys and after incidents |

## 11. Post-release verification

```bash
curl -sS "$API_URL/health"
curl -sS "$API_URL/openapi.json" | head -c 200
# Authenticated smoke (token from secure store):
curl -sS -H "Authorization: Bearer $TOKEN" "$API_URL/orders"
```

Watch logs for 15–30 minutes after deploy ([OBSERVABILITY.md](./OBSERVABILITY.md)).

## 12. References

- [.github/workflows/ci.yml](../.github/workflows/ci.yml)
- [.github/workflows/ghcr-publish.yml](../.github/workflows/ghcr-publish.yml)
- [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md)
- [ON_CALL.md](./ON_CALL.md)

## 13. Historical release-gate evidence

The October 22 Razorpay-oriented gate table and later operations notes are archived in [historical release-gate evidence](./archive/release-gate-evidence-2026-10-22.md). The archived `Passed` indicators and activation steps **do not** apply to the current `master` or authorize live payment changes.

For current decisions use [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md), [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md), [BACKUP_RESTORE.md](./BACKUP_RESTORE.md), [OBSERVABILITY.md](./OBSERVABILITY.md) and the [dated release verification gates](./audit/RELEASE_VERIFICATION_GATES_2026-11-23.md). An exact-head, runner-backed successful verification and Finance/Security authorization are mandatory before any payment activation.

## 14. Current private-repository release controls (2026-11-15)

### Platform state recorded on 2026-11-15

- Repository default branch: `master`.
- `master.protected` is false; required status-check enforcement is off.
- The ruleset API returned HTTP 403 with GitHub's message that repository rulesets require GitHub Pro or a public repository. Keep Faltu private; do not make it public to obtain protection.
- CI and Mobile CI runs are failing before runner allocation. The 2026-11-15 PR #237 CI run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832) had `runner_id=0` and zero steps for gate, integration, Docker and the required aggregate. PR #236 Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) had 18 applicable jobs with no assigned runner and zero steps.

### Interim manual merge gate

Until an eligible plan and functioning hosted runners are available:

1. Routine work must use a feature branch and PR targeting `master`; do not use direct pushes for routine changes.
2. Review the complete diff and changed-file ownership. Record the exact head SHA reviewed.
3. A person with a supported local environment must run `pnpm verify`, `pnpm check:migration-chains`, guarded PostgreSQL/Redis integration, and Docker builds as applicable against that exact SHA. Attach or summarize the commands, environment class and results in the PR. Never include secrets or production data.
4. Re-run the applicable checks whenever the PR head changes. A result for an earlier SHA is not evidence for a later SHA.
5. Require a second reviewer where available. For a solo-owner change, record that independent review was unavailable and keep high-risk payment, inventory, auth and migration changes unmerged until independent verification is arranged.
6. Do not merge or deploy when exact-head verification is missing. A zero-step Actions failure is a blocker, not a pass.
7. If an emergency direct owner push is unavoidable, record the incident, reason, exact SHA and tests, then open a follow-up PR immediately for review. This is an exception, not an alternate routine workflow.
8. Revisit this interim process only after the plan supports private-repository protection and CI produces real runner-backed successful checks. Then require the exact observed aggregate/check contexts; never guess check names.

This procedure reduces risk but does **not** technically prevent direct pushes, force pushes or unverified merges. It must not be described as equivalent to branch protection.


## 15. Remaining blocker execution — 2026-11-15

The current owner-side Actions runner-allocation recovery steps and the remaining P1 execution order are documented in [the remaining engineering operator runbook](audit/remaining-engineering-operator-runbook-2026-11-15.md). Follow that document before any release. In particular:

- Inspect repository Actions enablement, account billing/budgets and hosted-runner availability; current zero-step job metadata does not identify the root cause.
- Confirm exact-head gate, integration and applicable Mobile CI jobs execute on real runners before merging.
- Keep `add_items_after_checkout` disabled until #229 is complete; use the documented admin API read-back and require `killSwitch=true` in every target environment.
- Do not apply inventory repairs or publish a Bihar city from inferred/placeholder data.

This section does not authorize spend changes, production configuration changes, inventory adjustments or city activation.


## 16. Architecture review — 2026-11-16

The latest source-backed review is [Architecture review — 2026-11-16, fourth pass](audit/architecture-review-2026-11-16-fourth-pass.md) (reviewed `master` SHA `821450aee4172e3632481516a6185d3270388ef6`). It includes PRs #249–#251, the current zero-runner CI evidence, remaining rider/add-items/inventory/moderation/city/ETA issues and the release decision.

That review found no executed project tests in the master runs it inspected. Keep the manual controls in §14 and check runner evidence for the current revision before any merge or deployment.
