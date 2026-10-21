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
| GET | `/support` | buyer (own) / admin/support — filters `status`/`limit` |
| GET | `/support/:id` | owner / admin/support — with message thread |
| POST | `/support/:id/replies` | buyer (own, OPEN) / admin/support |
| PATCH | `/support/:id` | admin/support — `status`/`intent` |

## Composition

Monolith injects `classify: (text) => ({ intent })` backed by
`classifyTicket` + `topTicketIntent` from `@faltu/modules/moderation`.
Classifier failure falls back to `other`.

## Refund linkage (Stage 1 R7)

A support case is the **authorization** for a support-role refund. The payment module never
imports this module (ADR-013) — the monolith wires a `supportRefunds` gate into the payment
service, which asserts:

- the case exists,
- `intent = 'refund'`,
- the case is not `CLOSED`,
- the case is bound to the payment's own order (`orderId`), and
- an open case must name an order at all.

After a successful refund the gate appends an audit message to the case
("Refund issued: … paisa from payment …"). Admins may pass the same `caseId` for that audit
note; they are not forced to.

## Out of scope (future phases)

Photo evidence, AI reply drafts (moderation `suggestReplyDrafts` seam),
SLA timers, assignment queues.
