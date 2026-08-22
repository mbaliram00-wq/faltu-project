import { describe, it, expect } from 'vitest';
import { FLEET_VIEW, projectRider, pruneStale, type FleetPoint } from './fleet-map.js';

const point = (over: Partial<FleetPoint> = {}): FleetPoint => ({
  riderId: 'r-1',
  lat: FLEET_VIEW.lat,
  lng: FLEET_VIEW.lng,
  updatedAt: 1000,
  ...over,
});

describe('projectRider', () => {
  it('maps the anchor to the viewport center', () => {
    expect(projectRider(FLEET_VIEW.lat, FLEET_VIEW.lng)).toEqual({ x: 50, y: 50 });
  });

  it('runs x east and y north-up (SVG y inverted)', () => {
    const east = projectRider(FLEET_VIEW.lat, FLEET_VIEW.lng + FLEET_VIEW.spanDeg / 4)!;
    expect(east.x).toBeGreaterThan(50);
    const north = projectRider(FLEET_VIEW.lat + FLEET_VIEW.spanDeg / 4, FLEET_VIEW.lng)!;
    expect(north.y).toBeLessThan(50);
  });

  it('clamps far-outside pings to the viewport edge', () => {
    const p = projectRider(FLEET_VIEW.lat + 5, FLEET_VIEW.lng - 9)!;
    expect(p.x).toBe(0);
    expect(p.y).toBe(0);
  });

  it('rejects non-finite input', () => {
    expect(projectRider(Number.NaN, FLEET_VIEW.lng)).toBeNull();
  });
});

describe('pruneStale', () => {
  it('drops riders whose last ping is older than the stale window', () => {
    const pts = [point({ riderId: 'fresh', updatedAt: 59_000 }), point({ riderId: 'dark', updatedAt: -10_000 })];
    expect(pruneStale(pts, 60_000).map((p) => p.riderId)).toEqual(['fresh']);
  });
});
