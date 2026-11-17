# Support Operations Playbook

**Last Updated:** 2026-07-25
**Status: Partial** — process for Stage 1 API support; full agent app tooling Planned.

> **Related:** [ORDER_STATE_MACHINE.md](./ORDER_STATE_MACHINE.md) · [PAYMENT_ARCHITECTURE.md](./PAYMENT_ARCHITECTURE.md) · [PRIVACY.md](./PRIVACY.md) · [TROUBLESHOOTING.md](./TROUBLESHOOTING.md)

---

## 1. Scope

Help L1/L2 support engineers diagnose order and payment issues against Stage 1 systems without elevating every ticket to eng on-call.

## 2. Permissions

| Action | Who |
| --- | --- |
| Read order/payment by id | Support with admin opaque session **or** eng |
| Force status transition | Policy-gated; prefer eng for illegal edges |
| Refund | **Automatic** — cancelling a paid order refunds the Payment row in-process; returns refund on approve (inspectReturnRequest). No manual PSP console step in Stage 1 |
| Export user data | Privacy process |

Never share raw bearer tokens, session dumps or PII over chat.

## 3. Common issues

| Customer report | Checks | Resolution path |
| --- | --- | --- |
| Order not found | UUID, correct account | Verify buyer id; admin list by buyerId |
| Stuck status | OrderEvent history | Legal transition via PATCH; else eng |
| Double charged | Payment rows + gatewayTxId | Idempotent confirm; reconcile with PSP |
| Payment pending | Checkout without confirm | Guide client confirm or cancel policy |
| Wrong items/price | OrderItems paisa | Document; approve return (auto-refund) or reject |
| "Where is my order" | Order page status + ETA; Payment column in Returns | Point buyer to in-app order tracking; no eng escalation |
| Return rejected complaint | ReturnRequest.verified + reason | Support can re-inspect; explain rejection evidence |

## 4. Ticket severity

Map to INCIDENT_MANAGEMENT when many users affected; else normal ticket SLA.

## 5. Escalation to eng

- Suspected data corruption
- Payment ledger mismatch
- Security/abuse
- SEV-1/2 production

Provide: order id, payment id, timestamps, `X-Request-Id` if any.

## 6. Audit

Record support actions (who/when/why) in ticket system. OrderEvent captures system status changes.

## 7. References

- [ON_CALL.md](./ON_CALL.md)
- [API.md](./API.md)
