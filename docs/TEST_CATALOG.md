# Stage 1 Test Catalog

**Last Updated:** 2026-07-25
**Status: Implemented** — inventory of **live** tests in this monorepo (excludes node_modules).

> Distinguishes reality from the aspirational pyramid in [TESTING_STRATEGY.md](./TESTING_STRATEGY.md).
> **Related:** [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) · [CONTRIBUTING.md](./CONTRIBUTING.md)

---

## 1. How to run

| Suite | Command |
| --- | --- |
| Unit | `pnpm test` (Vitest) |
| Integration | `pnpm test:integration` (needs Postgres/Redis as in CI) |
| Full verify | `pnpm verify` |

## 2. Unit tests (workspace)

| File | Area | Behaviors covered (summary) |
| --- | --- | --- |
| `packages/utils/src/auth.test.ts` | Auth utils | Token/sign/verify related cases |
| `packages/utils/src/env.test.ts` | Env | Zod env parsing / defaults |
| `packages/utils/src/error.test.ts` | Errors | AppError JSON / helpers |
| `packages/utils/src/logger.test.ts` | Logging | Logger construction / redaction expectations |
| `packages/utils/src/validate.test.ts` | Validation | Request validation helper |
| `packages/modules/order/src/order.test.ts` | Orders | Order validators |
| `packages/modules/order/src/access.test.ts` | Orders | Owner-or-admin access helper |
| `packages/modules/order/src/state-machine.test.ts` | Orders | Legal/illegal transitions |
| `packages/modules/payment/src/payment.test.ts` | Payments | Checkout/confirm domain |
| `packages/modules/payment/src/refund-engine.test.ts` | Payments | Refund engine logic |
| `packages/modules/inventory/src/inventory.test.ts` | Inventory | Validators, aggregate, reserve |

## 3. Integration tests

| File | Area |
| --- | --- |
| `apps/backend/monolith/src/server.integration.test.ts` | HTTP server integration against real deps in CI |

## 4. Not present yet (Planned in TESTING_STRATEGY)

- Pact / contract tests beyond `check:api-contract`
- k6 load suites wired to CI
- Detox / mobile E2E
- Chaos experiments
- Full browser E2E

## 5. Coverage expectations

- New domain logic: unit tests in the same package.
- New HTTP routes: extend integration test or module tests + OpenAPI.
- Do not claim coverage metrics that CI does not publish.

## 6. References

- `vitest.config.ts`, `vitest.integration.ts`
- [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)


| `packages/modules/payment/src/checkout.test.ts` | Checkout amount rules, webhook secret, onConfirmed |
