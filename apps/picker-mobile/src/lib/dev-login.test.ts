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
  it('posts the seed picker id, picker role and seed store', async () => {
    const fn = mockFetch(200, { token: 'jwt', userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });

    await expect(devLogin(BASE)).resolves.toBe('jwt');

    expect(fn).toHaveBeenCalledTimes(1);
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/dev-login`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'content-type': 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({
      userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      role: 'picker',
      storeId: '22222222-2222-4222-8222-222222222222',
    });
  });

  it('surfaces the server error message when the endpoint is dead', async () => {
    // AUTH_DEV_LOGIN unset → 404 NOT_FOUND, exactly what a misconfigured stack returns.
    mockFetch(404, { error: { message: 'Not found' } });

    await expect(devLogin(BASE)).rejects.toThrow('Not found');
  });

  it('falls back to the HTTP status when the body is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503, json: () => Promise.reject(new Error('nope')) }),
    );

    await expect(devLogin(BASE)).rejects.toThrow('HTTP 503');
  });

  it('rejects a 200 that carries no token', async () => {
    mockFetch(200, { ok: true });

    await expect(devLogin(BASE)).rejects.toThrow('HTTP 200');
  });
});
