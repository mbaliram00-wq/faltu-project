import { describe, expect, it, vi } from 'vitest';
import { runWithRedisJobLease, RELEASE_JOB_LEASE_SCRIPT } from './redis-job-lease.js';

function fixture(acquired: string | null = 'OK') {
  const set = vi.fn(async () => acquired);
  const evalScript = vi.fn(async () => 1);
  const warn = vi.fn();
  const error = vi.fn();
  const redis = { set, eval: evalScript } as unknown as Parameters<typeof runWithRedisJobLease>[0];
  const logger = { warn, error } as unknown as Parameters<typeof runWithRedisJobLease>[1];
  return { redis, logger, set, evalScript, warn, error };
}

describe('background job lease', () => {
  it('does not run or release a lease held by another worker', async () => {
    const f = fixture(null);
    const work = vi.fn(async () => {});
    await runWithRedisJobLease(f.redis, f.logger, 'job', 30, 'failed', work);
    expect(work).not.toHaveBeenCalled();
    expect(f.evalScript).not.toHaveBeenCalled();
  });

  it('releases using the same owner token even if work throws', async () => {
    const f = fixture();
    await runWithRedisJobLease(f.redis, f.logger, 'job', 30, 'failed', async () => {
      throw new Error('work failure');
    });
    const token = (f.set.mock.calls[0] as unknown as unknown[])[1];
    expect(typeof token).toBe('string');
    expect(f.evalScript).toHaveBeenCalledWith(RELEASE_JOB_LEASE_SCRIPT, 1, 'job', token);
    expect(f.warn).toHaveBeenCalledWith(expect.objectContaining({ err: expect.any(Error) }), 'failed');
  });

  it('renews only the acquired owner token and clears the renewal timer on completion', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => { finish = resolve; });
      const running = runWithRedisJobLease(f.redis, f.logger, 'job', 30, 'failed', () => pending);
      await vi.advanceTimersByTimeAsync(10_000);
      const token = (f.set.mock.calls[0] as unknown as unknown[])[1];
      expect(f.evalScript).toHaveBeenCalledWith(expect.stringContaining("redis.call('EXPIRE'"), 1, 'job', token, '30');
      finish();
      await running;
      const calls = f.evalScript.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(f.evalScript).toHaveBeenCalledTimes(calls);
      expect(f.evalScript).toHaveBeenLastCalledWith(RELEASE_JOB_LEASE_SCRIPT, 1, 'job', token);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails closed when Redis cannot acquire the lease', async () => {
    const f = fixture();
    f.set.mockRejectedValueOnce(new Error('redis unavailable'));
    const work = vi.fn(async () => {});
    await runWithRedisJobLease(f.redis, f.logger, 'job', 30, 'failed', work);
    expect(work).not.toHaveBeenCalled();
    expect(f.evalScript).not.toHaveBeenCalled();
  });
});
