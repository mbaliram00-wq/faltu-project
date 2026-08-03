# Stage 32 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 32 **lite** done enough (return reason + codes on timeline)

> Complements Stage 1–31. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Return reason meta (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Codes | `DAMAGED`, `WRONG_ITEM`, `EXPIRED`, `QUALITY`, `OTHER` |
| A2 | Body | `POST /orders/:id/return` `{ reason?, code? }` |
| A3 | Store | Redis `werone:order:return-reason:{id}` JSON |
| A4 | Response | `reason` (display) + `returnCode` |
| A5 | Timeline | `returnReason` + `returnCode` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `requestOrderReturn(id, reason?, { code? })` + `RETURN_REASON_CODES` |
| B2 | Buyer | Prompt for code + free-text; Track shows return meta |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | return with code + timeline |

---

## D. Deferred

- Required code for returns
- Prisma audit column
- Photo evidence attach
