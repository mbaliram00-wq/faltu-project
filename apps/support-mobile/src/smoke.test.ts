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

describe('support-mobile API base environment handling', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    delete (globalThis as { __DEV__?: boolean }).__DEV__;
  });

  it('uses localhost in development when the API URL is missing', async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    const { API_BASE } = await import('./api');
    expect(API_BASE).toBe('http://localhost:3000');
  });

  it('uses localhost in tests when the API URL is missing', async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = undefined;
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    vi.stubEnv('NODE_ENV', 'test');
    const { API_BASE } = await import('./api');
    expect(API_BASE).toBe('http://localhost:3000');
  });

  it('uses the configured API URL', async () => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://api.example.com');
    const { API_BASE } = await import('./api');
    expect(API_BASE).toBe('https://api.example.com');
  });

  it('fails in production when the API URL is missing', async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    vi.stubEnv('EXPO_PUBLIC_API_URL', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(import('./api')).rejects.toThrow('EXPO_PUBLIC_API_URL is required for production builds');
  });
});
