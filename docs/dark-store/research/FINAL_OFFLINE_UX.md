# Final offline UX

**Status:** Partial
**Date:** 2026-10-07

## Rule

Stock mutations and order transitions are online-only. No silent queue.

Shopify POS transfer fulfill/receive requires internet (FACT, fulfilling-and-receiving-transfers). Same constraint here. A queued accept on a flaky network double-applies or applies to a stale version.

## What the device may show offline

Last successful read, with a dead-network banner and the time of that read. Stale is labeled stale. Actions that mutate are disabled.

Read-only shelf list for the locked order may stay on screen so the picker is not stranded in an aisle. Confirm stays disabled until the server ack. Do not store a "picked" bit locally and replay it. That is the current picker bug, not the target.

## Recovery

Reconnect → reload the locked task from the server. If the lock was lost, say so. Do not resume a local count as if it posted.

Version conflict (`STALE_ORDER_VERSION` already mapped in dark-store-mobile): reload, do not retry the same body blindly.

## Not built

Offline mutation queue. Optimistic accept. Background sync of stock deltas.
