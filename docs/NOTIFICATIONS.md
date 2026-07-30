# Notifications Architecture

**Last Updated:** 2026-07-25
**Status: Partial** — Stage 1 durable in-app inbox (`Notification` table) at `/notifications` + Redis fanout to `ws-gateway`. No FCM/SMS/email providers.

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
| ASSIGNED / PICKED_UP | Buyer | Push |
| DELIVERED | Buyer | Push + email receipt |
| Rider offer | Rider | Push |
| SEV ops | On-call | Pager / Slack (ops, not product) |

## 4. Requirements

- Idempotent send per `(userId, eventId, channel)`
- User preferences & quiet hours
- PII minimization in payloads
- Provider failover (primary SMS/push vendor)

## 5. Stage plan

| Stage | Work |
| --- | --- |
| 1 | No product notifications required for API MVP |
| 2 | Worker + templates for order status |
| 3 | Preference center + marketing compliance |

## 6. References

- [WEBHOOKS_REFERENCE.md](./WEBHOOKS_REFERENCE.md)
- [SUPPORT_PLAYBOOK.md](./SUPPORT_PLAYBOOK.md)
