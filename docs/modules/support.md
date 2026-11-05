# support Module

**Last Updated:** 2026-10-22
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
| POST | `/support` | buyer — open case (initial message + classified intent) |
| GET | `/support` | buyer (own) / admin/support — filters `status`/`limit`/`orderId` (exact order filter for ops) |
| GET | `/support/:id` | owner / admin/support — with message thread |
| POST | `/support/:id/replies` | buyer (own, OPEN) / admin/support |
| PATCH | `/support/:id` | admin/support — `status`/`intent` |
| GET | `/support/:id/timeline` | owner buyer / admin/support — case messages + the order's authoritative event trail, time-ordered (W7) |

## Composition

Monolith injects `classify: (text) => ({ intent })` backed by
`classifyTicket` + `topTicketIntent` from `@faltu/modules/moderation`.
Classifier failure falls back to `other`.

## Case timeline (Stage 1 W7)

`GET /support/:id/timeline` merges the case's own messages with the **authoritative** order event
trail (`OrderEvent`: every status transition with its actor), ordered by time.

- The order events are the truth about the order; the messages are what the buyer said about it.
  An agent needs both, and they must not be confused with each other — every entry carries
  `kind: 'order' | 'case'`.
- The order trail is read through an injected dep (`orderTimeline`), wired at the composition root:
  the support module never imports the order module (ADR-013).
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
