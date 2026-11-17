# Documentation audit and remediation — 2026-11-17

**Status:** Partial — targeted source-backed corrections committed on a remediation branch; full corpus validation and runtime checks remain outstanding.  
**Repository:** `mbaliram00-wq/faltu-project`  
**Base:** `master` at `f1e0875650980f721d628203e33da94ed6774894`  
**Branch:** `docs/audit-remediation-2026-11-17`  
**Scope:** Product requirements, documentation entry points, documentation hygiene gate and governance.

## 1. Executive result

The audit found a material product-direction contradiction in the previous PRD: it described Gurgaon NCR as the initial market, treated restaurant delivery as a later vertical, referenced Firestore/standalone Logistics behavior and included unrelated verticals and speculative capabilities. Those statements conflict with Faltu's Bihar-first, grocery / quick-commerce and restaurant-delivery-only product boundary and the current modular-monolith architecture.

The PRD has been rewritten to:
- Define the two approved commerce verticals and explicitly exclude unrelated services.
- Treat 10-minute delivery as an objective, not a universal promise or achieved SLO.
- Remove the obsolete Gurgaon launch assumption and require explicit approval for launch geography and operating parameters.
- Describe buyer, partner/kitchen, store/picker/packer, rider, support, manager/admin and supplier responsibilities without claiming every workflow is live.
- Make current source, canonical order state, API contracts and implementation status authoritative for live behavior.
- Remove speculative subscriptions, pharmacy, BNPL, coins, MCP and unrelated feature requirements from the core product requirements.
- Add operational failure expectations, security/privacy constraints, measurable launch-gate definitions and change-control requirements.

The documentation hygiene script now includes the root `README.md` in the Markdown-file set. The documentation index links this dated audit.

## 2. Findings and severity

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| DOC-01 | High | PRD contradicted Bihar-first scope, vertical order and current architecture | Corrected in this branch |
| DOC-02 | Medium | Root README was excluded from the documentation hygiene file set | Corrected in this branch |
| DOC-03 | Medium | Current audit discoverability was weak; historical reports could appear current | Current audit linked from docs index; historical audit remains historical |
| DOC-04 | Medium | Documentation governance needed clearer rules for canonical ownership and supersession | Rules added below and in the standards framework |
| DOC-05 | Medium | Heading-anchor validation, Markdown table validation, spelling and semantic drift detection are not established by the existing checker | Not implemented; requires dedicated checker design and fixture coverage |
| DOC-06 | Medium | Important live documents have older metadata dates | Not mass-updated; freshness must follow actual source reconciliation, not date cosmetics |
| DOC-07 | Medium | API, environment, architecture, database and app inventories require a full exact-head reconciliation | Existing source-aware gates inspected; full execution is blocked pending local/CI verification |

## 3. Work performed

### Phase 1 — Critical documentation corrections

**Completed for the identified PRD issue.**

- Replaced `docs/PRD.md` with a scope-aligned product requirements document.
- Removed unsupported implementation statements and obsolete launch-market assumptions.
- Replaced unapproved numeric success targets with measurement definitions requiring product/operations approval.
- Clarified that the roadmap is a proposal and the implementation-status document is not overridden by product intent.

### Phase 2 — Documentation quality automation

**Partially completed.**

- Updated `docs/scripts/check-docs.sh` so its Markdown hygiene set includes root `README.md` plus the existing in-scope `docs/**/*.md` files.
- Kept the existing link-target, whitespace, line-ending, fence, status, API, environment, workspace, test-catalog and order-contract checks.

**Not yet implemented:** heading-anchor resolution, robust Markdown table parsing, spelling/terminology linting and semantic cross-document consistency checks. These need a dedicated parser/checker with fixtures before being made blocking; a brittle regex check would create false positives across the existing corpus.

### Phase 3 — Source-of-truth reconciliation

**Partially completed by inspection; execution outstanding.**

Inspected:
- Root README and `AGENTS.md` authority rules.
- `IMPLEMENTATION_STATUS.md`, `BACKEND_CANONICAL.md`, `ARCHITECTURE.md`.
- `API.md`, `openapi.yml` references and `API_CONTRACT_MATRIX.md`.
- `packages/utils/src/env.ts`, `docs/ENV.md` and the environment checker.
- `package.json` documentation and repository validation commands.
- Existing dated architecture and ecosystem reconciliation reports.

No claim is made that every route, environment key, migration, app workflow or module document has been revalidated in this remediation. The source-aware scripts exist, but they have not been run on this branch.

### Phase 4 — Documentation governance

**Partially completed.**

Apply these rules to future changes:

1. One canonical document per subject; indexes and role guides link to it rather than copy its content.
2. Every non-trivial document states its status, audience, scope and last-reviewed date.
3. The document owner is the team or role responsible for the underlying behavior; if no named owner exists, identify the owning domain in the document.
4. A dated audit is an evidence snapshot for its reviewed SHA and date, never a timeless source of truth.
5. A superseded document links to its replacement and states what was superseded; retain historical evidence where useful.
6. Archive only after checking inbound links and preserving any decision or incident evidence still needed.
7. Do not refresh dates without reviewing the document's claims against current code/configuration.
8. Changes to routes, schemas, environment variables, auth, feature flags or operational behavior update the corresponding canonical docs in the same PR.
9. Keep product proposals and research clearly labeled; never promote a roadmap item to implemented status from a document or PR description alone.
10. Prefer removing duplicated prose and adding links over creating another parallel standard or audit.

### Phase 5 — Verification

**Not executed.**

The available GitHub integration supports repository file and branch operations but does not provide a local checkout, dependency installation or shell execution in this workflow. No local `pnpm` command, unit test, build, database integration test, browser test or device test was run.

Required exact-branch commands:

```bash
pnpm check:docs
pnpm check:api-contract
pnpm check:env-docs
pnpm check:workspace
pnpm check:monorepo
pnpm verify
```

Record the branch SHA, each command's exit code and actual CI step logs. A workflow that fails before its first step is not a test result.

## 4. Remaining work and release criteria

| Priority | Work | Completion evidence |
|---|---|---|
| P1 | Run documentation and repository gates on this branch | Exact-head successful command output / CI steps |
| P1 | Reconcile API docs against mounted routes and OpenAPI | `pnpm check:api-contract` passes |
| P1 | Reconcile environment schema, example and ENV.md | `pnpm check:env-docs` passes |
| P1 | Review PRD with product/operations owner | Approved launch geography, serviceability and numeric targets |
| P2 | Add robust Markdown anchor/table checks | Parser-backed checker plus valid/invalid fixture tests |
| P2 | Assign canonical owners to high-risk docs | Ownership inventory reviewed by domain owners |
| P2 | Reconcile database, application and module documentation | Source inventory with exact SHA and documented gaps |
| P2 | Review stale metadata and archive candidates | Per-document decision; no date-only updates |
| P2 | Add terminology/spelling linting | Baseline established; new regressions fail CI |

## 5. CI dispatch status on exact PR head

Two CI/security workflow attempts were observed for PR #275 at head SHA `71cdf3137a232dd2df0c158e8a9120e66be68d67`:

| Workflow | Run | Attempt | Result |
|---|---:|---:|---|
| CI | [44010057222](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44010057222) | 1 | Failed before job steps |
| Security | [44010057247](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44010057247) | 1 | Failed before job steps |
| CI | [44010057222](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44010057222) | 2 | Failed before job steps |
| Security | [44010057247](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44010057247) | 2 | Failed before job steps |

For every failed job in both attempts, GitHub returned `runner_id: 0`, an empty runner name and an empty `steps` array. Jobs completed within roughly one to two seconds. The Expo matrix and CodeQL jobs were skipped by their workflow conditions.

This is evidence that the jobs were not assigned to a runner; it is **not** evidence that tests, dependency scans, Docker builds or application code failed. The workflow rerun action was requested for both runs, but attempt 2 reproduced the same no-runner/no-steps pattern.

The connector did not expose a diagnostic message explaining why no runner was assigned. Root cause is therefore **unknown**. Do not change workflow commands or suppress required checks based on this evidence. A repository administrator should inspect Actions availability, hosted-runner eligibility/usage limits and any account or GitHub service restriction, then rerun the exact-head workflows after runner assignment is restored.

### Follow-up — current PR head

After the evidence above was recorded, GitHub triggered new workflow runs against the updated report commit, exact head `ec3afc9f704431f6686d2b9d3ff2c02ba4821311`:

| Workflow | Run | Result |
|---|---:|---|
| CI | [44018959626](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44018959626) | Failed before job steps |
| Security | [44018959635](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44018959635) | Failed before job steps |

The current-head Jobs API again reports `runner_id: 0` and zero recorded steps for every failed job. CI failed for gate (24), integration, docker and the required aggregate result; Security failed for dependency review, production dependency audit, container scan/SBOM and secret-history scan. Expo Android and CodeQL were skipped by their conditions. The repeated current-head results confirm the PR remains unverified until runner allocation is restored; they still do not indicate any test or scanner command executed.

## 5. Verification limitations

- This report is based on GitHub source inspection and file updates only.
- It does not establish that the documentation checker passes.
- It does not certify production readiness or the implementation of product requirements.
- It does not alter application code, database schema, API behavior, CI policy or branch protection.
- Merge is intentionally left to review and exact-head verification.

## 6. Changed files

- `docs/PRD.md`
- `docs/scripts/check-docs.sh`
- `docs/README.md`
- `docs/standards/documentation-excellence.md`
- `docs/standards/README.md`
- `docs/audit/DOCUMENTATION_AUDIT_2026-11-17.md`

