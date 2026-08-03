# Stage 60 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 60 **lite** done enough (mark notification unread)

> Complements Stage 1–59. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Mark unread (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `PATCH /notifications/:id/unread` |
| A2 | Effect | status PENDING + content.read false |
| A3 | Client | `markNotificationUnread` |
| A4 | Buyer | Mark unread on read rows |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | read then unread |

---

## C. Deferred

- Bulk mark unread
