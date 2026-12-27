/**
 * Regression: the ApiClient singleton is created on first use, and the first
 * user can be a child component's effect — React runs child effects before the
 * auth provider's. Capturing getSessionGeneration at creation time left the
 * client without one, so every later 401 took the token-inequality fallback and
 * a legitimate refresh rotation looked like an account switch.
 */
import { describe, it, expect, vi } from 'vitest';

const created = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@faltu/api-client', () => ({
  createApiClient: (options: Record<string, unknown>) => { created.push(options); return {}; },
}));
vi.mock('../config/apiBaseUrl', () => ({ apiBaseUrl: () => 'http://localhost:3000' }));

describe('apiClient session generation', () => {
  it('resolves a generation source registered after the singleton was created', async () => {
    vi.resetModules();
    created.length = 0;
    const { getApiClient, initApiClient } = await import('./apiClient');

    getApiClient(); // created by a child effect, before the auth provider ran
    initApiClient(() => 'opaque-access', () => 7);

    const options = created.at(-1)!;
    expect((options.getSessionGeneration as () => number)()).toBe(7);
  });
});
