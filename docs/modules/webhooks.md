# webhooks Module

**Last Updated:** 2026-11-04
**Status: Implemented**
**Package:** `@faltu/modules/webhooks`
 · **Mount:** `/webhooks`

## Overview

Mounted unconditionally. Inbound HMAC primitives; outbound delivery via WebhookDelivery outbox + monolith worker (2s sweep, PostgreSQL SKIP LOCKED claims, 45s lease/fencing token, 8s HTTP deadline, backoff, auto-disable at 5 failures).

## Files

`packages/modules/webhooks/src/` — routes, service, store.
