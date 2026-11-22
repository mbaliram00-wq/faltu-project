# Notification Module

**Last Updated:** 2026-07-25
**Status: Partial** — durable in-app inbox (Prisma); no push providers
**Package:** `@faltu/modules/notification` · **Path:** `packages/modules/notification`
**Mount:** `/notifications` on `@faltu/monolith`

---

## Fit in Stage 1

Persists rows in Prisma `Notification`:

| Column | Stage 1 use |
| --- | --- |
| `type` | e.g. `ORDER_STATUS` |
| `channel` | always `in_app` |
| `content` | JSON `{ title, body, data, read }` |
| `status` | `PENDING` → `READ` on mark-read |
| `userId` | buyer (or target user) |

Order transitions record for the **buyer** and the monolith publishes Redis `ws:broadcast` so `ws-gateway` can push to `user:{buyerId}`.

No FCM, SMS, or email providers.

## HTTP

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/notifications` | opaque session — own rows; admin/support global newest; Stage 34 `?unreadOnly=` |
| `GET` | `/notifications/unread-count` | opaque session — Stage 21 `{ unread }` for caller |
| `POST` | `/notifications/read-all` | opaque session — Stage 21 mark all caller notifs READ |
| `GET` | `/notifications/:id` | opaque session — owner or admin/support |
| `PATCH` | `/notifications/:id/read` | opaque session — owner only |

## Code map

```text
packages/modules/notification/src/
  store.ts    Prisma repository + content mapping
  routes.ts   HTTP
  types.ts
  index.ts
```

## Cross-module

| Interaction | Stage 1 |
| --- | --- |
| Order | Monolith injects `onStatusChange` → `recordNotification` |
| WS gateway | Monolith `PUBLISH ws:broadcast`; gateway fans out |
| Payment | Via order advance hooks |
