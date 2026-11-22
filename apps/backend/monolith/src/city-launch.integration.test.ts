/**
 * Durable draft-only city intake against guarded disposable PostgreSQL.
 * Global vitest.integration.ts/setup-integration.ts owns DB isolation.
 * No active city, store, buyer, order, payment or inventory row is modified.
 */
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@faltu/db';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import {
  createCityLaunchDraft,
  getCityLaunchDraft,
  parseCityLaunchDraft,
  getCity,
  listCities,
} from '@faltu/modules/config';

const isolated = () => assertIsolatedTestDatabase({
  testUrl: process.env['TEST_DATABASE_URL'],
  devUrl: process.env['DEV_DATABASE_URL'],
  nodeEnv: process.env['NODE_ENV'],
});

describe('city launch draft persistence (disposable PostgreSQL)', () => {
  it('persists only DRAFT and remains invisible to the active city registry', async () => {
    isolated();
    const slug = `fixture-${randomUUID().slice(0, 8)}`;
    const input = parseCityLaunchDraft({
      slug,
      name: 'Synthetic Fixture City',
      timezone: 'Asia/Kolkata',
      // No coordinates, hours, fees, SLA or outlet are inferred.
    });
    try {
      const created = await createCityLaunchDraft(input, 'test-admin', prisma);
      expect(created).toMatchObject({ slug, state: 'DRAFT', createdBy: 'test-admin' });
      const readBack = await getCityLaunchDraft(slug, prisma);
      expect(readBack.proposedConfig).toMatchObject({ timezone: 'Asia/Kolkata' });

      await expect(getCity(slug, { prisma })).rejects.toMatchObject({ statusCode: 404 });
      expect((await listCities({ prisma })).some((row) => row.slug === slug)).toBe(false);

      // Isolated integration setup uses prisma db push; it does not apply
      // the hand-written migration CHECK. Verify that CHECK separately when
      // running the SQL migration on a disposable database.
      expect((await prisma.cityLaunchDraft.findUnique({ where: { slug } }))?.state).toBe('DRAFT');
    } finally {
      await prisma.cityLaunchDraft.deleteMany({ where: { slug } });
    }
  });

  it('enforces unique slug and does not overwrite an earlier draft', async () => {
    isolated();
    const slug = `fixture-${randomUUID().slice(0, 8)}`;
    const input = parseCityLaunchDraft({ slug, name: 'Synthetic Fixture City' });
    try {
      await createCityLaunchDraft(input, 'admin-a', prisma);
      await expect(createCityLaunchDraft(input, 'admin-b', prisma))
        .rejects.toMatchObject({ details: { code: 'CITY_DRAFT_ALREADY_EXISTS' } });
      const persisted = await prisma.cityLaunchDraft.findUnique({ where: { slug } });
      expect(persisted).toMatchObject({ state: 'DRAFT', createdBy: 'admin-a' });
    } finally {
      await prisma.cityLaunchDraft.deleteMany({ where: { slug } });
    }
  });
});
