---
description: Plan a bounded Faltu change with explicit owners, risks and acceptance checks
agent: faltu-lead
---

Plan this request without modifying files or executing production operations:

$ARGUMENTS

First inspect the current branch/head and worktree diff, root and nested AGENTS.md, relevant packages, scripts, routes, schema/migrations, composition-root wiring, existing tests and implementation status. The source tree and exact-head evidence outrank old design documents. If a local checkout or runtime is unavailable, say so.

Provide:
1. Current behavior and evidence with paths; identify observed, inferred and unknown facts.
2. The smallest useful scope, non-goals and impact on buyer, partner, rider, picker and support as applicable.
3. One accountable specialist per file set. Use the existing OpenCode roster; do not launch everyone.
4. P0/P1 risks and explicit approvals for auth, order, money, inventory, schema, secrets, production, releases or shared contracts.
5. Concrete acceptance criteria, negative/offline/retry/accessibility cases and exact repo-supported verification commands.
6. Rollout/rollback and expected cost/contribution-margin impact when relevant.

Keep the Express modular monolith. Money is integer paisa, order transitions use the canonical state machine, PostgreSQL is durable truth and grocery stock is distinct from restaurant menu availability. No code changes, commits, pushes or merges during this planning command.
