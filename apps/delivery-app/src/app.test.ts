import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('delivery-app', () => {
  it('exposes config for rider / phase 1', () => {
    expect(APP_CONFIG.id).toBe('delivery-app');
    expect(APP_CONFIG.role).toBe('rider');
    expect(APP_CONFIG.platform).toBe('mobile');
    expect(APP_CONFIG.screens.length).toBeGreaterThan(0);
  });

  it('bootstrap hits GET /health', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ status: 'ok' }),
    });
    const app = createApp({
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await app.bootstrap();
    expect(result.health).toBe('ok');
    expect(result.screenCount).toBe(APP_CONFIG.screens.length);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3000/health',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('markDelivered patches DELIVERED', async () => {
    const id = crypto.randomUUID();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id, status: 'DELIVERED' }),
    });
    const app = createApp({
      getToken: () => 'rider-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const order = await app.markDelivered(id);
    expect(order.status).toBe('DELIVERED');
  });

  it('startLocationPing posts GPS every interval and stops', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ riderId: 'r1' }),
    });
    const app = createApp({
      getToken: () => 'rider-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const stop = app.startLocationPing(async () => ({ lat: 12.97, lng: 77.59 }), 20);
    await new Promise((r) => setTimeout(r, 55));
    stop();
    const posts = fetchImpl.mock.calls.filter(
      (c) => c[0] === 'http://localhost:3000/dispatch/location',
    );
    expect(posts.length).toBeGreaterThanOrEqual(2);
    const body = JSON.parse(String(posts[0]![1]!.body)) as { lat: number; lng: number };
    expect(body).toEqual({ lat: 12.97, lng: 77.59 });
  });
});

