# Final packing UX

**Status:** Partial
**Date:** 2026-10-07

## Target

A packer sees bags whose pick is finished. Not the pick queue.

Verify: each line, expected qty vs picked qty from server line state. If line state is absent, pack verify cannot be truthful. Block implementation. Spec stays.

Scan-to-confirm is the fast path once GTIN exists. Typed confirm is the failure path. Same rule as pick: search cannot one-tap a different SKU.

## Seal and stage

Mark pack-ready only when every line is confirmed, short-with-decision, or substituted-with-confirm. Short with no decision blocks.

Staging location (shelf slot for the rider) is a backend requirement. Until it exists, the CTA is "packed" mapping to server `PACKED`, and the screen says staging slot unknown. Do not invent bin codes.

## Handover

Rider identity and "rider waiting" are not on the order payload as a floor sort key today. Do not sort on a guess.

Release to rider maps to the existing transition into `ASSIGNED` / `PICKED_UP` only if this user is allowed to make it. If handover is the rider's scan, the packer CTA is "ready for pickup" = `PACKED`, and the rider app owns `PICKED_UP`. Do not duplicate rider scan here.

## Missing item at pack

Send back to pick. Do not silently substitute at the bag. Substitution already had a confirm step or it did not happen.
