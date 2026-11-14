**Status:** Partial

# Agent Inventory and Ownership Remediation — 2026-11-14

**Repository:** `mbaliram00-wq/faltu-project`  
**Audited source baseline:** `master` at `861535b4c54b4dfb031b0ce2dca1c9e5475f7291`  
**Remediation branch:** `chore/agent-instructions-audit-20261114`  
**Related pull request:** [#226](https://github.com/mbaliram00-wq/faltu-project/pull/226)

## Objective and inventory

This is the implementation record for the 2026-11-14 agent inventory and ownership audit. The repository has 16 OpenCode profiles: one primary coordinator (`faltu-lead`) and 15 subagents (six core roles and nine on-demand domain/review specialists). The role count remains unchanged; the audit found boundary and permission problems, not a need for more agents.

The inventory is organized around Faltu's grocery/quick-commerce and restaurant-delivery workflows and its current modular-monolith package layout. No dine-in, table booking or unrelated product areas are introduced.

## Remediation decisions

| Area | Accountable owner | Permission and review boundary |
| --- | --- | --- |
| Coordinator integration | `faltu-lead` | All file edits ask for approval. The lead coordinates and reviews; it cannot bypass specialist ownership through a catch-all edit allow. |
| Authentication/session/tenant security | Backend & Data implementation owner; Security reviewer | Explicit approval for `packages/utils/src/auth.ts`, `dpop.ts`, `login-otp.ts` and WebSocket authorization at `apps/backend/ws-gateway/src/authorization.ts`. Existing monolith auth/server exceptions remain gated. |
| Shared API/client and canonical types | Backend & Data | Direct ownership of `packages/api-client/**` and `packages/types/**`; domain-specific contract changes still require affected domain review. |
| Shared utilities and AI gateway | Backend & Data | Direct ownership of `packages/utils/**` and `packages/ai-gateway/**`, except auth/DPoP/OTP primitives which remain approval-gated. |
| Serviceability | Serviceability & Marketplace | Direct ownership of `packages/modules/catalog/**` and `packages/modules/config/**`; the config serviceability endpoint and coverage index remain distinct from Dispatch H3 rider location. |
| Cart and checkout | Backend & Data (generic cart plumbing) with Serviceability policy ownership | Whole `packages/modules/cart/**` remains approval-gated because generic basket operations and quote/checkout eligibility share the package. Do not grant package-wide direct edit until a clean file-level seam exists. |
| Commercial returns orchestration | Order Lifecycle | Owns return eligibility/resolution and the proposed partial-refund amount derived from returned purchase-price lines. `packages/modules/returns/src/service.ts` remains explicitly approval-gated because it coordinates the proposed amount with physical restock callbacks. |
| Physical returns/restock | Commerce Fulfilment | Owns inspection, disposition and restock behavior. Its profile no longer has direct write access to the mixed returns package. |
| Refund and financial correctness | Payments & Ledger | Validates the proposed commercial refund against authoritative payment/order facts and owns financial refund execution and reconciliation. It remains an approval/review role for the returns package and must review mixed return service changes. |
| Shared event transport | Backend & Data (accountable platform owner) | `packages/modules/event-bus/**` remains approval-gated until transport and domain event contracts are separable. Order owns order event meaning; Analytics owns analytics taxonomy and metrics. |
| Outbound partner webhook delivery | Backend & Data | Owns `packages/modules/webhooks/**` (signed outbound delivery, leases and retry). Payments owns inbound PSP callback verification in the payment flow, not this outbound delivery package. |
| Dispatch, mobile apps, Analytics and migrations | Existing respective specialists | Existing domain ownership is preserved; no new agent is introduced. |

## High-risk permission fixes

1. **Lead wildcard edit:** changed the primary profile's catch-all edit rule from `allow` to `ask`. Specific sensitive paths remain explicitly called out. This prevents the coordinator from bypassing a specialist simply because the file was not listed among the former exceptions.
2. **Authentication gap:** added approval gates after broad Backend & Data allowances for the WebSocket authorization module and shared auth, DPoP and OTP primitives.
3. **Returns overlap:** removed direct returns-package edit access from Commerce Fulfilment; assigned Order Lifecycle as the commercial orchestration owner; kept the mixed refund/restock service file approval-gated; Payments and Fulfilment remain required reviewers.
4. **Shared package inventory:** assigned API client, shared types, non-sensitive utilities and AI gateway to Backend & Data, with explicit security exceptions.
5. **Serviceability and cart/config:** made config serviceability belong to Serviceability. Kept the mixed cart package approval-gated for both Backend & Data and Serviceability rather than treating prose-only review expectations as runtime-enforced ownership.
6. **Event bus and webhooks:** kept event-bus edits approval-gated because transport and event meanings currently share the package. Assigned outbound partner webhook delivery to Backend & Data and separated it from inbound PSP callbacks.

## Static protection

Extended `docs/scripts/check-agent-instructions.mjs` to validate effective permission outcomes for concrete repository paths using OpenCode V2's whole-value wildcard semantics and ordered last-match-wins behavior. In OpenCode V2, `*` matches across path separators and `?` matches one character; the validator deliberately does not use filesystem path-segment glob semantics. The targeted cases cover the lead, nested authentication paths, nested environment files, shell command resources with slash-containing refs, returns overlap, shared packages, config/cart, event-bus and webhook ownership.

See the [official OpenCode Permissions documentation](https://opencode.ai/docs/permissions/). The validator checks source-declared policy outcomes; it does not execute the OpenCode permission engine.

## Deferred structural work

- Split `returns/src/service.ts` into commercial return eligibility/resolution and proposed-amount calculation, a financial refund validation/execution interface, and a physical disposition/restock boundary. Do this only with focused tests for partial returns, refund replay, stock restock idempotency and failure recovery.
- Separate generic cart persistence from serviceability eligibility and quote/checkout policy before granting one agent package-wide direct edit.
- Separate event-bus transport primitives from domain event schema/semantics before granting broad direct edit.
- Keep the current agent count; do not create one agent per app, role or package.
- Keep frozen/unused areas such as the ads expansion and policy-neutral rider-onboarding scaffold without inventing a new ownership role.

## Verification status

- [x] GitHub source inventory and permission frontmatter reviewed.
- [x] Ownership and permission boundaries updated on the remediation branch.
- [x] Static validator extended to assert final exact permission outcomes.
- [ ] `pnpm check:agent-instructions` executed locally on this exact branch/head.
- [ ] `pnpm check:docs`, `pnpm check:monorepo` and `pnpm verify` executed locally.
- [ ] GitHub Actions finished successfully on the exact head with job-level results inspected.
- [ ] OpenCode CLI version, agent discovery and disposable allow/ask/deny runtime probes recorded.
- [ ] Independent QA/Security reviews completed.

This execution used GitHub source operations; there was no local checkout or OpenCode runtime available. No local command, build, test, CLI discovery or runtime permission probe is claimed as passed. The PR remains a draft until the exact-head CI and runtime checks above are satisfied.
