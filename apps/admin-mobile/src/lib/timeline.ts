/**
 * OrderEvent classification for the audit timeline.
 *
 * `OrderEvent` is the authoritative append-only history (docs/CONTEXT.md §1);
 * the mutable `Order.status` is only the current state. The admin view must
 * show both, and must distinguish an ordinary transition from a failure, a
 * retry, or an intervention by a human actor.
 *
 * Pure + tested. Classification is derived from the real event fields
 * (`fromStatus` / `toStatus` / `actorId` / `note`) — nothing is invented.
 */

import type { OrderEvent } from '@faltu/api-client';

export type EventKind = 'normal' | 'intervention' | 'failure' | 'retry' | 'terminal' | 'reversal';

const FAILURE_STATUSES = new Set(['FAILED_DELIVERY', 'REJECTED', 'CANCELLED']);
const TERMINAL_STATUSES = new Set(['DELIVERED', 'SETTLED', 'REFUNDED']);
const REVERSAL_STATUSES = new Set(['RETURN_REQUESTED', 'RETURNED', 'REFUNDED']);

export interface ClassifiedEvent {
  event: OrderEvent;
  kind: EventKind;
  /** True when a human (not the buyer) drove the transition. */
  byStaff: boolean;
  from: string;
  to: string;
  note: string | null;
  createdAt: string;
}

/**
 * `buyerId` lets us separate a buyer-initiated move (cancel, return request)
 * from a staff/admin intervention, which is the distinction an auditor cares
 * about most.
 */
export function classifyEvent(event: OrderEvent, buyerId?: string | null): ClassifiedEvent {
  const from = String(event.fromStatus ?? '');
  const to = String(event.toStatus ?? '');
  const actorId = String(event.actorId ?? '');
  const byStaff = Boolean(actorId) && actorId !== String(buyerId ?? '');

  let kind: EventKind = 'normal';
  if (to === 'RE_ATTEMPT') kind = 'retry';
  else if (FAILURE_STATUSES.has(to)) kind = 'failure';
  else if (REVERSAL_STATUSES.has(to)) kind = 'reversal';
  else if (TERMINAL_STATUSES.has(to)) kind = 'terminal';
  else if (byStaff) kind = 'intervention';

  return {
    event,
    kind,
    byStaff,
    from,
    to,
    note: typeof event.note === 'string' && event.note.trim() ? event.note.trim() : null,
    createdAt: String(event.createdAt ?? ''),
  };
}

/** Newest first — the admin is usually asking "what just happened". */
export function classifyTimeline(events: OrderEvent[], buyerId?: string | null): ClassifiedEvent[] {
  return events
    .map((e) => classifyEvent(e, buyerId))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** Human label for a kind — used in the timeline badge. */
export function eventKindLabel(kind: EventKind): string {
  switch (kind) {
    case 'intervention':
      return 'STAFF';
    case 'failure':
      return 'FAILED';
    case 'retry':
      return 'RETRY';
    case 'terminal':
      return 'FINAL';
    case 'reversal':
      return 'REVERSAL';
    default:
      return 'NORMAL';
  }
}
