# 21 — Offline UX

**Status:** Partial
**Date:** 2026-10-07

Mutations online-only. No queue. No optimistic accept.

Shopify POS receive needs internet (FACT). Same rule.

Offline banner: "offline" + time of last successful read. Stale labeled stale. Empty and error are different from offline.

Picker may keep the last line on screen so they are not stuck in an aisle. Confirm stays disabled until ack.

Reconnect: reload the lock. If the lock is gone, say so. Do not replay a local picked bit.

Version conflict: reload. Do not retry the same body.

Performance: do not cache 10k SKUs for offline. Cache the locked order only.
