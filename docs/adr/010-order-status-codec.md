# ADR-010: Order Status Codec (sole map across SM / Prisma / types)

**Status:** Accepted **Date:** 2026-07-09 **Last Updated:** 2026-07-17 **Cross-reference:**
[`DECISIONS.md`](../DECISIONS.md#adr-010-order-status-codec-sole-map-across-sm--prisma--types)

## Context

Order status exists in three dialects (state machine SCREAMING_SNAKE, Prisma PascalCase, `@faltu/types` enums). Soft
defaults to `Created` hide corruption. Kitchen substeps (Picking/Packing) must not explode the state machine.

## Decision

1. Status Codec lives in `@faltu/db` (deepen `orderStatusMaps.ts`; do not move package).
2. Public interface: `toDbStatus`, `fromDbStatus`, `toTypesOrderStatus`, `OrderStatusCodecError` only — no raw map
   exports.
3. Unknown status throws (hard-fail).
4. State machine has explicit `Picking` and `Packed` states (not collapsed). Partner surfaces may display "Preparing" / "Ready for pickup" as user-facing labels for these states.
5. API types preserve kitchen detail via `toTypesOrderStatus`.

## Consequences

- **Gain:** Locality of mapping policy; safe OrderEvent audit trail; one seam for Order Port and HTTP.
- **Lose:** Callers must not pass unvalidated free-text statuses into the codec.
- **Do not re-suggest:** Moving codec into OSM package, or adding SM PICKING/PACKING, without product need.
