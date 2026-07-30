# Stage 59 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 59 **lite** done enough (delete notification)

> Complements Stage 1–58. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Delete (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Route | `DELETE /notifications/:id` → `{ deleted, id }` |
| A2 | Auth | Owner only; 403/404 for others |
| A3 | Client | `deleteNotification` |
| A4 | Buyer | × button on inbox row |

---

## B. Quality gate

| # | Check | How |
| --- | --- | --- |
| B1 | `pnpm typecheck` | |
| B2 | `pnpm test` | |
| B3 | `pnpm check:api-contract` | |
| B4 | `pnpm demo:e2e` | delete second notif when present |

---

## C. Deferred

- Soft-delete / archive
- Bulk delete selected
