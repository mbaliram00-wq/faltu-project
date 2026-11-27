import { describe, expect, it, vi } from 'vitest';
import { checkServiceability, getCity, listCities, updateCity } from './service.js';
import {
  createCityLaunchDraft,
  getCityLaunchDraft,
  parseCityLaunchDraft,
  assessCityLaunchReadiness,
} from './city-launch.js';

describe('draft-only city launch intake', () => {
  it('accepts explicit proposed values without inventing missing launch parameters', () => {
    const input = parseCityLaunchDraft({
      slug: 'sample-city',
      name: '  Sample City  ',
      timezone: 'Asia/Kolkata',
      deliveryFeePaisa: 2900,
      freeDeliveryAbovePaisa: 19900,
      openLocal: '07:00',
      closeLocal: '23:00',
    });
    expect(input).toEqual({
      slug: 'sample-city',
      name: 'Sample City',
      proposedConfig: {
        timezone: 'Asia/Kolkata',
        deliveryFeePaisa: 2900,
        freeDeliveryAbovePaisa: 19900,
        openLocal: '07:00',
        closeLocal: '23:00',
      },
    });
    expect(input.proposedConfig).not.toHaveProperty('lat');
    expect(input.proposedConfig).not.toHaveProperty('radiusKm');
    expect(input.proposedConfig).not.toHaveProperty('slaMinutes');
  });

  it('does not accept caller-supplied state, reviewer, or legacy city identity', () => {
    for (const payload of [
      { slug: 'patna', name: 'Patna', state: 'PUBLISHED' },
      { slug: 'patna', name: 'Patna', createdBy: 'attacker' },
      { slug: 'patna', name: 'Patna', reviewedAt: new Date().toISOString() },
    ]) {
      expect(() => parseCityLaunchDraft(payload)).toThrow();
    }
    expect(() => parseCityLaunchDraft({ slug: 'gurgaon', name: 'Gurgaon' }))
      .toThrow();
    expect(() => parseCityLaunchDraft({ slug: 'bangalore', name: 'Bengaluru' }))
      .toThrow();
  });

  it('rejects malformed and guessed location, timezone, hours and money values', () => {
    const valid = { slug: 'patna', name: 'Patna' };
    for (const [key, value] of [
      ['deliveryFeePaisa', '2900'],
      ['deliveryFeePaisa', 0.5],
      ['deliveryFeePaisa', false],
      ['deliveryFeePaisa', 2_147_483_648],
      ['freeDeliveryAbovePaisa', -1],
      ['slaMinutes', 0],
      ['radiusKm', 0],
      ['radiusKm', 101],
      ['timezone', 'Fake/Timezone'],
      ['openLocal', '07:00'],
      ['closeLocal', '23:00'],
      ['lat', 26.6],
      ['lng', 85.0],
    ] as const) {
      expect(() => parseCityLaunchDraft({ ...valid, [key]: value })).toThrow();
    }
    expect(() => parseCityLaunchDraft({ ...valid, lat: 91, lng: 85 })).toThrow();
    expect(() => parseCityLaunchDraft({ ...valid, lat: 26, lng: Infinity })).toThrow();
    expect(() => parseCityLaunchDraft({ ...valid, openLocal: '24:00', closeLocal: '23:00' })).toThrow();
    expect(() => parseCityLaunchDraft({ ...valid, openLocal: '07:00', closeLocal: '23:00' }))
      .not.toThrow();
  });

  it('persists drafts with server-owned DRAFT status and authenticated actor', async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const db = { cityLaunchDraft: { create, findUnique: vi.fn() } };
    const input = parseCityLaunchDraft({ slug: 'patna', name: 'Patna' });
    const row = await createCityLaunchDraft(input, 'admin-uid', db);
    expect(row.state).toBe('DRAFT');
    expect(row.createdBy).toBe('admin-uid');
    expect(create).toHaveBeenCalledWith({
      data: { ...input, state: 'DRAFT', createdBy: 'admin-uid' },
    });
  });

  it('fails closed without storage or authenticated actor, and translates uniqueness races', async () => {
    const input = parseCityLaunchDraft({ slug: 'patna', name: 'Patna' });
    await expect(createCityLaunchDraft(input, 'admin', undefined))
      .rejects.toMatchObject({ details: { code: 'CITY_DRAFT_STORAGE_UNAVAILABLE' } });
    const db = { cityLaunchDraft: { create: vi.fn(), findUnique: vi.fn() } };
    await expect(createCityLaunchDraft(input, '', db)).rejects.toMatchObject({ statusCode: 400 });
    db.cityLaunchDraft.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(createCityLaunchDraft(input, 'admin', db))
      .rejects.toMatchObject({ details: { code: 'CITY_DRAFT_ALREADY_EXISTS' } });
  });

  it('reads only exact slugs and returns 404 for absent proposals', async () => {
    const findUnique = vi.fn(async () => null);
    const db = { cityLaunchDraft: { create: vi.fn(), findUnique } };
    await expect(getCityLaunchDraft('../bad', db)).rejects.toMatchObject({ statusCode: 400 });
    await expect(getCityLaunchDraft('patna', db)).rejects.toMatchObject({ statusCode: 404 });
    expect(findUnique).toHaveBeenCalledWith({ where: { slug: 'patna' } });
  });
  it('lists missing launch parameters without guessing values or approving publication', () => {
    const draft = {
      ...parseCityLaunchDraft({ slug: 'patna', name: 'Patna', timezone: 'Asia/Kolkata' }),
      state: 'DRAFT',
      createdBy: 'admin-id',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = assessCityLaunchReadiness(draft);
    expect(result.configComplete).toBe(false);
    expect(result.missingFields).toContain('lat');
    expect(result.missingFields).toContain('deliveryFeePaisa');
    expect(result.missingFields).toContain('openLocal');
    expect(result.missingFields).not.toContain('timezone');
    expect(result.publishAllowed).toBe(false);
    expect(result.blockers).toContain('CITY_PUBLICATION_WORKFLOW_NOT_IMPLEMENTED');
  });

  it('a fully configured proposal remains inactive until legal, ops and release approval', () => {
    const draft = {
      ...parseCityLaunchDraft({
        slug: 'patna',
        name: 'Patna',
        timezone: 'Asia/Kolkata',
        lat: 25.6,
        lng: 85.1,
        radiusKm: 3,
        deliveryFeePaisa: 2_900,
        freeDeliveryAbovePaisa: 19_900,
        slaMinutes: 30,
        openLocal: '07:00',
        closeLocal: '22:00',
      }),
      state: 'DRAFT',
      createdBy: 'admin-id',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = assessCityLaunchReadiness(draft);
    expect(result.configComplete).toBe(true);
    expect(result.missingFields).toEqual([]);
    expect(result.validationIssues).toEqual([]);
    expect(result.publishAllowed).toBe(false);
    expect(result.blockers).toContain('OPERATIONS_OUTLET_AND_RIDER_CAPACITY_NOT_VERIFIED');
    expect(result.blockers).toContain('LEGAL_AND_FINANCE_APPROVAL_NOT_RECORDED');
  });

  it('does not mark out-of-band invalid persisted draft values as ready', () => {
    const valid = {
      ...parseCityLaunchDraft({ slug: 'patna', name: 'Patna' }),
      state: 'DRAFT',
      createdBy: 'admin-id',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const tampered = {
      ...valid,
      proposedConfig: { timezone: 'Invalid/Zone', deliveryFeePaisa: -1 },
    };
    const result = assessCityLaunchReadiness(tampered);
    expect(result.configComplete).toBe(false);
    expect(result.validationIssues).toContain('PROPOSED_CITY_CONFIG_INVALID');
    expect(result.publishAllowed).toBe(false);

    expect(assessCityLaunchReadiness({ ...valid, state: 'PUBLISHED' }).validationIssues)
      .toContain('UNEXPECTED_CITY_DRAFT_STATE');
  });

});

describe('city launch draft is not an active serviceability registry', () => {
  it('keeps a complete persisted proposal out of city listing, fee updates and both outlet modes', async () => {
    const input = parseCityLaunchDraft({
      slug: 'synthetic-launch-city',
      name: 'Synthetic launch fixture',
      timezone: 'Asia/Kolkata',
      lat: 25.5,
      lng: 85.0,
      radiusKm: 4,
      deliveryFeePaisa: 3000,
      freeDeliveryAbovePaisa: 25000,
      slaMinutes: 25,
      openLocal: '06:00',
      closeLocal: '22:00',
    });
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...data, createdAt: new Date(), updatedAt: new Date(),
    }));
    const findUnique = vi.fn();
    const storeFindUnique = vi.fn();
    const kv = { get: vi.fn(async () => null), set: vi.fn(async () => undefined) };
    const prisma = {
      featureFlag: { findMany: vi.fn(), upsert: vi.fn() },
      cityLaunchDraft: { create, findUnique },
      store: { findUnique: storeFindUnique, findMany: vi.fn(async () => []), update: vi.fn() },
    };
    const draft = await createCityLaunchDraft(input, 'synthetic-admin', prisma);
    findUnique.mockResolvedValue(draft);
    expect(assessCityLaunchReadiness(await getCityLaunchDraft(input.slug, prisma)))
      .toMatchObject({ configComplete: true, publishAllowed: false });
    findUnique.mockClear();
    const deps = { prisma, kv };
    expect((await listCities(deps)).some(city => city.slug === input.slug)).toBe(false);
    await expect(getCity(input.slug, deps)).rejects.toMatchObject({ statusCode: 404 });
    await expect(updateCity(input.slug, { deliveryFeePaisa: 1 }, deps))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(kv.set).not.toHaveBeenCalled();
    for (const cuisine of [null, 'Synthetic restaurant']) {
      const storeId = cuisine === null ? 'synthetic-grocery' : 'synthetic-restaurant';
      storeFindUnique.mockResolvedValue({
        id: storeId, citySlug: input.slug, lat: 25.5, lng: 85.0, radiusKm: 4,
        isOpen: true, intakeMode: 'OPEN', cuisine,
        approvedAt: new Date('2026-01-01T00:00:00Z'),
      });
      const result = await checkServiceability({
        storeId, citySlug: 'gurgaon', lat: 25.5, lng: 85.0,
        now: new Date('2026-07-01T06:00:00Z'),
      }, deps);
      expect(result).toMatchObject({ scope: 'store', serviceable: false, best: null, hits: [] });
    }
    // A draft is deliberately not consulted by active commerce reads.
    expect(findUnique).not.toHaveBeenCalled();
  });
});
