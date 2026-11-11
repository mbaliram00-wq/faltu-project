import { afterEach, describe, expect, it, vi } from 'vitest';

describe('delivery-mobile API base environment handling', () => {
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
