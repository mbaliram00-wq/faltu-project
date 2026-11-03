# Notifications Architecture

**Last Updated:** 2026-08-07
**Status: Partial** — Stage 1 durable in-app inbox (`Notification` table) at `/notifications` + Redis fanout to `ws-gateway` + best-effort outbound channel providers (push/FCM, SMS/email webhooks, console fallback) + device-token registry (`PUT /notifications/devices`) + SETNX idempotent fan-out + **preference center** (`GET/PUT /notifications/preferences` — channel toggles + quiet hours). No real provider credentials in dev.

> **Related:** [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) · [PRIVACY.md](./PRIVACY.md) · [apps/](./apps/) · [FEATURE_FLAGS.md](./FEATURE_FLAGS.md)

---

## 1. Purpose

Define multi-channel notifications for order lifecycle, payments, and ops alerts.

## 2. Channels (target)

| Channel | Use |
| --- | --- |
| Push | Buyer/rider real-time |
| SMS | OTP, critical fallback |
| In-app | Order timeline |
| Email | Receipts, support |
| Webhook | Partners (outbound) |

## 3. Event → template map (initial)

| Event | Audience | Channels |
| --- | --- | --- |
| PAYMENT_CONFIRMED | Buyer | Push + in-app |
| PAYMENT_CONFIRMED (menu store) | Store owner | Push (high priority) + in-app |
| ASSIGNED / PICKED_UP | Buyer | Push |
| DELIVERED | Buyer | Push + email receipt |
| Rider offer | Rider | Push |
| SEV ops | On-call | Pager / Slack (ops, not product) |

**Buyer copy is mode-forked.** `buyerCopy(status, menu)` in `order-reactions.ts` maps each status to a buyer-facing title/body. Dark stores use Blinkit language ("Order placed", "Picking your items", "Packed"). Menu stores use Zomato language ("Waiting for the restaurant", "Restaurant accepted", "Preparing your order"). Statuses with no buyer copy (e.g. dark `STORE_ACCEPTED` auto-accept) set `inbox: false` — the durable inbox record and push channels are skipped, but the user + ops WebSocket mirrors still fire so the open app updates live. `FAILED_DELIVERY` → "Delivery failed", `RE_ATTEMPT` → "Trying again" (both modes, inbox on).

**Store new-order leg.** On `PENDING_PAYMENT` → `PAYMENT_CONFIRMED` (fresh paid order) the reaction also notifies the store owner (`Store.partnerId`) with `title: "New order"`, `priority: 'high'` FCM wake, inbox on. Menu stores only — dark stores auto-accept and need no partner action. The transition CAS guarantees one fire per order; replayed events carry the same `orderId`, so clients dedupe. This leg is best-effort and never blocks the buyer/compliance/webhook legs. The partner app additionally rings a foreground loop (expo-audio) while any paid order waits for acceptance, and reconciles the board on resume/reconnect — push delivery is never the only path to a visible order.

## 4. Requirements

- Idempotent send per `(userId, eventId, channel)`
- User preferences & quiet hours
- PII minimization in payloads
- Provider failover (primary SMS/push vendor)

## 5. Implemented channel providers

`packages/modules/notification/src/providers.ts` — best-effort outbound fan-out
(`deliverChannels`) invoked from the monolith after every `recordNotification`
(order status + substitution events). Delivery failure never breaks the order
flow; the durable in-app inbox remains the source of truth. Wiring via env
(`createChannelProviders`, console fallback when unset):

| Channel | Env | Provider |
| --- | --- | --- |
| Push | `FCM_SERVICE_ACCOUNT` (JSON path or inline) | FCM HTTP v1 (`fcmPushProvider`) — JWT bearer from service-account key; device token resolved from the registry (`PUT /notifications/devices`, per-user latest-updated wins), `PUSH_DEVICE_TOKEN` fallback (mock) |
| Push | unset | `consoleChannelProvider` |
| SMS | `SMS_WEBHOOK_URL` | `webhookChannelProvider` — POST `{to, title, body, data}` JSON, 3s timeout |
| Email | `EMAIL_WEBHOOK_URL` | `webhookChannelProvider` |
| SMS/Email | unset | console |

**Idempotent fan-out:** every monolith delivery keys a Redis SETNX
(`faltu:notif:delivered:{notificationId}`, 24h TTL) before any send — a
duplicate ORDER_STATUS event cannot double-push. Fan-out failure never breaks
the order flow; the durable in-app inbox remains the source of truth.

**Preference center (`GET/PUT /notifications/preferences`):** per-user channel
toggles (`channels.push/sms/email`, default all on) + quiet hours
(`quietStart`/`quietEnd` "HH:MM" wall-clock in `timezone`, default
Asia/Kolkata; equal times or null = no window; overnight windows wrap
midnight). Fan-out is filtered through `filterChannelsFor` — disabled
channels dropped, all channels suppressed during quiet hours. Real provider
credentials remain the only pending external dependency.

## 6. Stage plan

| Stage | Work |
| --- | --- |
| 1 | No product notifications required for API MVP |
| 2 | Worker + templates for order status |
| 3 | Preference center + marketing compliance |

## 7. References

- [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md)
- [SUPPORT_PLAYBOOK.md](./SUPPORT_PLAYBOOK.md)
