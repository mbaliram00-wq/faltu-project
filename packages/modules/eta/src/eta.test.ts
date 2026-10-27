import { describe, expect, it, vi } from 'vitest';
import { createEtaProvider, createDetailedEtaProvider, valhallaEtaMin } from './index.js';

describe('eta', () => {
  it('valhallaEtaMin parses matrix duration seconds → minutes', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ sources_to_targets: [[{ time: 540 }]] }),
    });
    const min = await valhallaEtaMin(
      { lat: 28.4595, lng: 77.0266 },
      { lat: 28.6, lng: 77.2 },
      { baseUrl: 'http://localhost:8002', fetchImpl },
    );
    expect(min).toBe(9);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8002/sources_to_targets',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"costing":"auto"'),
      }),
    );
  });

  it('valhallaEtaMin throws on non-ok / missing time', async () => {
    await expect(
      valhallaEtaMin(
        { lat: 0, lng: 0 },
        { lat: 1, lng: 1 },
        {
          baseUrl: 'x',
          fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' }),
        },
      ),
    ).rejects.toThrow();
  });

  it('provider without valhallaUrl uses haversine straight-line', async () => {
    const p = createEtaProvider({ citySpeedKmh: 24 });
    const min = await p({ lat: 28.4595, lng: 77.0266 }, { lat: 28.4595, lng: 77.0266 });
    expect(min).toBe(0);
  });

  it('provider with valhallaUrl fails open to haversine when engine errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
    const p = createEtaProvider({ valhallaUrl: 'http://v:8002', fetchImpl, citySpeedKmh: 24 });
    const min = await p({ lat: 28.4595, lng: 77.0266 }, { lat: 28.6, lng: 77.2 });
    // ~18km straight-line at 24km/h ≈ 45min
    expect(min).toBeGreaterThan(30);
    expect(min).toBeLessThan(60);
  });
});

describe('detailed eta provider', () => {
  it('labels a Valhalla answer as road', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ sources_to_targets: [[{ time: 540 }]] }),
    });
    const p = createDetailedEtaProvider({ valhallaUrl: 'http://localhost:8002', fetchImpl });
    const answer = await p({ lat: 28.4595, lng: 77.0266 }, { lat: 28.6, lng: 77.2 });
    expect(answer).toEqual({ minutes: 9, mode: 'road' });
  });

  it('labels the fail-open straight-line answer as straight-line', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    const p = createDetailedEtaProvider({ valhallaUrl: 'http://localhost:8002', fetchImpl });
    const answer = await p({ lat: 28.4595, lng: 77.0266 }, { lat: 28.5, lng: 77.05 });
    expect(answer.mode).toBe('straight-line');
    expect(answer.minutes).toBeGreaterThan(0);
  });

  it('labels an unconfigured provider as straight-line', async () => {
    const p = createDetailedEtaProvider({ citySpeedKmh: 24 });
    const answer = await p({ lat: 28.4595, lng: 77.0266 }, { lat: 28.5, lng: 77.05 });
    expect(answer.mode).toBe('straight-line');
  });
});
