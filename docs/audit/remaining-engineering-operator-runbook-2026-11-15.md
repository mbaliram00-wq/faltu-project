# Faltu remaining engineering operator runbook — 2026-11-15

**Scope:** unresolved GitHub Actions allocation, add-items kill switch, inventory reconciliation, Bihar city onboarding and ETA measurement.  
**Repository:** private `mbaliram00-wq/faltu-project`  
**Rule:** this is an operator procedure and implementation sequence, not evidence that any production environment has been changed or verified.

## 1. Current release blocker — GitHub Actions runner allocation

### Exact evidence recorded

| Ref | Workflow run | Raw job result |
|---|---:|---|
| Master | [CI 43730433747](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433747) | Failed before project steps; runner allocation absent |
| Master | [Mobile CI 43730433914](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433914) | Failed before project steps; runner allocation absent |
| PR #245 | [CI 43732124240](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43732124240) | Gate, integration, Docker and aggregate: `runner_id=0`, empty runner name, zero steps |
| PR #245 | [Mobile CI 43732124150](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43732124150) | All 18 jobs: `runner_id=0`, empty runner name, zero steps |
| PR #242 | [CI 43731000789](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43731000789) | Gate, integration and Docker step arrays empty; aggregate failed |

These results establish that the recorded jobs did not execute repository commands. They do **not** establish whether the cause is billing, repository Actions policy, hosted-runner entitlement, concurrency, scheduler capacity or another platform condition. Do not claim a specific cause until the owner inspects the UI/account settings.

### Owner recovery sequence

1. Open **Repository Settings → Actions → General**. Confirm Actions are enabled and the repository's policy permits the workflows/actions this repo uses. Do not broaden allowed third-party actions as a diagnostic shortcut.
2. Open the account's **Settings → Billing & licensing → Budgets and alerts / Usage**. Check GitHub Actions included compute, metered usage, storage and whether an enforced budget or spending limit has stopped further use. Do not raise spending limits without the account owner's explicit cost approval.
3. Open **Repository Settings → Actions → Runners** (and the account/org runner page when applicable). Inspect active jobs, queued jobs, hosted-runner availability, maximum concurrency and any runner-group restrictions. Confirm that the configured labels are available: the CI workflow uses `ubuntu-latest`; Mobile CI uses `ubuntu-24.04`.
4. Open one failed job in the GitHub UI and capture the complete annotation/reason, not only the final red status. Compare with the raw Jobs API fields below. If GitHub's UI identifies a platform-side provisioning failure after repository/account checks, raise a GitHub Support request and attach the run IDs.
5. After the owner-side cause is resolved, rerun the failed jobs on the **current exact PR head**. Confirm each applicable job has a real runner assignment, at least one executed step and a readable log. Then require passing CI gate, PostgreSQL/Redis integration and applicable Mobile CI before marking verification complete.

Optional read-only metadata check with GitHub CLI (requires an authenticated `gh` session with Actions read access):

```bash
REPO=mbaliram00-wq/faltu-project
RUN_ID=43732124240
gh api "repos/$REPO/actions/runs/$RUN_ID/jobs" --paginate \
  --jq '.jobs[] | {name, conclusion, runner_id, runner_name, steps: (.steps | length)}'
```

Do not:
- convert zero-step failures to green or waive required checks;
- change `runs-on` to arbitrary runner labels without evidence;
- add an untrusted self-hosted runner as a workaround;
- make the repository public to obtain branch protection;
- merge or deploy an unverified head.

**Branch governance:** current branch metadata reports `master.protected=false`. The documented manual gate is an interim human process, not technical enforcement. Keep it in force until the private-repository protection/plan limitation is resolved and exact-head runner-backed checks pass.

References: [GitHub Actions troubleshooting](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows), [Actions billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage), [Actions limits](https://docs.github.com/en/actions/reference/limits), [viewing current jobs](https://docs.github.com/en/actions/how-tos/manage-runners/github-hosted-runners/view-current-jobs).

## 2. Add-items feature flag — keep disabled

The code default for `add_items_after_checkout` is `enabled=false`. This is only a default. The effective flag combines built-in defaults, PostgreSQL rows (when configured) and the Redis `faltu:flags` overlay, which wins. The monolith runtime path must use the same PostgreSQL + Redis dependencies as the config API; see [PR #247](https://github.com/mbaliram00-wq/faltu-project/pull/247).

For the authorized admin read/write procedure, use [FEATURE_FLAGS.md — High-risk gate](../FEATURE_FLAGS.md#high-risk-gate-add_items_after_checkout). The operator must:
- read back the effective flag in each environment;
- require `killSwitch=true` and effective `enabled=false`;
- repeat read-back after deployment/restart;
- preserve the disabled state until [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229) has request-scoped mutation identity, durable replay outcome, stock/payment/order recovery and exact-head fault-injection tests.

Do not access or change production flag values as part of a source-code PR. A successful admin PATCH response is not a substitute for a runtime/checkout smoke test in the target environment.

## 3. Add-items mutation correctness — issue #229

The current implementation uses one fixed stock operation key per order and crosses separate stock, payment and order writes. Do not re-enable it or call the current flow idempotent.

Required implementation order:
1. Require and validate a caller-generated `Idempotency-Key` on `POST /orders/:id/items`.
2. Persist a distinct order-mutation record keyed by buyer + order + request key, with canonical payload hash, lifecycle state and durable response/outcome. A payload hash is not the request identity.
3. Make a same-key/same-payload retry return the recorded result without repeating stock, payment or order effects; reject same-key/different-payload with a deterministic 409.
4. Permit two different keys with identical payloads as two intentional add operations.
5. Assign request-specific deterministic stock operation keys and recover/compensate failures after reserve, payment increase and append. Never swallow a failed compensation.
6. Add PostgreSQL concurrency and fault-injection tests at every side-effect boundary. Update OpenAPI, API docs, contract matrix and all clients before enabling.

## 4. Inventory reconciliation — issue #172

Keep `reconcileStore` read-only. The current implementation does not establish the full relationship between all open-order demand and SOFT/HARD reservations, nor validate every add-item/substitution stock journal by kind, status, hash and expected quantity.

Next steps:
1. Define a canonical expected stock-effect ledger for create, add-item, substitution, cancellation, delivery, RTO and return.
2. Compare order events and durable stock operations by exact operation identity; label missing, duplicate, stale, mismatched and unlinked effects separately.
3. Add fault-injection and concurrent retry tests against disposable PostgreSQL/Redis.
4. Only consider a repair workflow after separate operator authorization, reviewer, immutable reason/audit and verified physical-count evidence exist.

Never auto-correct stock from inferred order intent. Do not run repair SQL against production from this audit.

## 5. Bihar city provisioning — issue #228

Do not add a guessed Bihar city record or copy Gurgaon/Bengaluru delivery fees, opening hours, coordinates, radius or SLA.

Product/Operations must supply and approve:
- city and launch outlet list;
- verified outlet coordinates and service boundaries;
- timezone and actual operating hours;
- grocery and restaurant delivery radius, fees and free-delivery threshold;
- promised/observed SLA policy;
- picking/kitchen capacity, rider capacity, support coverage and holiday exceptions.

Then implement a durable draft → review → publish → disable lifecycle in PostgreSQL, bind each outlet to its approved city, make draft/disabled/incomplete cities fail closed, and test multiple outlets, timezone edges, cache invalidation and checkout consistency. No new city should accept orders until staging acceptance and operational sign-off.

## 6. ETA measurement — issue #173

Treat the 10-minute objective as a product target, not a universal customer promise. Before prediction or map-vendor changes:
1. Derive stage durations from `OrderEvent`: payment→store accepted, store accepted→packed, packed→assigned, assigned→picked up, picked up→delivered, and total payment→delivery.
2. Segment restaurant and grocery/dark-store flows, retries and cancellations; do not mix Mode F and Mode Q.
3. Define bounded, access-controlled ETA prediction snapshots so predictions can be compared with actual delivery without recording every mobile poll.
4. Report sample count plus p50/p90/p95, signed/absolute ETA error, interval coverage, fallback share and GPS freshness.
5. Shadow-evaluate deterministic capacity signals before buyer-visible rollout. No ML ETA or new map vendor until measured lift justifies cost.

## 7. Execution order and exit criteria

| Order | Work | Exit condition |
|---|---|---|
| 0 | Restore Actions runner allocation | Exact-head CI + integration + applicable Mobile CI all execute and pass |
| 1 | Verify effective add-items kill switch | Per-environment read-back confirms kill switch true and feature disabled |
| 2 | Fix add-items mutation idempotency | Durable recovery + concurrency/fault-injection tests pass; clients/contracts updated |
| 3 | Complete inventory reconciliation | Read-only discrepancy coverage is complete; physical-count-only repair gate documented |
| 4 | Approve and provision Bihar city | Approved operating inputs, durable publish lifecycle and staging checkout pass |
| 5 | Establish ETA baseline | Mode-separated, privacy-reviewed metrics have representative sample counts and defined guardrails |

Do not start composition-root extraction, microservice migration, ML ETA or additional infrastructure while P0 reliability and money/stock correctness remain unresolved.
