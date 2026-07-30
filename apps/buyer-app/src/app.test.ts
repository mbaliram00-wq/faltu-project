import { describe, expect, it, vi } from 'vitest';
import { createApp, APP_CONFIG } from './index.js';

describe('buyer-app', () => {
  it('exposes config for buyer / phase 1', () => {
    expect(APP_CONFIG.id).toBe('buyer-app');
    expect(APP_CONFIG.role).toBe('buyer');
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

  it('placeAndPay chains order → checkout → confirm', async () => {
    const orderId = crypto.randomUUID();
    const paymentId = crypto.randomUUID();
    const storeId = crypto.randomUUID();
    const productId = crypto.randomUUID();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        statusText: 'Created',
        text: async () =>
          JSON.stringify({
            id: orderId,
            storeId,
            status: 'CREATED',
            totalPaisa: 4500,
            items: [{ productId, quantity: 1, unitPricePaisa: 4500 }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        statusText: 'Created',
        text: async () =>
          JSON.stringify({
            id: paymentId,
            orderId,
            amountPaisa: 4500,
            status: 'PENDING',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            id: paymentId,
            orderId,
            amountPaisa: 4500,
            status: 'CONFIRMED',
            gatewayTxId: 'sim_test',
          }),
      });

    const app = createApp({
      getToken: () => 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const result = await app.placeAndPay({
      storeId,
      items: [{ productId, quantity: 1 }],
      gatewayTxId: 'sim_test',
    });
    expect(result.order.id).toBe(orderId);
    expect(result.payment.status).toBe('CONFIRMED');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
