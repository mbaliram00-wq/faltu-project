# Documentation reconciliation — 2026-11-23

**Status: Partial** — source-only documentation cleanup; NOT current-head test or release certification.
**Inspected baseline:** `master` at `3356a310f8e7bfc46bbd8db6160c1d8516deafba`.
**Product scope:** restaurant food delivery and grocery / quick commerce only.

## Changes and traceability

| Area | Refinement | Source of authority |
| --- | --- | --- |
| Checkout | Production COD-only, isolated YouPI sandbox-only new prepaid, no new Razorpay checkout; paisa/ownership/idempotency retained | `packages/modules/payment/src/routes.ts`, `service.ts`, `apps/backend/monolith/src/server.ts` |
| Provider trust | Direct confirm disabled (403), legacy PSP webhook disabled (404), YouPI HMAC notification advisory only (`confirmed: false`) | `packages/modules/payment/src/routes.ts`, `apps/backend/monolith/src/server.ts` |
| Historic financial state | Retain prior Razorpay ledger, provider correlation, refund liabilities; no false paid or refunded status | `packages/modules/payment`, `docs/YOUPI_SANDBOX_TESTING.md` |
| Operations | Remove unsafe manual confirm instruction from payment incident response | `docs/RUNBOOK.md` |
| UX | Align retained inventory: seven web, five Expo mobile, two shared app-domain packages; define pending/error/offline/permission/retry acceptance targets | `apps/`, `docs/APP_PORTFOLIO.md`, `packages/modules/web-tokens`, `apps/buyer-mobile/src/theme/` |
| Release and standards | Label October PSP release table historical, normalize status labels, remove duplicated event-bus ownership sentence, refresh navigation | `docs/RELEASE_PROCESS.md`, `AGENTS.md`, documentation standards |

**No implementation changes:** This branch does not change runtime handlers, order state machine, inventory, authentication logic, Prisma schema/migrations, package dependencies, infrastructure, executable OpenCode profiles or financial data. No live money was accessed.

## Review owners and acceptance

- **Payments + Security:** Compare active composition with docs; no callback, 202 response, browser redirect or UTR may be mistaken for bank settlement. Preserve historical provider liabilities and keep refund executor fail-closed.
- **Mobile UX + Web:** Verify each retained app’s runtime theme and accessible loading/empty/error/offline/permission/retry states, not merely the proposed component names.
- **Backend + QA:** Check links and critical narrative against `API.md`, `API_CONTRACT_MATRIX.md`, `openapi.yml` and actual mounted routes; inspect the changed-file diff for unsupported claims.
- **DevOps + Lead:** Review historical versus current CI/verification claims, exact SHA and branch safety before approval.

## Verification boundaries

**Performed:** GitHub source review, branch creation, targeted documentation-only edits and GitHub readback planned in the current task.

**Not executed:** Local checkout or `pnpm check:docs`, `pnpm check:api-contract`, `pnpm check:env-docs`, `pnpm check:agents`, `pnpm verify`, PostgreSQL/Redis integration, E2E browser, real sandbox provider or Android device. The 20 configured OpenCode agent profiles were inspected as repository files; no independent OpenCode agent was launched.

Required on the **exact PR head** in a clean isolated checkout:

```bash
git rev-parse HEAD
git status --short
pnpm check:docs
pnpm check:api-contract
pnpm check:env-docs
pnpm check:agents
pnpm check:agent-instructions
pnpm verify
```

The payment-sensitive negative cases are: legacy webhook 404, direct client confirm 403, disabled YouPI callback 404, invalid HMAC refusal, session mismatch rejection, same-ID replay deduplication and valid sandbox advisory 202 with no Payment/Order/Refund/inventory mutation. Use a guarded disposable `TEST_DATABASE_URL`; no production bank accounts or shared test databases.

## Residual work

- The current `check-docs.sh` validates file links and status-label presence but not all heading anchors or semantic prose. A parser-backed, fixture-tested check remains follow-up work.
- Older target/research docs may retain obsolete provider/app topology. The current operational entry points were prioritized; the entire 543-file corpus is not certified.
- Branch protection, CI runner execution, payments, refunds, native builds and device acceptance are separate gates and remain unresolved by this documentation-only correction.
