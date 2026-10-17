import { describe, expect, it } from 'vitest';
import {
  awaitingIds,
  unacknowledgedIds,
  shouldRing,
  eventKey,
  freshEventKeys,
} from './alerts.js';

describe('awaitingIds', () => {
  it('keeps only the paid-and-waiting orders', () => {
    expect(
      awaitingIds([
        { id: 'a', status: 'PAYMENT_CONFIRMED' },
        { id: 'b', status: 'STORE_ACCEPTED' },
        { id: 'c', status: 'PACKED' },
        { id: 'd', status: 'PAYMENT_CONFIRMED' },
      ]),
    ).toEqual(['a', 'd']);
  });
});

describe('unacknowledgedIds', () => {
  it('drops silenced ids and keeps later arrivals', () => {
    expect(unacknowledgedIds(['a', 'b', 'c'], new Set(['a', 'c']))).toEqual(['b']);
  });

  it('acknowledging twice is a no-op', () => {
    const acked = new Set<string>();
    for (let i = 0; i < 2; i++) acked.add('a');
    expect(unacknowledgedIds(['a'], acked)).toEqual([]);
  });
});

describe('shouldRing', () => {
  const base = { unacked: 1, muted: false, appActive: true };

  it('rings while an unacked paid order waits in the foreground', () => {
    expect(shouldRing(base)).toBe(true);
  });
  it('silent when muted', () => {
    expect(shouldRing({ ...base, muted: true })).toBe(false);
  });
  it('silent in the background — push is the background path', () => {
    expect(shouldRing({ ...base, appActive: false })).toBe(false);
  });
  it('silent when everything is acknowledged', () => {
    expect(shouldRing({ ...base, unacked: 0 })).toBe(false);
  });
});

describe('eventKey', () => {
  it('prefers the order id so replays collapse', () => {
    expect(eventKey({ orderId: 'o1', identifier: 'n1' })).toBe('order:o1');
    expect(eventKey({ orderId: 'o1', identifier: 'n2' })).toBe(eventKey({ orderId: 'o1' }));
  });
  it('falls back to the notification identifier', () => {
    expect(eventKey({ identifier: 'n9' })).toBe('notif:n9');
  });
  it('unkeyable payloads return empty (never deduped)', () => {
    expect(eventKey({})).toBe('');
    expect(eventKey({ orderId: 7 })).toBe('');
  });
});

describe('freshEventKeys', () => {
  it('duplicate events for one order yield one fresh key', () => {
    expect(freshEventKeys(new Set(), ['order:o1', 'order:o1', ''])).toEqual(['order:o1']);
  });
  it('replayed events are dropped once seen', () => {
    expect(freshEventKeys(new Set(['order:o1']), ['order:o1'])).toEqual([]);
  });
});
