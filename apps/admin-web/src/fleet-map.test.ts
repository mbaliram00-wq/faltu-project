import { describe, it, expect } from 'vitest';
import { fitFleetView, projectRider, pruneStale, type FleetPoint } from './fleet-map.js';

const point = (over: Partial<FleetPoint> = {}): FleetPoint => ({
  riderId: 'r-1',
  lat: 25.6,
  lng: 85.1,
  updatedAt: 1000,
  ...over,
});

describe('fitFleetView and projectRider', () => {
  it('centres the current local fleet point set without a fixed city anchor', () => {
    const points = [
      point({ riderId: 'a', lat: 25.6, lng: 85.1 }),
      point({ riderId: 'b', lat: 25.62, lng: 85.14 }),
    ];
    const view = fitFleetView(points)!;
    expect(view.centerLat).toBeCloseTo(25.61);
    expect(view.centerLng).toBeCloseTo(85.12);
    const center = projectRider(view.centerLat, view.centerLng, view)!;
    expect(center.x).toBeCloseTo(50);
    expect(center.y).toBeCloseTo(50);
  });

  it('keeps a single rider centred and avoids zero-span projections', () => {
    const only = point();
    const view = fitFleetView([only])!;
    expect(view.spanLat).toBeGreaterThan(0);
    expect(view.spanLng).toBeGreaterThan(0);
    const center = projectRider(only.lat, only.lng, view)!;
    expect(center.x).toBeCloseTo(50);
    expect(center.y).toBeCloseTo(50);
  });

  it('projects east to the right and north upwards', () => {
    const points = [point({ lat: 25.6, lng: 85.1 }), point({ lat: 25.62, lng: 85.12 })];
    const view = fitFleetView(points)!;
    const east = projectRider(25.6, 85.12, view)!;
    const north = projectRider(25.62, 85.1, view)!;
    expect(east.x).toBeGreaterThan(50);
    expect(north.y).toBeLessThan(50);
  });

  it('rejects junk coordinates and an absent view', () => {
    const view = fitFleetView([point()])!;
    expect(projectRider(Number.NaN, 85.1, view)).toBeNull();
    expect(projectRider(25.6, 85.1, null)).toBeNull();
    expect(fitFleetView([point({ lat: 200 })])).toBeNull();
  });
});

describe('pruneStale', () => {
  it('drops stale, invalid and future-timestamped rider fixes', () => {
    const points = [
      point({ riderId: 'fresh', updatedAt: 59_000 }),
      point({ riderId: 'stale', updatedAt: -10_000 }),
      point({ riderId: 'invalid', lat: 91, updatedAt: 59_000 }),
      point({ riderId: 'future', updatedAt: 90_000 }),
    ];
    expect(pruneStale(points, 60_000).map((p) => p.riderId)).toEqual(['fresh']);
  });
});
