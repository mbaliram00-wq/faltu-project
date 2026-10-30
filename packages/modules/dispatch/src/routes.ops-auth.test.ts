import express from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDispatchRoutes } from './routes.js';

let activeRole: string | undefined;
let server: Server;
let baseUrl = '';

beforeEach(async () => {
  activeRole = undefined;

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
  app.use('/dispatch', createDispatchRoutes());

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

describe('dispatch queue role boundary', () => {
  it('denies the general ops role until it is explicitly included in the dispatch allowlist', async () => {
    activeRole = 'ops';
    const response = await fetch(baseUrl + '/dispatch/queue');
    expect(response.status).toBe(403);
  });

  it('allows the current store-manager role to pass the role gate without widening scope', async () => {
    activeRole = 'manager';
    const response = await fetch(baseUrl + '/dispatch/queue');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('requires an authenticated actor', async () => {
    const response = await fetch(baseUrl + '/dispatch/queue');
    expect(response.status).toBe(401);
  });
});
