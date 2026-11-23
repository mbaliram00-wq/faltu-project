/**
 * Real PostgreSQL proof of monotonic confirmed-payment synchronization.
 * Uses only the guarded disposable integration database, never live PSP.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { assertIsolatedTestDatabase } from '../../../../scripts/test-db-guard.js';
import { increaseConfirmedAmount } from './repository.js';

function isolated(): void {
  assertIsolatedTestDatabase({
    testUrl: process.env['TEST_DATABASE_URL'],
    devUrl: process.env['DEV_DATABASE_URL'],
    nodeEnv: process.env['NODE_ENV'],
  });
}

async function withPayment(test: (id: string) => Promise<void>): Promise<void> {
  isolated();
  const userId = randomUUID();
  const storeId = randomUUID();
  const orderId = randomUUID();
  let paymentId: string | undefined;
  try {
    await prisma.user.create({ data: { id: userId, role: 'buyer' } });
    await prisma.store.create({ data: { id: storeId, name: 'payment-cas-fixture' } });
    await prisma.order.create({ data: {
      id: orderId, buyerId: userId, storeId, totalPaisa: 10_000,
    } });
    const payment = await prisma.payment.create({
      data: {
        orderId, userId, provider: 'mock', status: 'CONFIRMED', amountPaisa: 4_500,
      },
    });
    paymentId = payment.id;
    await test(paymentId);
  } finally {
    if (paymentId) await prisma.payment.deleteMany({ where: { id: paymentId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.store.deleteMany({ where: { id: storeId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  }
}

describe('confirmed payment amount CAS (disposable PostgreSQL)', () => {
  it('concurrent smaller and larger targets cannot finish with the smaller amount', async () => {
    await withPayment(async (paymentId) => {
      const outcomes = await Promise.allSettled([
        increaseConfirmedAmount(paymentId, 9_000),
        increaseConfirmedAmount(paymentId, 11_000),
      ]);
      expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);
      expect((await prisma.payment.findUnique({ where: { id: paymentId } }))?.amountPaisa)
        .toBe(11_000);

      await expect(increaseConfirmedAmount(paymentId, 9_000))
        .rejects.toMatchObject({ details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' } });
      expect((await prisma.payment.findUnique({ where: { id: paymentId } }))?.amountPaisa)
        .toBe(11_000);
    });
  });

  it('will not inflate a captured payment after the gateway provider changes', async () => {
    await withPayment(async (paymentId) => {
      // Simulate an existing transaction being reclassified as a real PSP
      // charge while a stale worker still holds a mock-payment snapshot.
      await prisma.payment.update({
        where: { id: paymentId },
        data: { provider: 'razorpay', gatewayTxId: 'historical-charge-' + paymentId },
      });
      await expect(increaseConfirmedAmount(paymentId, 9_000))
        .rejects.toMatchObject({ details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' } });
      expect(await prisma.payment.findUnique({ where: { id: paymentId } }))
        .toMatchObject({ provider: 'razorpay', amountPaisa: 4_500 });
    });
  });

  it('will not rewrite a payment that has become refunded', async () => {
    await withPayment(async (paymentId) => {
      await prisma.payment.update({
        where: { id: paymentId },
        data: { status: 'REFUNDED' },
      });
      await expect(increaseConfirmedAmount(paymentId, 9_000))
        .rejects.toMatchObject({ details: { code: 'PAYMENT_AMOUNT_SYNC_CONFLICT' } });
      expect(await prisma.payment.findUnique({ where: { id: paymentId } }))
        .toMatchObject({ status: 'REFUNDED', amountPaisa: 4_500 });
    });
  });
});
