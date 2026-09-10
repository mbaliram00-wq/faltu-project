// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { retry } from './retry';

describe('retry', () => {
  it('returns on first success', async () => {
    let calls = 0;
    const r = await retry(async () => { calls++; return 'ok'; });
    expect(r).toBe('ok');
    expect(calls).toBe(1);
  });

  it('retries on retryable error then succeeds', async () => {
    let calls = 0;
    const r = await retry(async () => {
      calls++;
      if (calls < 3) throw new Error('network fail');
      return 'ok';
    });
    expect(r).toBe('ok');
    expect(calls).toBe(3);
  });

  it('throws after maxAttempts', async () => {
    let calls = 0;
    await expect(retry(async () => { calls++; throw new Error('network fail'); }, { maxAttempts: 2, baseDelay: 1 })).rejects.toThrow('network fail');
    expect(calls).toBe(2);
  });

  it('does not retry on non-retryable error', async () => {
    let calls = 0;
    await expect(retry(async () => { calls++; throw new Error('validation failed'); }, { baseDelay: 1 })).rejects.toThrow('validation failed');
    expect(calls).toBe(1);
  });

  it('aborts on signal', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(retry(async () => 'ok', { signal: ctrl.signal })).rejects.toThrow();
  });
});
