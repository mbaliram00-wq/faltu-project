import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('kitchen-app', () => {
  it('exposes config for kitchen / phase 2', () => {
    expect(APP_CONFIG.id).toBe('kitchen-app');
    expect(APP_CONFIG.role).toBe('kitchen');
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

  it('acceptOrder patches STORE_ACCEPTED', async () => {
    const id = crypto.randomUUID();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id, status: 'STORE_ACCEPTED' }),
    });
    const app = createApp({
      getToken: () => 'kitchen-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const order = await app.acceptOrder(id);
    expect(order.status).toBe('STORE_ACCEPTED');
  });
});

