import express from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDispatchRoutes } from './routes.js';

let activeRole: string | undefined;
let activeUserId = 'rider-1';
let server: Server;
let baseUrl = '';
const createSession = vi.fn(async (riderId: string, orderId: string) => {
  if (riderId !== activeUserId || orderId !== '11111111-1111-4111-8111-111111111111') throw new Error('unexpected assignment');
  return { maskedNumber: '+914048212136', expiresAt: '2026-11-19T12:10:00.000Z' };
});

beforeEach(async () => {
  activeRole = undefined;
  activeUserId = 'rider-1';
  createSession.mockClear();

  const app = express();
  app.use((req, _res, next) => {
    if (activeRole) {
      (req as unknown as Record<string, unknown>).user = {
        sub: activeUserId,
        role: activeRole,
      };
    }
    next();
  });
  app.use('/dispatch', createDispatchRoutes({ createMaskedContactSession: createSession }));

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

describe('masked customer contact route boundary', () => {
  it('requires a rider session to read contact capability', async () => {
    activeRole = 'admin';
    expect((await fetch(baseUrl + '/dispatch/contact-capability')).status).toBe(403);

    activeRole = undefined;
    expect((await fetch(baseUrl + '/dispatch/contact-capability')).status).toBe(401);
  });

  it('reports disabled when no provider-backed session creator is configured', async () => {
    const app = express();
    app.use((req, _res, next) => {
      (req as unknown as Record<string, unknown>).user = { sub: 'rider-1', role: 'rider' };
      next();
    });
    app.use('/dispatch', createDispatchRoutes());
    const extra = app.listen(0);
    await new Promise<void>((resolve) => extra.once('listening', resolve));
    const address = extra.address();
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port');
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/dispatch/contact-capability`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ enabled: false });
      expect(response.headers.get('cache-control')).toContain('no-store');
    } finally {
      await new Promise<void>((resolve, reject) => extra.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('does not query the provider for a malformed order identifier', async () => {
    activeRole = 'rider';
    const response = await fetch(baseUrl + '/dispatch/orders/not-a-uuid/contact-session', { method: 'POST' });
    expect(response.status).toBe(404);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('returns only the virtual number and expiry for the authenticated rider', async () => {
    activeRole = 'rider';
    const response = await fetch(baseUrl + '/dispatch/orders/11111111-1111-4111-8111-111111111111/contact-session', { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      maskedNumber: '+914048212136',
      expiresAt: '2026-11-19T12:10:00.000Z',
    });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(createSession).toHaveBeenCalledWith('rider-1', '11111111-1111-4111-8111-111111111111');
  });

  it('does not permit a buyer, partner or ops actor to start a customer call', async () => {
    for (const role of ['buyer', 'partner', 'manager', 'support', 'admin']) {
      activeRole = role;
      const response = await fetch(baseUrl + '/dispatch/orders/11111111-1111-4111-8111-111111111111/contact-session', { method: 'POST' });
      expect(response.status, role).toBe(403);
    }
    expect(createSession).not.toHaveBeenCalled();
  });

  it('does not return raw phone numbers or accept phone numbers from the request body', async () => {
    activeRole = 'rider';
    const response = await fetch(baseUrl + '/dispatch/orders/11111111-1111-4111-8111-111111111111/contact-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ riderPhone: '+919111111111', customerPhone: '+919222222222' }),
    });
    const body = await response.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['expiresAt', 'maskedNumber']);
    expect(JSON.stringify(body)).not.toContain('9111111111');
    expect(JSON.stringify(body)).not.toContain('9222222222');
  });
});
