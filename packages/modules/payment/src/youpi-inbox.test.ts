import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    youpiWebhookDelivery: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '@faltu/db';
import { recordYoupiWebhookDelivery } from './repository.js';

const input = {
  paymentId: 'local-payment-1',
  gatewayPaymentId: 'gateway-session-1',
  eventName: 'OBSERVED_SUCCESS',
  deliveryId: '77b26d00-13fc-49b6-af2e-756ba2de5db1',
  rawBody: '{"event":"OBSERVED_SUCCESS","amountPaise":9000}',
};
const hash = () => createHash('sha256').update(input.rawBody, 'utf8').digest('hex');

describe('YouPI advisory-only durable webhook inbox', () => {
  beforeEach(() => vi.clearAllMocks());

  it('records one minimal signed receipt with a stable delivery key and no raw PII', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockResolvedValue({} as never);
    await expect(recordYoupiWebhookDelivery(input)).resolves.toEqual({ duplicate: false });
    expect(prisma.youpiWebhookDelivery.create).toHaveBeenCalledWith({
      data: {
        deliveryKey: 'id:' + input.deliveryId,
        paymentId: input.paymentId,
        gatewayPaymentId: input.gatewayPaymentId,
        eventName: input.eventName,
        bodySha256: hash(),
      },
    });
    expect(prisma.youpiWebhookDelivery.findUnique).not.toHaveBeenCalled();
  });

  it('acknowledges exact repeated deliveries even when a concurrent writer won the unique constraint', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockRejectedValue({ code: 'P2002' });
    vi.mocked(prisma.youpiWebhookDelivery.findUnique).mockResolvedValue({
      deliveryKey: 'id:' + input.deliveryId,
      paymentId: input.paymentId,
      gatewayPaymentId: input.gatewayPaymentId,
      eventName: input.eventName,
      bodySha256: hash(),
    } as never);
    await expect(recordYoupiWebhookDelivery(input)).resolves.toEqual({ duplicate: true });
  });

  it('refuses a reused signed delivery ID carrying a different body', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockRejectedValue({ code: 'P2002' });
    vi.mocked(prisma.youpiWebhookDelivery.findUnique).mockResolvedValue({
      deliveryKey: 'id:' + input.deliveryId,
      paymentId: input.paymentId,
      gatewayPaymentId: input.gatewayPaymentId,
      eventName: input.eventName,
      bodySha256: 'a'.repeat(64),
    } as never);
    await expect(recordYoupiWebhookDelivery(input)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'YOUPI_DELIVERY_CONFLICT' },
    });
  });

  it('also refuses a key that was claimed by another payment', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockRejectedValue({ code: 'P2002' });
    vi.mocked(prisma.youpiWebhookDelivery.findUnique).mockResolvedValue({
      deliveryKey: 'id:' + input.deliveryId,
      paymentId: 'different-local-payment',
      gatewayPaymentId: input.gatewayPaymentId,
      eventName: input.eventName,
      bodySha256: hash(),
    } as never);
    await expect(recordYoupiWebhookDelivery(input)).rejects.toMatchObject({
      details: { code: 'YOUPI_DELIVERY_CONFLICT' },
    });
  });

  it('does not acknowledge a delivery on database failure', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockRejectedValue(new Error('database unavailable'));
    await expect(recordYoupiWebhookDelivery(input)).rejects.toThrow('database unavailable');
    expect(prisma.youpiWebhookDelivery.findUnique).not.toHaveBeenCalled();
  });

  it('handles legacy V1 deliveries without IDs by hashing their signed raw bodies', async () => {
    vi.mocked(prisma.youpiWebhookDelivery.create).mockResolvedValue({} as never);
    const { deliveryId: _deliveryId, ...legacy } = input;
    await expect(recordYoupiWebhookDelivery(legacy)).resolves.toEqual({ duplicate: false });
    expect(prisma.youpiWebhookDelivery.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ deliveryKey: 'legacy-body:' + hash() }),
    });
  });

  it('rejects invalid delivery IDs before touching the database', async () => {
    for (const deliveryId of ['', 'bad/slash', 'a'.repeat(129)]) {
      await expect(recordYoupiWebhookDelivery({ ...input, deliveryId }))
        .rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(prisma.youpiWebhookDelivery.create).not.toHaveBeenCalled();
  });
});
