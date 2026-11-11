import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_BASE } from './api';

describe('support-mobile smoke: environment-aware API configuration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes a non-empty API base URL', () => {
    expect(typeof API_BASE).toBe('string');
    expect(API_BASE.length).toBeGreaterThan(0);
  });

  it('API base URL is well-formed', () => {
    expect(() => new URL(API_BASE)).not.toThrow();
  });

  it('devLogin surfaces a server error on failure', async () => {
    const { devLogin } = await import('./dev-login');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          url.endsWith('/auth/logout')
            ? { ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }
            : { ok: false, status: 500, json: () => Promise.resolve({ error: { message: 'boom' } }) },
        ),
      ),
    );
    await expect(devLogin('http://api.test')).rejects.toThrow('boom');
  });
});
