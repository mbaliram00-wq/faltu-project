import { describe, expect, it } from 'vitest';
import type { OrderEvent } from '@faltu/api-client';
import { classifyEvent, classifyTimeline, eventKindLabel } from './timeline';

const BUYER = 'buyer-1';

function ev(over: Partial<OrderEvent>): OrderEvent {
  return {
    id: 'e1',
    orderId: 'o1',
    fromStatus: 'CREATED',
    toStatus: 'PENDING_PAYMENT',
    actorId: BUYER,
    createdAt: '2026-09-20T09:00:00Z',
    ...over,
  };
}

describe('classifyEvent', () => {
  it('treats a buyer-driven forward move as normal', () => {
    const c = classifyEvent(ev({}), BUYER);
    expect(c.kind).toBe('normal');
    expect(c.byStaff).toBe(false);
  });

  it('flags a staff actor as an intervention', () => {
    const c = classifyEvent(ev({ actorId: 'admin-9' }), BUYER);
    expect(c.kind).toBe('intervention');
    expect(c.byStaff).toBe(true);
  });

  it('classifies failure, retry, reversal and terminal states', () => {
    expect(classifyEvent(ev({ toStatus: 'FAILED_DELIVERY', actorId: 'rider' }), BUYER).kind).toBe('failure');
    expect(classifyEvent(ev({ toStatus: 'RE_ATTEMPT', actorId: 'rider' }), BUYER).kind).toBe('retry');
    expect(classifyEvent(ev({ toStatus: 'RETURNED', actorId: 'admin' }), BUYER).kind).toBe('reversal');
    expect(classifyEvent(ev({ toStatus: 'DELIVERED', actorId: 'rider' }), BUYER).kind).toBe('terminal');
  });

  it('prefers failure over intervention when a staff actor failed the order', () => {
    expect(classifyEvent(ev({ toStatus: 'CANCELLED', actorId: 'admin-9' }), BUYER).kind).toBe('failure');
  });

  it('normalises a blank note to null', () => {
    expect(classifyEvent(ev({ note: '   ' }), BUYER).note).toBeNull();
    expect(classifyEvent(ev({ note: 'rider reassigned' }), BUYER).note).toBe('rider reassigned');
  });

  it('treats a missing buyerId as staff when an actor is present', () => {
    expect(classifyEvent(ev({ actorId: 'someone' }), null).byStaff).toBe(true);
  });
});

describe('classifyTimeline', () => {
  it('returns newest first', () => {
    const out = classifyTimeline(
      [
        ev({ id: 'a', createdAt: '2026-09-20T09:00:00Z' }),
        ev({ id: 'c', createdAt: '2026-09-20T09:20:00Z' }),
        ev({ id: 'b', createdAt: '2026-09-20T09:10:00Z' }),
      ],
      BUYER,
    );
    expect(out.map((e) => e.event.id)).toEqual(['c', 'b', 'a']);
  });

  it('is empty for no events', () => {
    expect(classifyTimeline([], BUYER)).toEqual([]);
  });
});

describe('eventKindLabel', () => {
  it('labels every kind', () => {
    expect(eventKindLabel('normal')).toBe('NORMAL');
    expect(eventKindLabel('intervention')).toBe('STAFF');
    expect(eventKindLabel('failure')).toBe('FAILED');
    expect(eventKindLabel('retry')).toBe('RETRY');
    expect(eventKindLabel('terminal')).toBe('FINAL');
    expect(eventKindLabel('reversal')).toBe('REVERSAL');
  });
});
