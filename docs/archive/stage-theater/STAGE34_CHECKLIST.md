# Stage 34 Lite Checklist

**Last Updated:** 2026-07-29  
**Status: Implemented** — Stage 34 **lite** done enough (inbox `unreadOnly` filter)

> Complements Stage 1–33. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Unread list filter (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Query | `GET /notifications?unreadOnly=true` (also `1` / `yes`) |
| A2 | Filter | `status ≠ READ` (same as unread-count) |
| A3 | Scope | Buyer: own rows; admin/support: global with filter |
| A4 | Limit | Still respects `limit` (cap 100) |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `listNotifications({ unreadOnly: true })` |
| B2 | Buyer | Inbox toggle **All** / **Unread only** |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | unreadOnly list before mark-all |

---

## D. Deferred

- Push / email channel sync on mark-all
- Admin mark-all for another user
- Cursor pagination
