# support Module

**Last Updated:** 2026-10-11  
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

## Out of scope (future phases)

Photo evidence, AI reply drafts (moderation `suggestReplyDrafts` seam),
SLA timers, assignment queues.
