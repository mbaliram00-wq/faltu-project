# Release Process

**Last Updated:** 2026-07-25
**Status: Implemented (Stage 1 process)** — matches current GitHub Actions; multi-env promotion is Planned.

> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [CHANGELOG.md](./CHANGELOG.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [DATA_MIGRATION.md](./DATA_MIGRATION.md) · [API_VERSIONING.md](./API_VERSIONING.md)

---

## 1. Philosophy

Stage 1 ships from **`main`**:

1. PR → CI quality gates green
2. Merge to `main`
3. Deploy workflow builds and pushes Docker images to GHCR
4. Operators pull/restart services (orchestration outside this repo may vary)

No separate release branch is required today. Tags are optional for human-readable milestones.

## 2. Version numbering

| Artifact | Scheme (Stage 1) |
| --- | --- |
| npm workspace packages | `0.1.0` private; not published to npm |
| Docker images | `ghcr.io/<org/repo>/monolith:latest` and `ws-gateway:latest` (see deploy.yml) |
| API | Unversioned paths (`/orders`); date-based versioning is **Planned** ([API_VERSIONING.md](./API_VERSIONING.md)) |
| CHANGELOG | Keep user-facing notes in [CHANGELOG.md](./CHANGELOG.md) |

**Recommendation for production hardening:** tag images with `git SHA` and `vMAJOR.MINOR.PATCH` in addition to `latest`.

## 3. Pre-release checklist

- [ ] `pnpm verify` locally (or rely on CI): typecheck, test, lint, build, `check:api-contract`, `check:docs`
- [ ] Prisma migrations reviewed ([DATA_MIGRATION.md](./DATA_MIGRATION.md)) — expand/contract if needed
- [ ] API/OpenAPI/matrix still in sync if routes changed
- [ ] [CHANGELOG.md](./CHANGELOG.md) entry for breaking or user-visible changes
- [ ] Feature flags / env changes documented in PR and [ENV.md](./ENV.md)
- [ ] No secrets in diff

## 4. Standard release procedure

```text
1. Open PR → CI gate + integration jobs pass
2. Code review + required checks
3. Merge to main
4. Confirm Deploy workflow succeeds (monolith + ws-gateway images)
5. Apply DB migrations in target env (if any) BEFORE or as coordinated with app start
6. Roll / restart monolith then ws-gateway
7. Smoke: GET /health, GET /openapi.json, auth'd GET /orders
8. Update CHANGELOG if not done in PR
```

## 5. Hotfix procedure

1. Branch from the **deployed commit** (or `main` if it matches production).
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
- [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)
- [DEPLOYMENT_TOPOLOGY.md](./DEPLOYMENT_TOPOLOGY.md)
- [ON_CALL.md](./ON_CALL.md)
