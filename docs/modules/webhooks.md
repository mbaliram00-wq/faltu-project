# webhooks Module

**Last Updated:** 2026-08-19  
**Status: Implemented**  
**Package:** `@faltu/modules/webhooks`
 · **Mount:** `/webhooks`

## Overview

Mounted unconditionally. Inbound HMAC primitives; outbound delivery via WebhookDelivery outbox + monolith worker (2s sweep, backoff, auto-disable at 5 failures).

## Files

`packages/modules/webhooks/src/` — routes, service, store.
