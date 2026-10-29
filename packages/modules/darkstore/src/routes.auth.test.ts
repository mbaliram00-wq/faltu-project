import express from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDarkStoreRoutes } from './routes.js';
import type { DarkStoreDeps } from './service.js';

let activeRole: string | undefined;
let server: Server;
let baseUrl = '';

const deps: DarkStoreDeps = {
  zones: vi.fn(async () => [{ cell: 'cell-a', demand: 100 }]),
  zoneDemand: vi.fn(async () => ({ orders: 100, gmvPaisa: 1_000_000 })),
  meta: vi.fn(async () => ({
    populationDensity: 0.5,
    purchasingPower: 0.5,
    supplyCompetition: 0.1,
  })),
};

beforeEach(async () => {
  activeRole = undefined;
  vi.clearAllMocks();

  const app = express();
  app.use((req, _res, next) => {
    if (activeRole) {
      (req as unknown as Record<string, unknown>).user = {
        sub: 'user-1',
        role: activeRole,
      };
    }
    next();
  });
  app.use('/darkstore', createDarkStoreRoutes(deps));

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port');
  baseUrl = 'http://127.0.0.1:' + address.port;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('dark-store recommendations role boundary', () => {
  it.each(['ops', 'admin'])('allows %s to read recommendations', async (role) => {
    activeRole = role;
    const response = await fetch(baseUrl + '/darkstore/recommendations');
    expect(response.status).toBe(200);
    expect(deps.zones).toHaveBeenCalledOnce();

    const body = (await response.json()) as { recommendations: unknown[] };
    expect(body.recommendations).toHaveLength(1);
  });

  it.each(['buyer', 'partner', 'manager', 'support', 'finance', 'rider', 'supplier'])(
    'denies %s before querying recommendation data',
    async (role) => {
      activeRole = role;
      const response = await fetch(baseUrl + '/darkstore/recommendations');
      expect(response.status).toBe(403);
      expect(deps.zones).not.toHaveBeenCalled();
      expect(deps.zoneDemand).not.toHaveBeenCalled();
    },
  );

  it('requires an authenticated actor', async () => {
    const response = await fetch(baseUrl + '/darkstore/recommendations');
    expect(response.status).toBe(401);
    expect(deps.zones).not.toHaveBeenCalled();
  });
});
