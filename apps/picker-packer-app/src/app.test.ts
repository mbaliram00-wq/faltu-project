import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('picker-packer-app', () => {
  it('exposes config for picker / phase 1', () => {
    expect(APP_CONFIG.id).toBe('picker-packer-app');
    expect(APP_CONFIG.role).toBe('picker');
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

  it('markPacked patches PACKED', async () => {
    const id = crypto.randomUUID();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ id, status: 'PACKED' }),
    });
    const app = createApp({
      getToken: () => 'picker-tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const order = await app.markPacked(id);
    expect(order.status).toBe('PACKED');
  });
});
