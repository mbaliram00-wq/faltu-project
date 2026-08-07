import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFeatureFlagClient, evaluateFlag } from './index.js';
import type { FlagState } from './index.js';

const flag = (over: Partial<FlagState>): FlagState => ({
  key: 'reorder',
  description: '',
  enabled: true,
  killSwitch: false,
  ...over,
});

function mockFetch(respond: (url: string, init?: RequestInit) => unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const body = await respond(String(url), init);
    return {
      ok: true,
      status: 200,
      async json() {
        return body;
      },
    } as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('evaluateFlag parity', () => {
  it('rollout buckets deterministically (same as server FNV-1a)', () => {
    const f = flag({ rolloutPercentage: 50 });
    const first = evaluateFlag(f, { userId: 'u-1' });
    expect(evaluateFlag(f, { userId: 'u-1' })).toBe(first);
    const seen = new Set<boolean>();
    for (let i = 0; i < 40; i++) seen.add(evaluateFlag(f, { userId: `u-${i}` }));
    expect(seen.has(true) && seen.has(false)).toBe(true);
  });

  it('targeting order: killSwitch → afterDate → userIds → cohorts → devices → geo', () => {
    expect(evaluateFlag(flag({ killSwitch: true, userIds: ['u1'] }), { userId: 'u1' })).toBe(false);
    expect(evaluateFlag(flag({ enabled: false, afterDate: '2000-01-01' }))).toBe(true);
    expect(evaluateFlag(flag({ rolloutPercentage: 0, userIds: ['u1'] }), { userId: 'u1' })).toBe(true);
    expect(evaluateFlag(flag({ rolloutPercentage: 0, cohorts: ['beta'] }), { cohorts: ['beta'] })).toBe(true);
    expect(evaluateFlag(flag({ rolloutPercentage: 0, devices: ['ios'] }), { device: 'ios' })).toBe(true);
    const geo = flag({ rolloutPercentage: 0, geoAreas: [{ lat: 28.4595, lng: 77.0266, radiusKm: 3 }] });
    expect(evaluateFlag(geo, { geo: { lat: 28.47, lng: 77.04 } })).toBe(true);
    expect(evaluateFlag(geo, { geo: { lat: 19.076, lng: 72.8777 } })).toBe(false);
  });
});

describe('feature flag client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('caches the flag list within cacheMs', async () => {
    const { impl, calls } = mockFetch(() => [flag({})]);
    const client = createFeatureFlagClient({ baseUrl: 'http://x', fetchImpl: impl, cacheMs: 60_000 });
    await client.flags();
    await client.isEnabled('reorder');
    expect(calls.length).toBe(1);
  });

  it('unknown flag → false without extra fetch', async () => {
    const { impl, calls } = mockFetch(() => [flag({})]);
    const client = createFeatureFlagClient({ baseUrl: 'http://x', fetchImpl: impl });
    expect(await client.isEnabled('nope', { userId: 'u' })).toBe(false);
    expect(calls.length).toBe(1);
  });

  it('patch sends admin body and invalidates cache', async () => {
    const { impl, calls } = mockFetch((url, init) => {
      if (String(url).endsWith('/config/flags')) return [flag({ key: 'reorder', enabled: true })];
      return flag({ key: 'reorder', enabled: false });
    });
    const client = createFeatureFlagClient({
      baseUrl: 'http://x',
      fetchImpl: impl,
      headers: { Authorization: 'Bearer t' },
    });
    expect(await client.isEnabled('reorder')).toBe(true);
    await client.patch('reorder', { enabled: false });
    expect(calls[1]?.init?.method).toBe('PATCH');
    expect(calls[1]?.init?.headers).toMatchObject({ Authorization: 'Bearer t' });
    expect(await client.isEnabled('reorder')).toBe(false);
  });
});
