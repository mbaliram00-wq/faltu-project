import { afterEach, describe, expect, it, vi } from 'vitest';
import { devLogin } from './dev-login';

const BASE = 'http://api.test';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('devLogin', () => {
  it('clears leftover cookies then posts the seed support id and role', async () => {
    const fn = vi.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve(
            url.endsWith('/auth/logout')
              ? { ok: true }
              : { token: 'jwt', userId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' },
          ),
      }),
    );
    vi.stubGlobal('fetch', fn);

    await expect(devLogin(BASE)).resolves.toBe('jwt');

    expect(fn).toHaveBeenCalledTimes(2);
    expect(String(fn.mock.calls[0][0])).toBe(`${BASE}/auth/logout`);
    const [url, init] = fn.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/dev-login`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      userId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      role: 'support',
    });
  });

  it('surfaces the server error when the endpoint is dead', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url.endsWith('/auth/logout')
            ? { ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }
            : {
                ok: false,
                status: 404,
                json: () => Promise.resolve({ error: { message: 'Not found' } }),
              },
        ),
      ),
    );
    await expect(devLogin(BASE)).rejects.toThrow('Not found');
  });

  it('rejects a 200 with no token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(url.endsWith('/auth/logout') ? { ok: true } : { ok: true }),
        }),
      ),
    );
    await expect(devLogin(BASE)).rejects.toThrow('HTTP 200');
  });
});
