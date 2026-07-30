import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('supplier-app', () => {
  it('exposes config for supplier / phase 3', () => {
    expect(APP_CONFIG.id).toBe('supplier-app');
    expect(APP_CONFIG.role).toBe('supplier');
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

  it('restock posts to inventory', async () => {
    const storeId = '22222222-2222-4222-8222-222222222222';
    const productId = '33333333-3333-4333-8333-333333333333';
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({ storeId, productId, available: 50, reserved: 0, consumed: 0 }),
    });
    const app = createApp({
      storeId,
      getToken: () => 'supplier-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const level = await app.restock(productId, 8);
    expect(level.available).toBe(50);
  });
});
