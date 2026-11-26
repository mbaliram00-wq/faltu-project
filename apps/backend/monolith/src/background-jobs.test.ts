import { describe, expect, it, vi } from 'vitest';
import { createBackgroundJobs } from './background-jobs.js';

describe('background job lifecycle', () => {
  it('skips overlapping ticks and drains existing work after stop', async () => {
    const jobs = createBackgroundJobs(vi.fn());
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const work = vi.fn(() => pending);
    const first = jobs.run('refund', work);
    await jobs.run('refund', work);
    expect(work).toHaveBeenCalledTimes(1);
    jobs.stop();
    await jobs.run('another', work);
    expect(work).toHaveBeenCalledTimes(1);
    let drained = false;
    const drain = jobs.drain().then(() => { drained = true; });
    await Promise.resolve();
    expect(drained).toBe(false);
    finish();
    await Promise.all([first, drain]);
    expect(drained).toBe(true);
  });

  it('reports failures and allows the next tick to run', async () => {
    const onError = vi.fn();
    const jobs = createBackgroundJobs(onError);
    const error = new Error('db unavailable');
    await jobs.run('sweep', async () => { throw error; });
    expect(onError).toHaveBeenCalledWith('sweep', error);
    const work = vi.fn(async () => {});
    await jobs.run('sweep', work);
    expect(work).toHaveBeenCalledOnce();
  });

  it('runs different job names independently', async () => {
    const jobs = createBackgroundJobs(vi.fn());
    let finish!: () => void;
    const first = jobs.run('one', () => new Promise<void>(resolve => { finish = resolve; }));
    const second = vi.fn(async () => {});
    await jobs.run('two', second);
    expect(second).toHaveBeenCalledOnce();
    finish();
    await first;
  });
});
