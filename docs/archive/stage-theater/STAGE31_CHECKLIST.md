# Stage 31 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 31 **lite** done enough (structured cancel codes)

> Complements Stage 1–30. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Cancel codes (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Codes | `CHANGED_MIND`, `FOUND_CHEAPER`, `TOO_SLOW`, `DUPLICATE`, `OTHER` |
| A2 | Body | `POST /orders/:id/cancel` `{ code?, reason? }` |
| A3 | Store | Redis JSON `{ code, reason }` (Stage 29 plain text still readable) |
| A4 | Response | `cancelCode` + `cancelReason` (display: free text or code label) |
| A5 | Timeline | Both fields on `GET /orders/:id/timeline` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `cancelOrder(id, { code?, reason? })` + `CANCEL_REASON_CODES` |
| B2 | Buyer | Prompt for code + free-text on Cancel |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | cancel with code + reason |

---

## D. Deferred

- Required code for ops cancels
- Prisma audit column
- Analytics rollup by code
