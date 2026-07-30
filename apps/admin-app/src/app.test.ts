import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('admin-app', () => {
  it('exposes config for admin / phase 2', () => {
    expect(APP_CONFIG.id).toBe('admin-app');
    expect(APP_CONFIG.role).toBe('admin');
    expect(APP_CONFIG.platform).toBe('web');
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

  it('forceCancel PATCHes CANCELLED', async () => {
    const id = crypto.randomUUID();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id, status: 'CANCELLED' }),
    });
    const app = createApp({
      getToken: () => 'admin-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const order = await app.forceCancel(id);
    expect(order.status).toBe('CANCELLED');
    expect(fetchImpl).toHaveBeenCalledWith(
      `http://localhost:3000/orders/${id}/status`,
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});
