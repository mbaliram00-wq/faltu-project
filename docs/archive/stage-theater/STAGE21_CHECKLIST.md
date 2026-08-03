# Stage 21 Lite Checklist

**Last Updated:** 2026-07-26  
**Status: Implemented** — Stage 21 **lite** done enough (inbox unread + mark-all)

> Complements Stage 1–20. Live map: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md)

---

## A. Unread + mark-all (done enough)

| # | Check | How |
| --- | --- | --- |
| A1 | Count | `GET /notifications/unread-count` → `{ unread }` |
| A2 | Mark all | `POST /notifications/read-all` → `{ updated }` |
| A3 | Scope | Caller's `userId` only (`status ≠ READ`) |
| A4 | Order | Static paths registered before `/:id` |

---

## B. Client + UI (done enough)

| # | Check | How |
| --- | --- | --- |
| B1 | Client | `getNotificationUnreadCount` / `markAllNotificationsRead` |
| B2 | Buyer | Unread badge + **Mark all read** |

---

## C. Quality gate

| # | Check | How |
| --- | --- | --- |
| C1 | `pnpm typecheck` | |
| C2 | `pnpm test` | |
| C3 | `pnpm check:api-contract` | |
| C4 | `pnpm demo:e2e` | unread → read-all → 0 |

---

## D. Deferred

- ~~`?unreadOnly=true` list filter~~ → **Stage 34**
- Push / email channel sync on mark-all
- Admin mark-all for another user
