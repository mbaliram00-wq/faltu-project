import express from 'express';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapMatchService, mapMatchRoutes, type MapPoint } from './index.js';

let activeRole: string | undefined;
let server: Server;
let baseUrl = '';

const latestTracks = vi.fn(async () => []);
const getTrack = vi.fn(async () => null);
const matchTrack = vi.fn(async (riderId: string, _points: MapPoint[]) => ({
  trackId: 'track-1',
  riderId,
  matched: false as const,
  reason: 'no-valhalla' as const,
  pointsMatched: 0,
  matchedAt: '2026-10-29T00:00:00.000Z',
}));
const service = { latestTracks, getTrack, matchTrack } as unknown as MapMatchService;

beforeEach(async () => {
  activeRole = undefined;
  vi.clearAllMocks();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (activeRole) {
      (req as unknown as Record<string, unknown>).user = {
        sub: 'user-1',
        role: activeRole,
      };
    }
    next();
  });
  app.use(
    '/map-match',
    mapMatchRoutes({
      service,
      brokerConfigured: false,
      actor: (req) => {
        const user = (req as unknown as Record<string, unknown>).user as
          | { sub?: string; role?: string }
          | undefined;
        return user?.sub && user.role ? { sub: user.sub, role: user.role } : null;
      },
    }),
  );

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

describe('map-match ops boundary', () => {
  it.each(['ops', 'admin'])('allows %s to inspect and replay tracks', async (role) => {
    activeRole = role;

    expect((await fetch(baseUrl + '/map-match/status')).status).toBe(200);
    expect((await fetch(baseUrl + '/map-match/tracks/rider-1')).status).toBe(200);
    expect((await fetch(baseUrl + '/map-match/track/missing-track')).status).toBe(404);

    const replay = await fetch(baseUrl + '/map-match/match', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        riderId: 'rider-1',
        points: [{ lat: 28.45, lng: 77.02 }],
      }),
    });
    expect(replay.status).toBe(200);
    expect(latestTracks).toHaveBeenCalledWith('rider-1');
    expect(getTrack).toHaveBeenCalledWith('missing-track');
    expect(matchTrack).toHaveBeenCalledWith('rider-1', [{ lat: 28.45, lng: 77.02 }]);
  });

  it.each(['buyer', 'rider', 'partner', 'manager', 'support', 'finance', 'supplier'])(
    'denies %s from all protected map-match handlers',
    async (role) => {
      activeRole = role;
      const requests: Array<Promise<globalThis.Response>> = [
        fetch(baseUrl + '/map-match/status'),
        fetch(baseUrl + '/map-match/tracks/rider-1'),
        fetch(baseUrl + '/map-match/track/track-1'),
        fetch(baseUrl + '/map-match/match', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            riderId: 'rider-1',
            points: [{ lat: 28.45, lng: 77.02 }],
          }),
        }),
      ];
      const responses = await Promise.all(requests);
      expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
      expect(latestTracks).not.toHaveBeenCalled();
      expect(getTrack).not.toHaveBeenCalled();
      expect(matchTrack).not.toHaveBeenCalled();
    },
  );

  it('fails closed when the actor resolver has no authenticated user', async () => {
    const response = await fetch(baseUrl + '/map-match/status');
    expect(response.status).toBe(403);
  });
});
