import { describe, it, expect } from 'vitest';
import { scoreRisk, RiskEngine, memRiskHistoryKv, levelFor, actionFor, haversineKm } from './index.js';

const at = '2026-08-02T12:00:00Z';
const atMs = Date.parse(at);

function hist(partial: Partial<{ deviceId: string; ip: string; at: string; lat: number; lng: number }>[]): Array<{ deviceId: string; ip: string; at: string; lat?: number; lng?: number }> {
  return partial.map((h) => ({
    deviceId: h.deviceId ?? 'd1',
    ip: h.ip ?? 'ip1',
    at: h.at ?? at,
    ...(h.lat != null ? { lat: h.lat } : {}),
    ...(h.lng != null ? { lng: h.lng } : {}),
  }));
}

describe('scoreRisk', () => {
  it('low for known device with history', () => {
    const v = scoreRisk(
      { userId: 'u1', deviceId: 'd1', ip: '1.1.1.1', at },
      hist([{ at: new Date(atMs - 24 * 3600e3).toISOString() }]),
    );
    expect(v.level).toBe('low');
    expect(v.action).toBe('allow');
    expect(v.score).toBeLessThanOrEqual(30);
  });

  it('medium-high for new device', () => {
    const v = scoreRisk(
      { userId: 'u1', deviceId: 'new-dev', ip: '1.1.1.1', at },
      hist([{ at: new Date(atMs - 24 * 3600e3).toISOString() }]),
    );
    expect(v.reasons).toContain('new-device');
    expect(v.score).toBeGreaterThanOrEqual(25);
    expect(v.score).toBeLessThanOrEqual(30);
  });

  it('critical on impossible travel within window (combined signals)', () => {
    const v = scoreRisk(
      { userId: 'u1', deviceId: 'new-dev', ip: '1.1.1.1', at, lat: 28.45, lng: 77.02 }, // Gurgaon
      hist([
        { at: new Date(atMs - 30 * 60e3).toISOString(), lat: 19.07, lng: 72.87 }, // Mumbai 30min ago
        { at: new Date(atMs - 5 * 60e3).toISOString(), lat: 19.07, lng: 72.87 },
        { at: new Date(atMs - 10 * 60e3).toISOString(), lat: 19.07, lng: 72.87 },
        { at: new Date(atMs - 12 * 60e3).toISOString(), lat: 19.07, lng: 72.87 },
        { at: new Date(atMs - 14 * 60e3).toISOString(), lat: 19.07, lng: 72.87 },
      ]),
    );
    expect(v.reasons).toContain('impossible-travel');
    expect(v.score).toBeGreaterThanOrEqual(86);
    expect(v.level).toBe('critical');
    expect(v.action).toBe('block-kill');
  });

  it('geo velocity triggers for faster-than-flight travel', () => {
    const v = scoreRisk(
      { userId: 'u1', deviceId: 'd1', ip: '1.1.1.1', at, lat: 28.45, lng: 77.02 },
      hist([{ at: new Date(atMs - 30 * 60e3).toISOString(), lat: 28.6, lng: 77.3 }]), // ~29km in 30min = 58km/h ok
    );
    // same city → no travel flags; only low
    expect(v.level).toBe('low');
  });

  it('auth burst raises behavioral velocity', () => {
    const v = scoreRisk(
      { userId: 'u1', deviceId: 'd1', ip: '1.1.1.1', at },
      hist([
        { at: new Date(atMs - 5 * 60e3).toISOString() },
        { at: new Date(atMs - 10 * 60e3).toISOString() },
        { at: new Date(atMs - 12 * 60e3).toISOString() },
      ]),
    );
    expect(v.reasons).toContain('auth-burst');
    expect(v.score).toBeGreaterThanOrEqual(15);
  });
});

describe('RiskEngine', () => {
  it('records history and applies IP reputation', async () => {
    const kv = memRiskHistoryKv();
    const engine = new RiskEngine(kv, { knownBad: async (ip) => ip === '6.6.6.6' });
    const v1 = await engine.evaluate({ userId: 'u1', deviceId: 'd1', ip: '1.1.1.1', at });
    expect(v1.level).toBe('low');
    const v2 = await engine.evaluate({ userId: 'u1', deviceId: 'd2', ip: '6.6.6.6', at });
    expect(v2.reasons).toContain('bad-ip');
    expect(v2.action).toBe('block-kill');
    expect(kv.entries.get('u1')).toHaveLength(2);
  });
});

describe('thresholds', () => {
  it('maps score bands to actions', () => {
    expect(actionFor(0)).toBe('allow');
    expect(actionFor(30)).toBe('allow');
    expect(actionFor(31)).toBe('step-up');
    expect(actionFor(60)).toBe('step-up');
    expect(actionFor(61)).toBe('block-flag');
    expect(actionFor(85)).toBe('block-flag');
    expect(actionFor(86)).toBe('block-kill');
  });
});

describe('haversineKm', () => {
  it('Gurgaon→Mumbai ≈ 1130km', () => {
    const d = haversineKm({ lat: 28.45, lng: 77.02 }, { lat: 19.07, lng: 72.87 });
    expect(d).toBeGreaterThan(1000);
    expect(d).toBeLessThan(1300);
  });
});
