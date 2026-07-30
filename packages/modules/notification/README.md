# `@faltu/modules/notification`

Stage 1 **durable** in-app inbox via Prisma `Notification` (title/body/data in `content` JSON; `channel=in_app`).

**HTTP:** `/notifications` — list / get / mark read.  
**Writers:** monolith `onStatusChange` → DB + Redis `ws:broadcast` for the WS gateway.

No FCM/SMS/email yet. Docs: [docs/modules/notification.md](../../../docs/modules/notification.md) · [docs/NOTIFICATIONS.md](../../../docs/NOTIFICATIONS.md).
