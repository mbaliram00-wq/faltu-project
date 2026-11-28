# Documentation reconciliation and polish — 2026-11-23

**Status: Partial** — GitHub source review and documentation-only remediation. No exact-head local/CI execution or production certification.  
**Initial PR base:** `master` at `3356a310f8e7bfc46bbd8db6160c1d8516deafba`.  
**Later observed master:** `047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6`.  
**Pull request:** [#340](https://github.com/mbaliram00-wq/faltu-project/pull/340), **draft**. Branch: `docs/focused-audit-cleanup-20261123`.  
**Scope:** Restaurant food delivery and grocery/quick commerce only.

## Findings resolved in this PR

| Priority | Finding | Remediation | Grounding |
| --- | --- | --- | --- |
| P1 | Operational payment guide retained invalid Razorpay/multi-PSP/Rust/BNPL, simulated capture and settlement instructions | Rewrote [PAYMENT_ARCHITECTURE.md](../PAYMENT_ARCHITECTURE.md) as the current modular-monolith payment contract; obsolete target sections are available through Git history | `packages/modules/payment/src/routes.ts`, `service.ts`, `apps/backend/monolith/src/server.ts` |
| P1 | Legacy inbound webhook, direct confirmation and YouPI advisory semantics were misrepresented as financial authority | Corrected [WEBHOOKS_REFERENCE.md](../WEBHOOKS_REFERENCE.md), [AUTHENTICATION.md](../AUTHENTICATION.md) and [SECURITY.md](../SECURITY.md) to document the disabled 404/403 routes and advisory-only sandbox 202 | Payment routes; `YoupiWebhookDelivery` Prisma model; monolith injection |
| P1 | Payment incident instructions directed operators to manually confirm a transaction | Replaced incident steps with read-only evidence gathering and authorized Finance/provider reconciliation in [RUNBOOK.md](../RUNBOOK.md) | Current API and payment service |
| P1 | Old October Razorpay release checklist and activation commands were embedded in the current runbook | Moved this evidence to [historical release gate archive](../archive/release-gate-evidence-2026-10-22.md); linked active verification guidance from [RELEASE_PROCESS.md](../RELEASE_PROCESS.md) | Release-process chronology and current COD-only production safety decision |
| P1 | Security threat diagram represented Firebase/Firestore, Scylla and a separate API Gateway as current | Replaced primary trust boundary with client → Express monolith/WebSocket → PostgreSQL/Redis and isolated YouPI advisory integration | Backend composition, session/auth and Prisma source |
| P2 | UI guide implied Figma/OKLCH token pipeline, third-party SDKs and legacy apps were deployed | Identified actual CSS/React Native tokens, described Figma and component libraries as proposals, limited active LEE matrix to seven web and five mobile apps | `packages/modules/web-tokens/tokens.css`, `rn-tokens.ts`, `apps/buyer-mobile/src/theme/`, [APP_PORTFOLIO.md](../APP_PORTFOLIO.md) |
| P2 | Navigation, audit freshness, status taxonomy and agent ownership summary were inconsistent | Corrected [documentation index](../README.md), standards metadata and one duplicated event-bus ownership sentence without changing executable agent profiles | Root `AGENTS.md`, documentation standards and `.opencode/agents/` |

## Preserved invariants

- New production checkout remains **COD-only**; YouPI is an explicit **non-production experiment**, and signed observer events never prove bank settlement.
- `POST /payments/:id/confirm` is disabled in the composed monolith (403). Legacy `POST /payments/webhook` is disabled (404). Signed YouPI advisory receipts return `confirmed: false`.
- Existing historical Razorpay order IDs, provider history, refund ledger, migrations and reconciliation liabilities are not deleted.
- Order transitions remain in `packages/modules/order/src/state-machine.ts`; PostgreSQL is durable order/payment/stock truth. All money is integer paisa.
- No application code, package manifests, database schema, migrations, runtime flags, credentials, infrastructure or executable OpenCode agent permissions changed.
- No claims of launched online payments, successful bank reconciliation, release approval or physical-device acceptance were introduced.

## Review ownership and acceptance criteria

| Owner | Review task | Acceptance condition |
| --- | --- | --- |
| `payments-ledger-engineer` + `security-reviewer` | Re-read active provider and webhook wiring, refunds and financial authority | No unsafe manual confirmation, fabricated settlement or dropped historical liability |
| `product-architect` + `backend-data-engineer` | Check monolith boundaries, cross-domain documentation and API alignment | No invented endpoints/modules; operational docs match composed source |
| `mobile-ux-engineer` + `frontend-web-engineer` | Check token guidance, retained app mapping and low-end Android/offline/permission targets | Design targets labeled as targets; no removed apps presented as shipped |
| `qa-reliability` + `test-automation-engineer` | Independent documentary and negative-route checks | Exact-head passing docs/contract gates plus tested refusal/advisory behavior |
| `devops-observability` + `faltu-lead` | Validate archived evidence, CI execution and merge governance | Runner-backed checks execute, head SHA is recorded and independent review completed |

These are repository *role ownership assignments*, **not claims that separate OpenCode subagent processes ran**. OpenCode CLI or physical-device access was unavailable for this GitHub-only pass.

## Verification performed

- GitHub connection authenticated; root `AGENTS.md`, current PR/base/head, package scripts, payment route and monolith composition, database payment/receipt models, order state graph, shared token exports and selected documentation were read.
- Pull-request review verified the scope remained **documentation-only**.
- A GitHub source-readback static pass against intermediate head `e92e0427f55a4035a689fce8a260df16bc265898` inspected **13 changed Markdown files** and resolved **360 relative file links with zero missing file targets**. Code fences were balanced. One noncanonical status line in the agent-team guide was subsequently corrected.
- The link check validates referenced files/directories, **not** deep Markdown anchors. A lightweight prose assertion also identified two false positives from negative statements about retired providers; these are not execution failures or proof of implementation.

**Not performed:** Local checkout/Node/pnpm execution, `pnpm check:docs`, `pnpm check:api-contract`, `pnpm verify`, migration or PostgreSQL/Redis tests, approved YouPI sandbox transactions, browser automation, or Android device acceptance. GitHub mergeability and static documentation review are not CI passes.

## Required exact-head review before merge

On a clean isolated checkout of the **final** PR #340 head, capture SHA, cwd, tool versions, exit codes and sanitized logs:

```bash
git rev-parse HEAD
git status --short
node --version
pnpm --version
pnpm check:docs
pnpm check:api-contract
pnpm check:env-docs
pnpm check:agents
pnpm check:agent-instructions
pnpm verify
```

Use the guarded disposable `TEST_DATABASE_URL` before running any integration suite. Payment security acceptance, run by a separate qualified verifier, must demonstrate: legacy webhook **404**, direct confirm **403**, sandbox-disabled YouPI callback **404**, invalid HMAC rejection, wrong session/amount rejection, duplicate signed receipt idempotency, and valid sandbox receipt **202 with `confirmed: false`** and **zero Payment/Order/Refund/inventory transitions**. Never test with live bank accounts or merchant money.

## Remaining gaps and release decision

- PR #340 was based on an earlier `master` SHA; compare the final diff with the **current** base and resolve any conflicts before merge. A mergeable PR alone does not mean checks passed.
- The documentation checker does not fully resolve heading anchors, parse every Markdown table or verify semantic statements against composed runtime config. A separate fixture-tested regression checker is follow-up work, not something to rush into this docs-only PR.
- Larger historical research and target-architecture documents may still name obsolete services. This remediation is **focused on authoritative operational entry points**, not a complete corpus certification.
- Exact-head CI and independent review remain blockers. **Keep this PR draft and do not deploy, merge, enable prepaid, or modify production settings on this evidence alone.**

## 2026-11-26 consolidation follow-up

Prepared together with the architecture audit and engineering-skill policy in #339. The newer master API matrix rows were preserved (including payment method discovery, prepaid-only checkout and doorstep UPI refusal), and the payment guide and incident notes were updated from the corresponding current route/service source. This follow-up is not an independent full documentation or runtime review; the combined candidate changes executable policy checks and requires regenerated test catalog, supported-Node checker tests, agent/permissions validation, docs/contract gates and full verification before acceptance.
