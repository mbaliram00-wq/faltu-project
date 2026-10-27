# 07 — Pick and pack UX

**Status:** Partial
**Date:** 2026-10-07

## Pick

Entry: assigned lock. Not the manager order list.

Line: name, pack, unit, need, on-hand if sent, location or unknown.

Primary: confirm need qty.
Secondary: missing, substitute.
Scan: when GTIN exists. Camera backup (Shopify documents camera as scanner backup — FACT). Torn code → search → confirm screen with name + pack + price. That confirm is why scan-fail is more than 3 taps. Required.

Progress: server line state only. `PicklistItem.picked` is unused by the picker read. Local `pickedQty` is the current lie. Do not add another local counter.

## Pack

Queue: pack-ready only. Not the pick queue.

Verify against server qtys. If line state is null, Ready is disabled. "Mark packed" in dark-store-mobile today skips this. That path goes away in the target. It may stay in the old binary until the gate opens.

Short with no decision blocks seal.

## Handover

Packer marks PACKED. Rider scan owns PICKED_UP if that is the rider app's job. Do not build a second rider scanner here. Staging slot: show unknown until a field exists.

## Two apps

Target is one install, floor surface. Do not deep-link two binaries and call it one job. Migration is a dependency, not a reason to keep both as the product model.
