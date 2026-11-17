# Stage 1 Reading List

**Last Updated:** 2026-07-25
**Status: Implemented**

> Short path only. Ignore multi-service / multi-app design docs until you need them.
> Full index: [README.md](./README.md) · Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## Day 0 — Run it (45–60 min)

| # | Doc | Why |
| --- | --- | --- |
| 1 | [ONBOARDING.md](./ONBOARDING.md) | Clone → seed → local opaque session → first order |
| 2 | [SETUP.md](./SETUP.md) | Ports, Docker, day-to-day commands |
| 3 | [API.md](./API.md) (sections 1, 8–9, 17) | Live HTTP contract + examples |
| 4 | [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) | When health/auth-session/DB fails |

**Done when:** `GET /health` ok and you can create an order with a seed buyer token.

**Optional smokes (same stack):**

```bash
pnpm demo:e2e    # full order lifecycle + notifications + fail→return stock
pnpm ws:smoke    # WS subscribe + Redis fanout
```

Freeze / sign-off: [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md).

---

## Day 1 — Code map (half day)

| # | Doc | Why |
| --- | --- | --- |
| 5 | [BACKEND_CANONICAL.md](./BACKEND_CANONICAL.md) | Where HTTP and modules live |
| 6 | [MONOREPO.md](./MONOREPO.md) | Packages, exports, verify |
| 7 | [NAMING.md](./NAMING.md) | Faltu vs `@faltu/*` |
| 8 | [modules/order.md](./modules/order.md) · [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) | Order module + transitions |
| 9 | [modules/payment.md](./modules/payment.md) · [modules/inventory.md](./modules/inventory.md) · [modules/notification.md](./modules/notification.md) | Payment + inventory + inbox |

**Code to open:** `apps/backend/monolith/src/server.ts`, `packages/modules/{order,payment,inventory,notification}/src/`

---

## Day 2 — Ship safely

| # | Doc | Why |
| --- | --- | --- |
| 10 | [CONTRIBUTING.md](./CONTRIBUTING.md) | PR rules, gate, blast radius |
| 11 | [DATA_MIGRATION.md](./DATA_MIGRATION.md) | Prisma migrate policy |
| 12 | [AUTHENTICATION.md](./AUTHENTICATION.md) · [AUTHORIZATION.md](./AUTHORIZATION.md) | opaque sessions + owner / role-scoped authorization |
| 13 | [ERROR_HANDLING.md](./ERROR_HANDLING.md) | Error envelope |
| 14 | [TEST_CATALOG.md](./TEST_CATALOG.md) | Real tests vs aspirational pyramid |
| 15 | [RELEASE_PROCESS.md](./RELEASE_PROCESS.md) · [CI_CD_ARCHITECTURE.md](./CI_CD_ARCHITECTURE.md) | How main ships |

**Gate:** `pnpm verify` (or `pnpm verify`).

---

## On-call lite (when you carry pager)

| # | Doc |
| --- | --- |
| A | [ON_CALL.md](./ON_CALL.md) |
| B | [RUNBOOK.md](./RUNBOOK.md) |
| C | [OBSERVABILITY.md](./OBSERVABILITY.md) |
| D | [BACKUP_RESTORE.md](./BACKUP_RESTORE.md) |

---

## Explicitly defer (Planned / design)

Do **not** treat these as runtime contracts for Stage 1:

- Multi-app product specs under `docs/apps/*` (Vite/Expo shells are Stage 1; full product UX is later)
- Dispatch / Typesense / fraud / Temporal / Redpanda deep-dives
- Full [ARCHITECTURE.md](./ARCHITECTURE.md) multi-service diagrams (read with IMPLEMENTATION_STATUS)
- Passkeys / Firebase / BFF auth ADRs (023–028, 038)
- FCM/APNs/SMS providers (inbox is durable in-app only)

When you need product context later: [PRD.md](./PRD.md) · [ROADMAP.md](./ROADMAP.md) · [CONTEXT.md](./CONTEXT.md)

---

## One-line truth hierarchy

1. **Code** → 2. [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) → 3. [API.md](./API.md) + [openapi.yml](./openapi.yml) → 4. Everything else
