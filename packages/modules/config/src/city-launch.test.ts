import { describe, expect, it, vi } from 'vitest';
import {
  createCityLaunchDraft,
  getCityLaunchDraft,
  parseCityLaunchDraft,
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
});
