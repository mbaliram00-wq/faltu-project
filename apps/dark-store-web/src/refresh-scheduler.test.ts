import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRefreshScheduler } from './refresh-scheduler';

describe('createRefreshScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('collapses a burst of realtime events into one refresh', () => {
    const run = vi.fn();
    const scheduler = createRefreshScheduler(run, 180);
    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    vi.advanceTimersByTime(179);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it('queues one follow-up when events arrive during a refresh', () => {
    let scheduler: ReturnType<typeof createRefreshScheduler>;
    const run = vi.fn(() => scheduler.start());
    scheduler = createRefreshScheduler(run, 100);
    scheduler.start();
    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    vi.advanceTimersByTime(500);
    expect(run).not.toHaveBeenCalled();
    scheduler.finish();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.finish();
    scheduler.dispose();
  });

  it('lets a manual refresh consume an already scheduled event refresh', () => {
    const run = vi.fn();
    const scheduler = createRefreshScheduler(run, 100);
    scheduler.schedule();
    scheduler.start();
    vi.advanceTimersByTime(500);
    expect(run).not.toHaveBeenCalled();
    scheduler.finish();
    vi.advanceTimersByTime(500);
    expect(run).not.toHaveBeenCalled();
    scheduler.dispose();
  });
});
