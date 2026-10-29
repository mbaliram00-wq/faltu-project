import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBatchCollector, type BatchJob } from './collector.js';
import type { RiderScore } from './matching.js';

function job(orderId: string, riderIds: string[]): BatchJob {
  return {
    orderId,
    candidates: riderIds.map(
      (riderId, i) =>
        ({
          riderId,
          score: 1 - i * 0.1,
          factors: {
            etaToStoreMin: 1 + i,
            etaToBuyerMin: 2 + i,
            surgeMultiplier: 1,
            rating: null,
            minsSinceLastAssignment: null,
            storeFamiliarity: 0,
          },
        }) as RiderScore,
    ),
  };
}

describe('createBatchCollector', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('peak: buffers jobs and flushes once after the window', async () => {
    const solved: string[][] = [];
    const c = createBatchCollector({
      isPeak: () => true,
      solve: async (jobs) => {
        solved.push(jobs.map((j) => j.orderId));
      },
      windowMs: 500,
    });
    await c.enqueue(job('o1', ['r1', 'r2']));
    await c.enqueue(job('o2', ['r2', 'r1']));
    await vi.advanceTimersByTimeAsync(300);
    expect(solved.length).toBe(0);
    await vi.advanceTimersByTimeAsync(250);
    expect(solved).toEqual([['o1', 'o2']]);
    expect((await c.status()).pending).toBe(0);
  });

  it('peak: manual flush assigns the pending batch immediately', async () => {
    const solved: string[][] = [];
    const c = createBatchCollector({
      isPeak: () => true,
      solve: async (jobs) => {
        solved.push(jobs.map((j) => j.orderId));
      },
    });
    await c.enqueue(job('o1', ['r1']));
    await c.enqueue(job('o2', ['r1']));
    const out = await c.flush();
    expect(out).toEqual({ assigned: 2 });
    expect(solved).toEqual([['o1', 'o2']]);
  });

  it('not peak: jobs solve immediately, no window latency', async () => {
    const solved: string[][] = [];
    const c = createBatchCollector({
      isPeak: () => false,
      solve: async (jobs) => {
        solved.push(jobs.map((j) => j.orderId));
      },
    });
    await c.enqueue(job('o1', ['r1']));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(solved).toEqual([['o1']]);
  });

  it('peak override forces peak / clears it', async () => {
    const solved: string[][] = [];
    const c = createBatchCollector({
      isPeak: () => false,
      solve: async (jobs) => {
        solved.push(jobs.map((j) => j.orderId));
      },
    });
    c.setPeakOverride(true);
    await c.enqueue(job('o1', ['r1']));
    expect(solved.length).toBe(0);
    await vi.advanceTimersByTimeAsync(600);
    expect(solved).toEqual([['o1']]);

    c.setPeakOverride(false);
    await c.enqueue(job('o2', ['r2']));
    expect(solved.at(-1)).toEqual(['o2']);
  });

  it('status reports peak, pending and last flush', async () => {
    const c = createBatchCollector({
      isPeak: () => true,
      solve: async () => {},
      now: () => 1_700_000_000_000,
    });
    expect((await c.status()).pending).toBe(0);
    await c.enqueue(job('o1', ['r1']));
    const pending = await c.status();
    expect(pending.pending).toBe(1);
    expect(pending.peak).toBe(true);
    expect(pending.windowMs).toBe(500);
    await c.flush();
    const after = await c.status();
    expect(after.lastFlushCount).toBe(1);
    expect(after.lastFlushAt).not.toBeNull();
  });

  it('reports scheduled flush failures instead of leaking an unhandled rejection', async () => {
    const failure = new Error('batch solve failed');
    const onError = vi.fn();
    const c = createBatchCollector({
      isPeak: () => true,
      solve: async () => { throw failure; },
      onError,
      windowMs: 10,
    });
    await c.enqueue(job('stale-order', ['r1']));
    await vi.advanceTimersByTimeAsync(10);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('reports override-triggered flush failures instead of leaking an unhandled rejection', async () => {
    const failure = new Error('override flush failed');
    const onError = vi.fn();
    const c = createBatchCollector({
      isPeak: () => true,
      solve: async () => { throw failure; },
      onError,
    });
    await c.enqueue(job('stale-order', ['r1']));
    c.setPeakOverride(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('flush with empty window returns assigned 0', async () => {
    const c = createBatchCollector({ isPeak: () => true, solve: async () => {} });
    expect(await c.flush()).toEqual({ assigned: 0 });
  });
});
