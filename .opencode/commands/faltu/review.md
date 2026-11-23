---
description: Independent read-only review of an exact diff, branch or pull request
agent: qa-reliability
subagent: true
---

Independently review this exact-head target without modifying any file:

$ARGUMENTS

Identify the repository, base and head revisions, diff and applicable AGENTS.md before assessing changes. Read source, route mounts, schemas, callers, tests and relevant contracts. If only a PR description, authored tests or CI status summary is visible, explicitly distinguish it from executed verification.

Report actionable findings first, ordered P0 to P3, with path/line, reproduction or falsifiable failure scenario, user/business impact and the smallest safe repair. Investigate order state/OrderEvent integrity, integer-paisa totals, payment callback trust and idempotency, refund/payout reconciliation, inventory concurrency, tenant/role isolation, dependency and Android regressions wherever relevant. Check happy, empty, loading, failed, offline, retry, timeout, duplicate, out-of-order and accessibility flows.

Map each acceptance criterion to PASS, FAIL or NOT TESTED and cite exact test command, exit code and revision when available. Separate runner/infrastructure failures from code/test failures; do not assume a failure source without job logs. Flag independent security or migration review when relevant. Suggest exact next commands, using guarded disposable test resources only.

This is a read-only review. No patches, database mutations, network payments, commits, pushes, merges or permission changes.
