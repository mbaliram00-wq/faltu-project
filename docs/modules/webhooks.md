# webhooks Module

**Last Updated:** 2026-11-05
**Status: Implemented**
**Package:** `@faltu/modules/webhooks`
 · **Mount:** `/webhooks`

## Overview

Mounted unconditionally. Outbound WebhookDelivery outbox; each replica claims at most five rows with PostgreSQL SKIP LOCKED, sends at most five concurrently, renews 45s leases every 15s during requests, bounds DNS/HTTP to 3s/8s, and uses atomic failure-streak increments with conditional disable at five consecutive failures. Delivery is at-least-once; receivers deduplicate by delivery ID.

## Files

`packages/modules/webhooks/src/` — routes, service, store.
