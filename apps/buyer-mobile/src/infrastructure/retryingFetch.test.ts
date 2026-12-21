import { describe, expect, it, vi, beforeEach } from 'vitest';
import { withRetry } from './retryingFetch';

describe('withRetry', () => {
  const mockFetch = vi.fn<typeof fetch>();

  beforeEach(() => mockFetch.mockReset());

  it('returns result on success', async () => {
    const res = new Response('ok');
    mockFetch.mockResolvedValue(res);
    const retrying = withRetry(mockFetch as any);
    const result = await retrying('http://example.com');
    expect(result).toBe(res);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('retries once on HTTP 503 then succeeds', async () => {
    const res503 = new Response('server error', { status: 503 });
    const res200 = new Response('ok');
    mockFetch
      .mockResolvedValueOnce(res503)
      .mockResolvedValueOnce(res200);
    const retrying = withRetry(mockFetch as any, { maxRetries: 1, baseDelayMs: 10 });
    const result = await retrying('http://example.com');
    expect(result).toBe(res200);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('retries once on ECONNREFUSED then succeeds', async () => {
    const res = new Response('ok');
    mockFetch
      .mockImplementationOnce(() => Promise.reject(new Error('ECONNREFUSED')))
      .mockResolvedValueOnce(res);
    const retrying = withRetry(mockFetch as any, { maxRetries: 1, baseDelayMs: 10 });
    const result = await retrying('http://example.com');
    expect(result).toBe(res);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws after exhausting retries on HTTP 503', async () => {
    const res = new Response('', { status: 503 });
    mockFetch.mockResolvedValue(res);
    const retrying = withRetry(mockFetch as any, { maxRetries: 2, baseDelayMs: 10 });
    try {
      await retrying('http://example.com');
    } catch (e) {
      expect((e as Error).message).toMatch('503');
      expect(mockFetch).toHaveBeenCalledTimes(3);
      return;
    }
    expect('should have thrown').toBe(false);
  });

  it('does not retry on HTTP 400', async () => {
    const res = new Response('bad request', { status: 400 });
    mockFetch.mockResolvedValue(res);
    const retrying = withRetry(mockFetch as any, { maxRetries: 2 });
    const result = await retrying('http://example.com');
    expect(result.status).toBe(400);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('accepts URL object as input', async () => {
    const res = new Response('ok');
    mockFetch.mockResolvedValue(res);
    const retrying = withRetry(mockFetch as any);
    await retrying(new URL('http://example.com').toString());
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

// A generic transport cannot know whether the server committed a write.
// Without a route-specific, owner-bound idempotency contract, leave recovery
// to the caller and preserve the original outcome.
describe('withRetry — ambiguous mutation outcomes', () => {
  it('does not resend an unkeyed POST after a network failure', async () => {
    const failure = new TypeError('network connection reset');
    const fetchImpl = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const retrying = withRetry(fetchImpl, { maxRetries: 1, baseDelayMs: 0 });
    await expect(retrying('https://api.example.test/mutation', {
      method: 'POST',
      body: '{}',
    })).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('returns the original transient response without resending an unkeyed POST', async () => {
    const unavailable = new Response('{}', { status: 503 });
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const retrying = withRetry(fetchImpl, { maxRetries: 1, baseDelayMs: 0 });
    const result = await retrying('https://api.example.test/mutation', {
      method: 'POST',
      body: '{}',
    });
    expect(result).toBe(unavailable);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not retry a mutation whose method is carried by the Request', async () => {
    // init.method is absent here, so the method must come from the Request.
    const busy = new Response('{}', { status: 503 });
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(busy)
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const retrying = withRetry(fetchImpl, { maxRetries: 1, baseDelayMs: 0 });

    const result = await retrying(new Request('https://api.example.test/orders', { method: 'POST', body: '{}' }));

    expect(result).toBe(busy);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('withRetry — cancellation', () => {
  const url = 'https://api.example.test/checkout';

  it.each(['init', 'request'] as const)('never dispatches a pre-aborted %s signal', async (kind) => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const retrying = withRetry(fetchImpl);
    const input = kind === 'init' ? url : new Request(url, { signal: controller.signal });
    await expect(retrying(input, kind === 'init' ? { signal: controller.signal } : undefined))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops retry dispatch when cancelled during backoff', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response('', { status: 503 }));
    const retrying = withRetry(fetchImpl, { baseDelayMs: 30 });
    const pending = retrying(url, { signal: controller.signal });
    const checked = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise<void>((resolve) => setImmediate(resolve));
    controller.abort();
    await checked;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([200, 503])('preserves received HTTP %s after cancellation', async (status) => {
    const controller = new AbortController();
    const response = new Response('{}', { status });
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      controller.abort();
      return response;
    });
    await expect(withRetry(fetchImpl)(url, { signal: controller.signal })).resolves.toBe(response);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('preserves the original transport error after cancellation', async () => {
    const controller = new AbortController();
    const failure = new Error('network error');
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      controller.abort();
      throw failure;
    });
    await expect(withRetry(fetchImpl)(url, { signal: controller.signal })).rejects.toBe(failure);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retains the existing keyed mutation retry policy', async () => {
    const response = new Response('{}');
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(response);
    await expect(withRetry(fetchImpl, { baseDelayMs: 0 })(url, {
      method: 'POST', headers: { 'Idempotency-Key': 'fixture' },
    })).resolves.toBe(response);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('removes the abort listener after a normal retry delay', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response('{}'));
    try {
      await withRetry(fetchImpl, { baseDelayMs: 0 })(url, { signal: controller.signal });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    } finally {
      remove.mockRestore();
    }
  });
});
