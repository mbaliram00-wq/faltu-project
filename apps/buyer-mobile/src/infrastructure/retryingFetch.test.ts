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
