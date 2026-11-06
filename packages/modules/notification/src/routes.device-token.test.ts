import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPayload } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';

const storeMocks = vi.hoisted(() => ({
  deleteDeviceTokenOf: vi.fn(),
  upsertDeviceToken: vi.fn(),
}));
vi.mock('./store.js', () => storeMocks);

import { createNotificationRoutes } from './routes.js';

let server: Server;
let baseUrl = '';
let actor: AuthPayload | undefined;

async function startServer(
  deps: Parameters<typeof createNotificationRoutes>[0] = {},
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as Request & { user?: AuthPayload }).user = actor;
    next();
  });
  app.use('/notifications', createNotificationRoutes(deps));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json(err.toJson());
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
  });

  server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('notification test server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function stopServer(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

async function removeDevice(body: unknown): Promise<globalThis.Response> {
  const response = await fetch(baseUrl + '/notifications/devices', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  // Assertions read the clone; draining the original lets sockets close.
  const forAssertions = response.clone();
  await response.arrayBuffer();
  return forAssertions;
}

describe('notification device-token removal route', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    actor = { sub: 'user-a', role: 'buyer', jti: 'session-a' };
    storeMocks.deleteDeviceTokenOf.mockResolvedValue({ deleted: 1 });
    storeMocks.upsertDeviceToken.mockResolvedValue({
      id: 'device-a',
      userId: 'user-a',
      token: 'native-device-token',
      platform: 'android',
    });
    await startServer();
  });

  afterEach(async () => {
    await stopServer();
  });

  it('removes only a token owned by the authenticated principal', async () => {
    const response = await removeDevice({ token: 'native-device-token' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: 1 });
    expect(storeMocks.deleteDeviceTokenOf).toHaveBeenCalledWith('user-a', 'native-device-token');
  });

  it('returns a safe no-op when the token is no longer owned by this principal', async () => {
    storeMocks.deleteDeviceTokenOf.mockResolvedValue({ deleted: 0 });

    const response = await removeDevice({ token: 'transferred-to-user-b' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: 0 });
    expect(storeMocks.deleteDeviceTokenOf).toHaveBeenCalledWith('user-a', 'transferred-to-user-b');
  });

  it('rejects an empty or oversized token before touching storage', async () => {
    for (const token of ['', 'x'.repeat(513)]) {
      const response = await removeDevice({ token });
      expect(response.status).toBe(400);
    }
    expect(storeMocks.deleteDeviceTokenOf).not.toHaveBeenCalled();
  });

  it('requires an authenticated caller', async () => {
    actor = undefined;
    const response = await removeDevice({ token: 'native-device-token' });
    expect(response.status).toBe(401);
    expect(storeMocks.deleteDeviceTokenOf).not.toHaveBeenCalled();
  });

  it('removes a token write if the session was revoked while registration was in flight', async () => {
    await stopServer();
    const isSessionActive = vi.fn().mockResolvedValue(false);
    await startServer({ isSessionActive });

    const response = await fetch(baseUrl + '/notifications/devices', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'native-device-token', platform: 'android' }),
    });
    await response.arrayBuffer();

    expect(response.status).toBe(401);
    expect(storeMocks.upsertDeviceToken).toHaveBeenCalledWith('user-a', 'native-device-token', 'android');
    expect(storeMocks.deleteDeviceTokenOf).toHaveBeenCalledWith('user-a', 'native-device-token');
    expect(isSessionActive).toHaveBeenCalledWith(expect.objectContaining({ jti: 'session-a' }));
  });
});
