# moderation Module

**Last Updated:** 2026-08-19
**Status: Implemented**
**Package:** `@faltu/modules/moderation`
 · **Mount:** `/moderation`

## Overview

Mounted unconditionally. Stage 1 pre-filter + policy engine + review queue; ML keyword + LLM seam; reply suggestions; ticket classifier (deterministic + LLM seam).

## Files

`packages/modules/moderation/src/` — routes, service, store.

## Review decision integrity

- Reviewer actions (approve, reject, escalate) claim a review only while its persisted status is `PENDING`.
- The conditional status transition and the effective `ModerationResult` update for approval run in one PostgreSQL transaction.
- A repeated or stale decision returns HTTP 409 with `MODERATION_REVIEW_NOT_PENDING`; it cannot overwrite a prior reviewer decision.
- The SLA escalation scan also uses a conditional `PENDING` update, so a stale scan cannot replace an approval/rejection.
- The review queue still has no append-only decision-history table or reviewer-reason field. These remain required before enabling richer moderation write workflows.
