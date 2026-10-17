// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { awaitingIds, freshIds, shouldChime } from './alerts.js';

describe('awaitingIds', () => {
  it('keeps only orders still awaiting acceptance', () => {
    expect(
      awaitingIds([
        { id: 'a', status: 'PAYMENT_CONFIRMED' },
        { id: 'b', status: 'STORE_ACCEPTED' },
        { id: 'c', status: 'PACKED' },
        { id: 'd', status: 'PAYMENT_CONFIRMED' },
      ]),
    ).toEqual(['a', 'd']);
  });

  it('stringifies numeric ids', () => {
    expect(awaitingIds([{ id: 7, status: 'PAYMENT_CONFIRMED' }])).toEqual(['7']);
  });
});

describe('freshIds', () => {
  it('first pass seeds silently — no burst for a queue that already exists', () => {
    const { fresh, next } = freshIds(null, ['a', 'b']);
    expect(fresh).toEqual([]);
    expect([...next]).toEqual(['a', 'b']);
  });

  it('an empty first queue still chimes on the first arrival', () => {
    const { next } = freshIds(null, []);
    const { fresh } = freshIds(next, ['a']);
    expect(fresh).toEqual(['a']);
  });

  it('duplicate events for the same order yield one fresh id', () => {
    const { next } = freshIds(null, []);
    expect(freshIds(next, ['a', 'a']).fresh).toEqual(['a']);
  });

  it('a repeated snapshot has no fresh ids', () => {
    const { next } = freshIds(null, ['a']);
    expect(freshIds(next, ['a']).fresh).toEqual([]);
  });
});

describe('shouldChime', () => {
  const base = { hasAwaiting: true, muted: false, lastChimeAt: 0, now: 30_000, repeatMs: 20_000 };

  it('chimes when a paid order waits and the window elapsed', () => {
    expect(shouldChime(base)).toBe(true);
  });

  it('silent while muted', () => {
    expect(shouldChime({ ...base, muted: true })).toBe(false);
  });

  it('silent when nothing waits', () => {
    expect(shouldChime({ ...base, hasAwaiting: false })).toBe(false);
  });

  it('silent inside the repeat window', () => {
    expect(shouldChime({ ...base, lastChimeAt: 25_000 })).toBe(false);
  });
});
