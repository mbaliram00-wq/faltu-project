import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('manager-app', () => {
  it('exposes config for manager / phase 2', () => {
    expect(APP_CONFIG.id).toBe('manager-app');
    expect(APP_CONFIG.role).toBe('manager');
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

  it('forceCancel patches CANCELLED', async () => {
    const id = crypto.randomUUID();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id, status: 'CANCELLED' }),
    });
    const app = createApp({
      storeId: '22222222-2222-4222-8222-222222222222',
      getToken: () => 'mgr-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const order = await app.forceCancel(id);
    expect(order.status).toBe('CANCELLED');
  });
});
