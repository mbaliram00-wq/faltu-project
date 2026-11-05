# webhooks Module

**Last Updated:** 2026-11-04
**Status: Implemented**
**Package:** `@faltu/modules/webhooks`
 · **Mount:** `/webhooks`

## Overview

Mounted unconditionally. Inbound HMAC primitives; outbound delivery via WebhookDelivery outbox + monolith worker (2s sweep, max 5 concurrent deliveries, PostgreSQL SKIP LOCKED claims, per-send 45s lease renewal, 3s DNS / 8s HTTP deadlines, atomic failure increments, backoff, auto-disable at 5 failures).

## Files

`packages/modules/webhooks/src/` — routes, service, store.
