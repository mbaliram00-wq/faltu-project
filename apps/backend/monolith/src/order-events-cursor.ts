/**
 * Keyset cursor for the order_events → bus outbox publisher.
 *
 * The old cursor was a bare `createdAt` millisecond. Under burst, many events
 * share a millisecond, so `createdAt > cursor` with `take: N` silently skipped
 * any rows past the batch that shared the last row's timestamp — lost events.
 *
 * The cursor is now `createdAtMs|id`: `id` (UUID) is a stable, unique tiebreaker,
 * so a batch boundary inside a single millisecond no longer drops rows.
 *
 * Legacy bare-numeric cursors are still parsed (id = '') and handled with the
 * original `createdAt > ts` semantics for one cycle, then upgraded on write.
 */

export interface OrderEventsCursor {
  /** createdAt as epoch milliseconds. */
  ts: number;
  /** Event id tiebreaker; '' for a legacy timestamp-only cursor. */
  id: string;
}

export function parseOrderEventsCursor(raw: string | null | undefined): OrderEventsCursor | null {
  if (!raw) return null;
  const [tsRaw, id = ''] = raw.split('|');
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts)) return null;
  return { ts, id };
}

export function serializeOrderEventsCursor(ts: number, id: string): string {
  return `${ts}|${id}`;
}

/** Prisma `where` for the next batch; undefined = first run (no cursor). */
export function orderEventsKeysetWhere(
  cursor: OrderEventsCursor | null,
): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  if (!cursor.id) return { createdAt: { gt: new Date(cursor.ts) } };
  return {
    OR: [
      { createdAt: { gt: new Date(cursor.ts) } },
      { createdAt: new Date(cursor.ts), id: { gt: cursor.id } },
    ],
  };
}
