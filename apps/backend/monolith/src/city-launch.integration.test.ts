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

  it('restricts draft HTTP routes to admins and refuses caller-selected publication state', async () => {
    isolated();
    const baseUrl = process.env['MONOLITH_BASE_URL'] ?? process.env['API_URL'];
    if (!baseUrl) throw new Error('Integration monolith URL unavailable');
    const slug = `fixture-${randomUUID().slice(0, 8)}`;
    const payload = { slug, name: 'Synthetic Fixture City' };
    const call = async (path: string, method: 'POST' | 'GET', token?: string, body?: unknown) =>
      fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    const devToken = async (userId: string, role: string) => {
      const response = await fetch(`${baseUrl}/auth/dev-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, role }),
      });
      expect(response.status).toBe(200);
      return (await response.json() as { token: string }).token;
    };

    // These exact seeded users are used by existing monolith integration
    // cases; no elevated token is minted from untrusted body data.
    const buyerToken = await devToken('11111111-1111-4111-8111-111111111111', 'buyer');
    const adminToken = await devToken('99999999-9999-4999-8999-999999999999', 'admin');
    expect((await call('/config/city-launch-drafts', 'POST', undefined, payload)).status).toBe(401);
    expect((await call('/config/city-launch-drafts', 'POST', buyerToken, payload)).status).toBe(403);
    expect((await call(`/config/city-launch-drafts/${slug}`, 'GET', buyerToken)).status).toBe(403);
    expect((await call('/config/city-launch-drafts', 'POST', adminToken, {
      ...payload,
      state: 'PUBLISHED',
    })).status).toBe(400);
    expect(await prisma.cityLaunchDraft.count({ where: { slug } })).toBe(0);
    try {
      const response = await call('/config/city-launch-drafts', 'POST', adminToken, payload);
      expect(response.status).toBe(201);
      const created = await response.json() as { state: string; slug: string; createdBy: string };
      expect(created).toMatchObject({
        state: 'DRAFT',
        slug,
        createdBy: '99999999-9999-4999-8999-999999999999',
      });
      expect((await call(`/config/city-launch-drafts/${slug}`, 'GET', adminToken)).status).toBe(200);
      expect((await call(`/config/city-launch-drafts/${slug}`, 'GET')).status).toBe(401);
      expect((await listCities({ prisma })).some((city) => city.slug === slug)).toBe(false);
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
