import { describe, expect, it, vi } from 'vitest';
import { assertCheckoutStoreCityMatch, resolveCheckoutStoreCity } from './checkout-store-city.js';

const CITIES = [
  { slug: 'patna', defaultStoreId: 'legacy-store' },
  { slug: 'gurgaon', defaultStoreId: 'demo-store' },
];

function deps(
  citySlug: string | null,
  overrides: {
    findStore?: (id: string) => Promise<{ citySlug: string | null } | null>;
    listCities?: () => Promise<typeof CITIES>;
  } = {},
) {
  return {
    findStore: overrides.findStore ?? vi.fn(async () => ({ citySlug })),
    listCities: overrides.listCities ?? vi.fn(async () => CITIES),
  };
}

describe('cart checkout store-city integrity', () => {
  it('returns the persisted explicit store city without using client hint', async () => {
    await expect(resolveCheckoutStoreCity('s1', deps('patna'))).resolves.toBe('patna');
  });

  it('derives city from declared legacy default only for that exact store', async () => {
    await expect(resolveCheckoutStoreCity('legacy-store', deps(null))).resolves.toBe('patna');
    await expect(resolveCheckoutStoreCity('unmapped-store', deps(null)))
      .rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('never falls back to Gurgaon for an empty or unknown explicit mapping', async () => {
    for (const slug of ['', 'unapproved-city']) {
      await expect(resolveCheckoutStoreCity('legacy-store', deps(slug)))
        .rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
    }
  });

  it('accepts a verified explicit store-city mapping', async () => {
    await expect(assertCheckoutStoreCityMatch('s1', 'patna', deps('patna'))).resolves.toBeUndefined();
  });

  it('rejects a cheaper or wider client-selected city for a Patna store', async () => {
    await expect(assertCheckoutStoreCityMatch('s1', 'gurgaon', deps('patna')))
      .rejects.toMatchObject({ details: {
        code: 'STORE_CITY_MISMATCH',
        citySlug: 'gurgaon',
        storeCitySlug: 'patna',
      } });
  });

  it('does not fall back from an unknown explicit mapping', async () => {
    await expect(assertCheckoutStoreCityMatch('s1', 'gurgaon', deps('missing-city')))
      .rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('rejects an empty but explicit mapping instead of falling back to the legacy city', async () => {
    await expect(assertCheckoutStoreCityMatch('legacy-store', 'patna', deps('')))
      .rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('supports the declared legacy default store without granting other stores free pricing', async () => {
    await expect(assertCheckoutStoreCityMatch('legacy-store', 'patna', deps(null)))
      .resolves.toBeUndefined();
    await expect(assertCheckoutStoreCityMatch('unmapped-store', 'patna', deps(null)))
      .rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('refuses a missing store regardless of client city', async () => {
    await expect(assertCheckoutStoreCityMatch('gone', 'patna', deps('patna', {
      findStore: vi.fn(async () => null),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });

  it('fails closed when the configured city registry is empty', async () => {
    await expect(assertCheckoutStoreCityMatch('s1', 'patna', deps('patna', {
      listCities: vi.fn(async () => []),
    }))).rejects.toMatchObject({ details: { code: 'STORE_CITY_NOT_CONFIGURED' } });
  });
});
