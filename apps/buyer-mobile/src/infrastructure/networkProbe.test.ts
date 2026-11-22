import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeApiHealth } from './networkProbe';

const API_BASE_URL = 'https://api.faltu.test';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('probeApiHealth', () => {
  it('reports online when the Faltu health endpoint responds successfully', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true } as Response) as unknown as typeof fetch;

    await expect(probeApiHealth(fetcher, API_BASE_URL)).resolves.toBe('online');
    expect(fetcher).toHaveBeenCalledWith(
      `${API_BASE_URL}/health`,
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }),
    );
  });

  it('reports slow when the health endpoint takes more than three seconds', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValueOnce(100).mockReturnValueOnce(3_101);
    const fetcher = vi.fn().mockResolvedValue({ ok: true } as Response) as unknown as typeof fetch;

    await expect(probeApiHealth(fetcher, API_BASE_URL)).resolves.toBe('slow');
  });

  it('reports unavailable when the API returns a non-success response', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response) as unknown as typeof fetch;

    await expect(probeApiHealth(fetcher, API_BASE_URL)).resolves.toBe('api_unreachable');
  });

  it('reports unavailable when the API request rejects', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('network unreachable')) as unknown as typeof fetch;

    await expect(probeApiHealth(fetcher, API_BASE_URL)).resolves.toBe('api_unreachable');
  });

  it('aborts a health check that exceeds the timeout', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new Error('aborted'));
        return;
      }
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })) as unknown as typeof fetch;

    const pending = probeApiHealth(fetcher, API_BASE_URL, 5_000);
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(pending).resolves.toBe('api_unreachable');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
