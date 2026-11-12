import { describe, it, expect } from 'vitest';
import { geohashEncode, geohashDecode } from '@faltu/utils/geo';
import {
  geoIndexStoreCoverage,
  geoIndexStoreCoverages,
  geoRemoveStoreCoverage,
  geoReplaceStoreCoverage,
  findCoveredStoreIds,
  memStoreGeoKv,
  STORE_GEO_PRECISION,
} from './store-geo.js';

const GURGAON = { storeId: 's-gurgaon', lat: 28.4595, lng: 77.0266, radiusKm: 3 };

describe('store geo index', () => {
  it('geohash res 7 encode/decode roundtrip lands near the anchor', () => {
    const cell = geohashEncode(GURGAON.lat, GURGAON.lng, STORE_GEO_PRECISION);
    expect(cell).toHaveLength(7);
    const center = geohashDecode(cell);
    expect(Math.abs(center.lat - GURGAON.lat)).toBeLessThan(0.02);
    expect(Math.abs(center.lng - GURGAON.lng)).toBeLessThan(0.02);
  });

  it('indexes a coverage into its intersecting tiles', async () => {
    const kv = memStoreGeoKv();
    const cells = await geoIndexStoreCoverage(GURGAON, kv);
    expect(cells.length).toBeGreaterThan(0);
    const near = await findCoveredStoreIds(kv, { lat: 28.46, lng: 77.03 });
    expect(near).toContain('s-gurgaon');
  });

  it('point inside radius is found; far point is not', async () => {
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverage(GURGAON, kv);
    expect(await findCoveredStoreIds(kv, { lat: 28.4595, lng: 77.0266 })).toContain('s-gurgaon');
    expect(await findCoveredStoreIds(kv, { lat: 19.076, lng: 72.8777 })).toEqual([]);
  });

  it('falls back to coarser resolution on empty default tiles', async () => {
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverage(GURGAON, kv, 6);
    expect(await findCoveredStoreIds(kv, { lat: 28.46, lng: 77.03 })).toContain('s-gurgaon');
  });

  it('geoReplaceStoreCoverage preserves shared cells when an outlet moves', async () => {
    const kv = memStoreGeoKv();
    const previous = { storeId: 'moving-store', lat: 28.6, lng: 77.2, radiusKm: 5 };
    const next = { ...previous, lat: 28.61 };
    await geoIndexStoreCoverage(previous, kv);

    await geoReplaceStoreCoverage(previous, next, kv);

    // This point is close to the old center but remains inside the new
    // 5 km coverage. Its shared cells must retain the store membership.
    expect(await findCoveredStoreIds(kv, { lat: 28.6, lng: 77.2 })).toContain('moving-store');
    expect(await findCoveredStoreIds(kv, { lat: 28.61, lng: 77.2 })).toContain('moving-store');
    expect(await findCoveredStoreIds(kv, { lat: 19.076, lng: 72.8777 })).toEqual([]);
  });

  it('geoRemoveStoreCoverage clears membership', async () => {
    const kv = memStoreGeoKv();
    await geoIndexStoreCoverage(GURGAON, kv);
    await geoRemoveStoreCoverage(GURGAON, kv);
    expect(await findCoveredStoreIds(kv, { lat: 28.4595, lng: 77.0266 })).toEqual([]);
  });

  it('geoIndexStoreCoverages reports tile count and dedupes', async () => {
    const kv = memStoreGeoKv();
    const tiles = await geoIndexStoreCoverages(
      [GURGAON, { ...GURGAON, storeId: 's-2' }],
      kv,
    );
    expect(tiles).toBeGreaterThan(0);
    const near = await findCoveredStoreIds(kv, { lat: 28.4595, lng: 77.0266 });
    expect(near.sort()).toEqual(['s-2', 's-gurgaon']);
  });
});
