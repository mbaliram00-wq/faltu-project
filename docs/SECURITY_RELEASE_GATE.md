# Security Release Gate

**Status:** Partial — release gates defined here are executable in-repo; branch protection, runner-backed CI and production validation remain owner actions (see §2).
**Last updated:** 2026-11-16
**Applies to:** Faltu private repository and production release candidates.

## 1. Mandatory release gates

- [ ] Release branch was created from a reviewed `master` commit; no direct production release from a developer working branch.
- [ ] Pull request has a CODEOWNERS review and a security checklist completion.
- [ ] Main CI, integration, Docker and all affected mobile jobs ran on the exact proposed merge commit and passed. A failed job with zero steps or no runner evidence is **unverified**, not a pass.
- [ ] Security workflow passes: production dependency audit, dependency review (for PRs), full-history Gitleaks scan and critical Trivy image scan.
- [ ] Production env validation passes with real managed credentials, PostgreSQL TLS, Redis TLS, HTTPS API/CORS and `AUTH_DEV_LOGIN=0`.
- [ ] Payout execution remains disabled until the server proves that the PSP fund-account destination maps to a verified beneficiary record; caller-supplied `accountSnapshot` is not sufficient proof.
- [ ] AuthZ regression tests cover buyer ownership, partner outlet/store scope, active Staff assignment, picker task ownership, rider assignment, support refund cases, admin-only finance operations and WebSocket tenant scope.
- [ ] No unresolved P0/P1 security issue, live secret exposure, unexplained dependency advisory or unapproved production exception.
- [ ] Staging and release rollback / credential rotation procedure is tested by the deployment owner.

## 2. GitHub branch protection — owner action still required

GitHub currently reports `master.protected=false` and no required status checks. The branch-protection/ruleset administration API is not writable through the connected GitHub integration in this session; the rulesets read endpoint also returned a plan restriction for this private repository. **No protection rule is claimed to be active.**

Repository owner actions:

1. In GitHub repository Settings → Branches / Rules, add a rule for `master` (and the chosen release branch pattern). Keep the repository private.
2. Require pull requests, at least one approval, CODEOWNERS review, required status checks, conversation resolution and stale approval dismissal after new commits.
3. Block force pushes and branch deletion for protected branches; do not allow bypass for routine agent or bot work.
4. Select required checks only after the exact-head workflows have run successfully and GitHub shows their stable check names. Require main CI aggregate, Mobile CI where relevant, and Security workflow jobs.
5. Enable private vulnerability reporting and secret scanning / push protection where the repository plan permits. The committed Gitleaks CI gate is a separate backstop, not a substitute for push protection.
6. If GitHub plan restrictions prevent required protections on this private repo, upgrade the plan or apply an equivalent enforced repository policy before production launch. Do not make the private source public merely to obtain a security feature.

## 3. Scanning controls

| Control | Repository implementation | Current limitation |
| --- | --- | --- |
| Gitleaks | `.github/workflows/security.yml` full history + working tree | Must execute successfully on a live runner; historical secrets require rotation even after removal. |
| Dependency review | `actions/dependency-review` fail high | Only runs on pull_request events. |
| Production dependency audit | `pnpm audit --prod --audit-level=high` | Exact advisory count unknown until the workflow executes against current lockfile. |
| Trivy | Critical image vulnerability gate + CycloneDX SBOM | Image build/scan result not yet confirmed on this branch. |
| CodeQL | Conditional `ENABLE_CODEQL=true` | Owner must verify private repo entitlement and enable the variable. |
| Branch protection | CODEOWNERS and CI definitions committed | GitHub protection rules are not enabled/verified. |

## 4. Deployment safety

`docker-compose.yml` is a local development stack only. Its service ports bind to loopback; it is not a production topology. Production must use managed database/Redis services, private network access, edge TLS, protected secrets, least-privilege DB roles, backups, encrypted storage, controlled deployment identities and a tested rollback procedure.

Do not enable real Razorpay payouts until verified beneficiary mapping is persisted and enforced server-side. Keep admin-only payout ledger operations distinct from support refund/case permissions.

## 5. Verification evidence

Record the merge SHA, workflow run URLs, SBOM artifacts, dependency audit artifact, deployed image digests, secret-manager version identifiers (never values), database migration result and staging smoke-test evidence in the release record. A source-level code review alone is not release acceptance.
