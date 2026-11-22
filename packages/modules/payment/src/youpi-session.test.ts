import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '@faltu/db';
import { linkYoupiCheckout } from './repository.js';

const ID = '11111111-1111-4111-8111-111111111111';
const SESSION = 'youpi_session_1';
const row = {
  id: ID, provider: 'youpi', status: 'PENDING', youpiPaymentId: SESSION,
};

describe('persistent YouPI session correlation', () => {
  beforeEach(() => vi.resetAllMocks());

  it('atomically claims a gateway session once for a pending internal YouPI payment', async () => {
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    await expect(linkYoupiCheckout(ID, SESSION)).resolves.toBeUndefined();
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: ID, provider: 'youpi', status: 'PENDING', youpiPaymentId: null },
      data: { youpiPaymentId: SESSION },
    });
    expect(prisma.payment.findUnique).not.toHaveBeenCalled();
  });

  it('accepts a retry for exactly the same persisted session', async () => {
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(row as never);
    await expect(linkYoupiCheckout(ID, SESSION)).resolves.toBeUndefined();
  });

  it('rejects an idempotency-key retry that returns a different gateway session', async () => {
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(row as never);
    await expect(linkYoupiCheckout(ID, 'different_session')).rejects.toMatchObject({
      code: 'CONFLICT', details: { code: 'YOUPI_SESSION_CONFLICT' },
    });
  });

  it('rejects session reuse across two distinct internal payments', async () => {
    vi.mocked(prisma.payment.updateMany).mockRejectedValue({ code: 'P2002' });
    await expect(linkYoupiCheckout('other-payment', SESSION)).rejects.toMatchObject({
      code: 'CONFLICT', details: { code: 'YOUPI_SESSION_CONFLICT' },
    });
    expect(prisma.payment.findUnique).not.toHaveBeenCalled();
  });

  it('refuses a payment that advanced, changed provider or disappeared during the claim', async () => {
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 0 } as never);
    for (const current of [
      { ...row, status: 'CONFIRMED' },
      { ...row, provider: 'razorpay' },
      null,
    ]) {
      vi.mocked(prisma.payment.findUnique).mockResolvedValueOnce(current as never);
      await expect(linkYoupiCheckout(ID, SESSION)).rejects.toMatchObject({
        details: { code: 'YOUPI_SESSION_CONFLICT' },
      });
    }
  });

  it('propagates a database outage rather than handing out an unbound checkout URL', async () => {
    vi.mocked(prisma.payment.updateMany).mockRejectedValue(new Error('DB unavailable'));
    await expect(linkYoupiCheckout(ID, SESSION)).rejects.toThrow('DB unavailable');
  });

  it('rejects invalid provider session identifiers without a database write', async () => {
    for (const session of ['', 'bad/slash', 'a'.repeat(129)]) {
      await expect(linkYoupiCheckout(ID, session)).rejects.toMatchObject({
        details: { code: 'YOUPI_SESSION_INVALID' },
      });
    }
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });
});
