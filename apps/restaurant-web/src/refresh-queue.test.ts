import { describe, expect, it } from 'vitest';
import { createRefreshQueue } from './refresh-queue.js';

describe('background refresh queue', () => {
  it('coalesces a burst during a pending read into one trailing refresh', async () => {
    let release!: () => void;
    let calls = 0;
    const q = createRefreshQueue(async () => {
      calls++;
      if (calls === 1) await new Promise<void>((resolve) => { release = resolve; });
    }, () => {});
    const first = q.request();
    await Promise.all([q.request(), q.request(), q.request()]);
    expect(calls).toBe(1);
    release();
    await first;
    expect(calls).toBe(2);
  });
  it('drops queued work when the scope is invalidated', async () => {
    let release!: () => void;
    let calls = 0;
    const q = createRefreshQueue(async () => {
      calls++;
      await new Promise<void>((resolve) => { release = resolve; });
    }, () => {});
    const first = q.request();
    await q.request();
    q.clear();
    release();
    await first;
    expect(calls).toBe(1);
  });
  it('can recover after a rejected refresh', async () => {
    let calls = 0;
    const errors: unknown[] = [];
    const q = createRefreshQueue(async () => {
      if (++calls === 1) throw new Error('offline');
    }, (error) => errors.push(error));
    await q.request();
    await q.request();
    expect(calls).toBe(2);
    expect(errors).toHaveLength(1);
  });
});
