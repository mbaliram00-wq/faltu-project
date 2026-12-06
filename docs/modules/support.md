# support Module

**Last Updated:** 2026-12-04
**Status: Implemented**
**Package:** `@faltu/modules/support`
 · **Mount:** `/support`

## Overview

Buyer support cases (tickets) with a message thread. Intent is a routing
hint from the deterministic ticket classifier — wired at the monolith
composition root (modules must not import siblings). Advisory only.

## Files

`packages/modules/support/src/` — routes, service, validators, types.

## Model

`SupportCase` (`Prisma`): `buyerId`, `orderId?`, `subject`, `status`
(`OPEN` | `RESOLVED` | `CLOSED`), `intent` (routing hint), `agentId?`,
timestamps + `resolvedAt`.

`SupportCaseMessage`: `caseId` (cascade delete), `authorId`,
`authorRole` (`buyer` | `support` | `admin`), `body`.

## Status machine

```
OPEN ⇄ RESOLVED → CLOSED (terminal)
```

- Buyer replies only while `OPEN`.
- `CLOSED` rejects all writes.
- Reopen (`RESOLVED` → `OPEN`) clears `resolvedAt`.
- **Transition table (Stage 1 R7)** — `SUPPORT_CASE_TRANSITIONS` in `types.ts`, enforced by
  `updateCase` (a same-status patch stays an idempotent no-op; an illegal move → 409
  `INVALID_CASE_TRANSITION`):

  | From | To |
  | --- | --- |
  | `OPEN` | `RESOLVED`, `CLOSED` |
  | `RESOLVED` | `OPEN`, `CLOSED` |
  | `CLOSED` | — (terminal) |

## HTTP

| Method | Path | Auth |
| --- | --- | --- |
| POST | `/support` | buyer/rider — open case (initial message + classified intent); a supplied `orderId` must be owned by the buyer or the rider's current assignment |
| GET | `/support` | buyer (own) / admin/support — filters `status`/`limit`/`orderId` (exact order filter for ops) |
| GET | `/support/:id` | owner / admin/support — with message thread |
| POST | `/support/:id/replies` | buyer (own, OPEN) / admin/support |
| PATCH | `/support/:id` | admin/support — `status`/`intent` |
| GET | `/support/:id/timeline` | owner / admin/support — case messages + the order's authoritative event trail, time-ordered (W7); the linked order is re-authorized on every read |

## Composition

Monolith injects `classify: (text) => ({ intent })` backed by
`classifyTicket` + `topTicketIntent` from `@faltu/modules/moderation`.
Classifier failure falls back to `other`.

It also injects `canAccessOrder(orderId, viewer)`, which resolves the order
through the order module and a rider's assignment through the dispatch module.
Support never imports either sibling domain (ADR-013). The port is absent →
linked-order operations fail closed.

## Linked-order authorization (P0 #427)

A case's optional `orderId` is not a capability. Creating an order-linked case
requires the authenticated buyer to own that order, or the rider to hold its
**current** dispatch assignment. Case attribution must equal the authenticated
actor — a caller cannot open a case for another buyer/rider and inherit their
order access. Shared-store membership is explicitly not access, and
assistant/manager roles cannot open customer cases. Missing, foreign and
unowned orders all return the same `403 Linked order not accessible` so the
response cannot confirm that an unrelated order exists.

Timeline reads re-run the same authorization on every request. A case created
before this rule (or one whose rider was reassigned) still returns its own
messages, but its order trail is omitted. Authorized `support`/`admin` roles
retain the operational view through the same `order:read` role matrix used by
the order routes. The check happens outside the case-ownership check: owning a
malformed legacy case does not grant access to the order it points at. A failing
or unconfigured authorization port degrades to case messages only.

Creation is not idempotent yet. When create-time idempotency replay is added,
it must run **after** actor binding and be scoped to the same principal and
payload; a replay must never return another account's case, and timeline
reauthorization still applies to every replayed case.

## Case timeline (Stage 1 W7)

`GET /support/:id/timeline` merges the case's own messages with the **authoritative** order event
trail (`OrderEvent`: every status transition with its actor), ordered by time.

- The order events are the truth about the order; the messages are what the buyer said about it.
  An agent needs both, and they must not be confused with each other — every entry carries
  `kind: 'order' | 'case'`.
- The order trail is read through an injected dep (`orderTimeline`), wired at the composition root:
  the support module never imports the order module (ADR-013).
- The linked order is re-authorized on every read through the injected
  `canAccessOrder` port (buyer ownership, current rider assignment, or
  authorized ops). Denial omits order events without disclosing the order's
  event trail; the case's stored link id is still returned to the case owner.
- A missing order or a failing trail never hides the case — the timeline degrades to the
  messages.

## Refund linkage (Stage 1 R7)

A support case is the **authorization** for a support-role refund. The payment module never
imports this module (ADR-013) — the monolith wires a `supportRefunds` gate into the payment
service, which asserts:

- the case exists,
- `intent = 'refund'`,
- status is exactly `OPEN` or `RESOLVED`,
- the case is bound to the payment's exact order (`orderId`); missing and mismatched order links are rejected,
- the case belongs to the payment's buyer (`buyerId` must equal `Payment.userId`), and
- the case is buyer-owned, not rider-owned (`riderId` must be null).

Only Support manual-refund requests may attach a `caseId`; Admin refunds must omit it.
This prevents an Admin/system refund from being mislabeled in the Support case history.

The refund protocol takes the case-scoped PostgreSQL advisory lock while validating the
case and committing a durable `PENDING` refund-ledger claim. The lock is released before
PSP network I/O; case status/intent changes remain blocked by the pending claim, or by a
processed refund whose `supportCaseAuditRecordedAt` has not yet been written. The audit
message and ledger audit timestamp commit together under the same case lock.

## Out of scope (future phases)

Photo evidence, AI reply drafts (moderation `suggestReplyDrafts` seam),
SLA timers, assignment queues.
