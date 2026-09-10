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
