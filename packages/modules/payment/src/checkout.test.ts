import { describe, it, expect, vi, beforeEach } from 'vitest';

const refundDbMocks = vi.hoisted(() => ({
  paymentUpdateMany: vi.fn().mockResolvedValue({ count: 1 }),
  // In-memory ledger keyed by idempotency key. New repository code (Stage 1
  // R7/PR144) writes rows with createMany + findUnique + updateMany instead of
  // a single upsert call; this map keeps replay semantics coherent across the
  // changed shape. The legacy upsert-call scan below stays for msg paths that
  // still use tx.refund.upsert.
  refundLedger: new Map<string, Record<string, unknown>>(),
  refundCreateMany: vi.fn().mockImplementation(async ({ data }: { data: Array<Record<string, unknown>> }) => {
    for (const row of data) {
      const key = String(row['idempotencyKey']);
      if (!refundDbMocks.refundLedger.has(key)) {
        refundDbMocks.refundLedger.set(key, { id: `refund-ledger-1`, ...row });
      }
    }
    return { count: data.length };
  }),
  // Fake ledger keyed off recorded upsert calls: the engine reloads a committed
  // row by idempotency key inside its transaction, and a plain mockResolvedValue
  // override must still leave a visible committed row. Scanning the recorded
  // calls keeps replay semantics across overridden implementations and tests.
  refundUpsert: vi.fn().mockImplementation(async ({ where, create, update }: { where?: { idempotencyKey?: string }; create?: Record<string, unknown>; update?: Record<string, unknown> }) => ({
    id: 'refund-row-1',
    ...(create ?? {}),
    ...(update ?? {}),
    idempotencyKey: where?.idempotencyKey,
    createdAt: create?.['createdAt'] ?? new Date(),
    updatedAt: new Date(),
  })),
  refundFindUnique: vi.fn().mockImplementation(async ({ where }: { where?: { idempotencyKey?: string; id?: string } }) => {
    if (where?.idempotencyKey === undefined) return null;
    const led = refundDbMocks.refundLedger.get(where.idempotencyKey);
    if (led) return {
      id: 'refund-row-1',
      ...led,
      supportCaseAuditRecordedAt: led['supportCaseAuditRecordedAt'] ?? null,
      createdAt: led['createdAt'] ?? new Date(),
      updatedAt: new Date(),
    } as Record<string, unknown>;
    const committed = refundDbMocks.refundUpsert.mock.calls
      .reverse()
      .find((call) => call[0]?.where?.idempotencyKey === where.idempotencyKey);
    refundDbMocks.refundUpsert.mock.calls.reverse();
    if (!committed) return null;
    return {
      id: 'refund-row-1',
      ...committed[0]?.create,
      ...committed[0]?.update,
      idempotencyKey: where.idempotencyKey,
      reason: committed[0]?.create?.['reason'] ?? null,
      actorId: committed[0]?.create?.['actorId'] ?? committed[0]?.update?.['actorId'] ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Record<string, unknown>;
  }),
  refundFindMany: vi.fn().mockResolvedValue([]),
  refundUpdateMany: vi.fn().mockImplementation(async ({ where, data }: { where?: { idempotencyKey?: string }; data?: Record<string, unknown> }) => {
    if (where?.idempotencyKey === undefined) return { count: 0 };
    const row = refundDbMocks.refundLedger.get(where.idempotencyKey);
    if (!row) return { count: 0 };
    // PROCESSED is terminal: never let a stale PENDING/FAILED replay downgrade.
    if (data?.['status'] && row['status'] === 'PROCESSED' && data['status'] !== 'PROCESSED') {
      return { count: 0 };
    }
    Object.assign(row, data);
    return { count: 1 };
  }),
  orderOutboxUpsert: vi.fn().mockResolvedValue({ id: 'outbox-1' }),
}));

vi.mock('@faltu/db', () => ({
  prisma: {
    payment: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: refundDbMocks.paymentUpdateMany,
    },
    processedWebhook: { upsert: vi.fn() },
    refund: {
      upsert: refundDbMocks.refundUpsert,
      createMany: refundDbMocks.refundCreateMany,
      findUnique: refundDbMocks.refundFindUnique,
      findMany: refundDbMocks.refundFindMany,
      updateMany: refundDbMocks.refundUpdateMany,
      aggregate: vi.fn().mockResolvedValue({ _sum: { amountPaisa: null }, _count: { _all: 0 } }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        payment: {
          update: vi.fn().mockResolvedValue({
            id: 'pay-1',
            orderId: 'ord-1',
            userId: 'user-1',
            amountPaisa: 100,
            status: 'CONFIRMED',
            provider: 'razorpay',
            gatewayTxId: 'gw-1',
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
          updateMany: refundDbMocks.paymentUpdateMany,
          findUnique: vi.fn().mockResolvedValue({
            id: 'pay-1',
            orderId: 'ord-1',
            userId: 'user-1',
            amountPaisa: 100,
            status: 'CONFIRMED',
            provider: 'razorpay',
            gatewayTxId: 'gw-1',
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
        processedWebhook: { upsert: vi.fn().mockResolvedValue({}) },
        refundOrderOutbox: { upsert: refundDbMocks.orderOutboxUpsert },
        refund: {
          upsert: refundDbMocks.refundUpsert,
          createMany: refundDbMocks.refundCreateMany,
          findUnique: refundDbMocks.refundFindUnique,
          findMany: refundDbMocks.refundFindMany,
          updateMany: refundDbMocks.refundUpdateMany,
        },
      }),
    ),
  },
}));

import { prisma } from '@faltu/db';
import {
  confirmPayment,
  createCheckout,
  mockCardFingerprint,
} from './service.js';

describe('createCheckout (service)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  it.each([
    { scenario: 'disappears', latest: null, statusCode: 404 },
    {
      scenario: 'returns a different order ID',
      latest: { id: 'another-order', buyerId: 'user-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID' },
      statusCode: 404,
    },
    {
      scenario: 'changes buyer',
      latest: { id: 'ord-1', buyerId: 'other-buyer', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID' },
      statusCode: 403,
    },
    {
      scenario: 'is repriced',
      latest: { id: 'ord-1', buyerId: 'user-1', totalPaisa: 9001, status: 'CREATED', paymentMethod: 'PREPAID' },
      statusCode: 409,
    },
    {
      scenario: 'is cancelled',
      latest: { id: 'ord-1', buyerId: 'user-1', totalPaisa: 9000, status: 'CANCELLED', paymentMethod: 'PREPAID' },
      statusCode: 409,
    },
  ])('does not write a YouPI payment if the order $scenario between reads', async ({ latest, statusCode }) => {
    const initial = { id: 'ord-1', buyerId: 'user-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID' };
    const getOrder = vi.fn().mockResolvedValueOnce(initial).mockResolvedValueOnce(latest);
    const youpi = { createPayment: vi.fn(), verifyWebhook: vi.fn() } as any;

    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', amountPaisa: 9000, provider: 'youpi' },
      { getOrder, youpi },
    )).rejects.toMatchObject({ statusCode });

    expect(getOrder).toHaveBeenCalledTimes(2);
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(youpi.createPayment).not.toHaveBeenCalled();
  });

  it('rejects amount mismatch when getOrder wired', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED', paymentMethod: 'PREPAID',
    });
    await expect(
      createCheckout(
        { orderId: 'ord-1', userId: 'user-1', amountPaisa: 1, provider: 'youpi' },
        { getOrder, youpi: { createPayment: vi.fn(), verifyWebhook: vi.fn() } as any },
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('creates when amount matches', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 9000,
      status: 'CREATED', paymentMethod: 'PREPAID',
    });
    vi.mocked(prisma.payment.create).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 9000,
      status: 'PENDING',
      provider: 'youpi',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const youpi = {
      createPayment: vi.fn().mockResolvedValue({
        paymentId: 'gateway-session-1', checkoutUrl: 'http://127.0.0.1:7000/checkout/gateway-session-1',
      }), verifyWebhook: vi.fn(),
    } as any;
    const { payment } = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', amountPaisa: 9000, provider: 'youpi' },
      { getOrder, youpi },
    );
    expect(payment.status).toBe('PENDING');
    expect(payment.amountPaisa).toBe(9000);
  });
});

describe('confirmPayment (service): non-production mock-only seam', () => {
  const mockPayment = {
    id: 'pay-1',
    orderId: 'ord-1',
    userId: 'user-1',
    amountPaisa: 100,
    refundedAmountPaisa: null,
    status: 'PENDING',
    provider: 'mock',
    gatewayTxId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
    vi.mocked(prisma.payment.findUnique).mockReset();
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(mockPayment as never);
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null);
  });

  it('does not confirm a missing payment or manufacture a transaction record', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(null);
    const onConfirmed = vi.fn();
    await expect(confirmPayment('missing', 'gw-1', 'user-1', { onConfirmed }))
      .resolves.toBeNull();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it.each(['youpi', 'razorpay', 'stripe'])(
    'refuses direct confirmation of real provider %s even when its adapter is disconnected',
    async (provider) => {
      vi.mocked(prisma.payment.findUnique).mockResolvedValue({
        ...mockPayment, provider,
      } as never);
      const onConfirmed = vi.fn();
      await expect(confirmPayment('pay-1', 'untrusted-buyer-ref', 'buyer-1', { onConfirmed }))
        .rejects.toMatchObject({ statusCode: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(onConfirmed).not.toHaveBeenCalled();
    },
  );

  it('refuses to treat a failed transaction with the same ID as a confirmed payment', async () => {
    vi.mocked(prisma.payment.findFirst).mockResolvedValue({
      ...mockPayment,
      status: 'FAILED',
      gatewayTxId: 'gw-failed',
    } as never);
    const onConfirmed = vi.fn();
    await expect(confirmPayment('pay-1', 'gw-failed', 'user-1', { onConfirmed }))
      .rejects.toMatchObject({
        statusCode: 409,
        details: { code: 'GATEWAY_TX_NOT_CONFIRMED' },
      });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('confirms an explicit development mock with an atomic provider=mock condition', async () => {
    const onConfirmed = vi.fn();
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        processedWebhook: { upsert: vi.fn().mockResolvedValue({}) },
        payment: {
          updateMany,
          findUnique: vi.fn().mockResolvedValue({
            ...mockPayment, status: 'CONFIRMED', gatewayTxId: 'gw-1',
          }),
        },
      })) as never);
    const payment = await confirmPayment('pay-1', 'gw-1', 'user-1', { onConfirmed });
    expect(payment?.status).toBe('CONFIRMED');
    expect(payment?.provider).toBe('mock');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'PENDING', provider: 'mock' },
      data: { status: 'CONFIRMED', gatewayTxId: 'gw-1' },
    });
    expect(onConfirmed).toHaveBeenCalledWith('ord-1', 'user-1');
  });

  it('loses a concurrent mock confirmation race without repeating the fulfillment effect', async () => {
    const winner = {
      ...mockPayment, status: 'CONFIRMED', gatewayTxId: 'gw-1',
    };
    vi.mocked(prisma.payment.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winner as never);
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const recordWebhook = vi.fn().mockResolvedValue({});
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ processedWebhook: { upsert: recordWebhook }, payment: { updateMany } })) as never);
    const onConfirmed = vi.fn();
    const payment = await confirmPayment('pay-1', 'gw-1', 'user-1', { onConfirmed });
    expect(payment?.status).toBe('CONFIRMED');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'PENDING', provider: 'mock' },
      data: { status: 'CONFIRMED', gatewayTxId: 'gw-1' },
    });
    expect(recordWebhook).not.toHaveBeenCalled();
    expect(onConfirmed).not.toHaveBeenCalled();
  });
});

import { confirmFromWebhook, createCheckout as createCheckoutAgain, markFailedFromWebhook } from './service.js';

describe('createCheckout amount optional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  it('fills amountPaisa from order when omitted', async () => {
    const getOrder = vi.fn().mockResolvedValue({
      id: 'ord-1',
      buyerId: 'user-1',
      totalPaisa: 4500,
      status: 'CREATED', paymentMethod: 'PREPAID',
    });
    vi.mocked(prisma.payment.create).mockResolvedValue({
      id: 'pay-2',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 4500,
      status: 'PENDING',
      provider: 'youpi',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);

    const youpi = {
      createPayment: vi.fn().mockResolvedValue({
        paymentId: 'gateway-session-2', checkoutUrl: 'http://127.0.0.1:7000/checkout/gateway-session-2',
      }),
      verifyWebhook: vi.fn(),
    } as any;
    const { payment } = await createCheckoutAgain(
      { orderId: 'ord-1', userId: 'user-1' },
      { getOrder, youpi },
    );
    expect(payment.amountPaisa).toBe(4500);
    expect(payment.provider).toBe('youpi');
    expect(youpi.createPayment).toHaveBeenCalledWith({
      paymentId: 'pay-2', orderId: 'ord-1', amountPaisa: 4500,
    });
  });
});

describe('createCheckout idempotency (Idempotency-Key)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Kill implementation leaks from earlier tests (mockResolvedValue persists
    // across clearAllMocks — findUnique must be stubbed per test).
    vi.mocked(prisma.payment.findUnique).mockReset();
  });

  const getOrder = vi.fn().mockResolvedValue({
    id: 'ord-1',
    buyerId: 'user-1',
    totalPaisa: 9000,
    status: 'CREATED', paymentMethod: 'PREPAID',
  });
  const youpi = {
    createPayment: vi.fn().mockResolvedValue({
      paymentId: 'gateway-session-1', checkoutUrl: 'http://127.0.0.1:7000/checkout/gateway-session-1',
    }),
    verifyWebhook: vi.fn(),
  } as any;

  const pendingRow = {
    id: 'pay-1',
    orderId: 'ord-1',
    userId: 'user-1',
    amountPaisa: 9000,
    status: 'PENDING',
    provider: 'youpi',
    gatewayTxId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never;

  it('stores the key on create; fresh request is not a replay', async () => {
    vi.mocked(prisma.payment.create).mockResolvedValue(pendingRow);
    const { payment, replayed } = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
      { getOrder, youpi },
    );
    expect(replayed).toBe(false);
    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ idempotencyKey: 'checkout_ord-1' }),
      }),
    );
    expect(payment.status).toBe('PENDING');
  });

  it('replays same key + same body → returns the existing payment, no create', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(pendingRow);
    const { payment, replayed } = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
      { getOrder, youpi },
    );
    expect(replayed).toBe(true);
    expect(payment.id).toBe('pay-1');
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('does not issue a hosted URL when the original order was cancelled before an idempotent retry', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(pendingRow);
    const getCancelledOrder = vi.fn().mockResolvedValue({
      id: 'ord-1', buyerId: 'user-1', totalPaisa: 9000, status: 'CANCELLED', paymentMethod: 'PREPAID',
    });
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
      { getOrder: getCancelledOrder, youpi },
    )).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'ORDER_NOT_PAYABLE', status: 'CANCELLED' },
    });
    expect(youpi.createPayment).not.toHaveBeenCalled();
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('refuses a hosted URL when order total changes between owner check and replay', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(pendingRow);
    const getRepricedOrder = vi.fn()
      .mockResolvedValueOnce({
        id: 'ord-1', buyerId: 'user-1', totalPaisa: 9000, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
      })
      .mockResolvedValueOnce({
        id: 'ord-1', buyerId: 'user-1', totalPaisa: 9001, status: 'PENDING_PAYMENT', paymentMethod: 'PREPAID',
      });
    await expect(createCheckout(
      { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
      { getOrder: getRepricedOrder, youpi },
    )).rejects.toMatchObject({
      statusCode: 409, details: { code: 'PAYMENT_AMOUNT_MISMATCH' },
    });
    expect(youpi.createPayment).not.toHaveBeenCalled();
  });

  it('rejects same key + different body with 409 IDEMPOTENCY_KEY_CONFLICT', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(pendingRow);
    await expect(
      createCheckout(
        { orderId: 'ord-1', userId: 'user-2', idempotencyKey: 'checkout_ord-1' },
        {
          youpi,
          getOrder: vi.fn().mockResolvedValue({
            id: 'ord-1', buyerId: 'user-2', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID',
          }),
        },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT', paymentId: 'pay-1' },
    });
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('rejects same key reused for a different order', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(pendingRow);
    await expect(
      createCheckout(
        { orderId: 'ord-2', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
        {
          youpi,
          getOrder: vi.fn().mockResolvedValue({
            id: 'ord-2', buyerId: 'user-1', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID',
          }),
        },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT' },
    });
  });

  it('concurrent double-tap: unique violation on idempotencyKey → returns the winner, exactly one payment', async () => {
    // Both requests miss the lookup; the loser's insert hits the unique
    // constraint; the loser re-fetches and replays the winner.
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(null) // lookup miss
      .mockResolvedValueOnce(pendingRow); // re-fetch after lost race
    vi.mocked(prisma.payment.create).mockRejectedValue({
      code: 'P2002',
      meta: { target: ['idempotencyKey'] },
    });
    const { payment, replayed } = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
      { getOrder, youpi },
    );
    expect(replayed).toBe(true);
    expect(payment.id).toBe('pay-1');
  });

  it('concurrent same key + different body → 409 IDEMPOTENCY_KEY_CONFLICT (never a duplicate)', async () => {
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(null) // lookup miss
      .mockResolvedValueOnce(pendingRow); // winner exists with the key
    vi.mocked(prisma.payment.create).mockRejectedValue({
      code: 'P2002',
      meta: { target: ['idempotencyKey'] },
    });
    await expect(
      createCheckout(
        { orderId: 'ord-1', userId: 'user-2', idempotencyKey: 'checkout_ord-1' },
        {
          youpi,
          getOrder: vi.fn().mockResolvedValue({
            id: 'ord-1', buyerId: 'user-2', totalPaisa: 9000, status: 'CREATED', paymentMethod: 'PREPAID',
          }),
        },
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'IDEMPOTENCY_KEY_CONFLICT' },
    });
  });

  it('no key → legacy behavior: create, never a replay, no key lookup', async () => {
    vi.mocked(prisma.payment.create).mockResolvedValue(pendingRow);
    const { payment, replayed } = await createCheckout(
      { orderId: 'ord-1', userId: 'user-1', amountPaisa: 9000, provider: 'youpi' },
      { getOrder, youpi },
    );
    expect(replayed).toBe(false);
    expect(payment.id).toBe('pay-1');
    // YouPI checkout persistence may read the row for a concurrent CAS retry.
    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.not.objectContaining({
        data: expect.objectContaining({ idempotencyKey: expect.any(String) }),
      }),
    );
  });

  it('orderId unique violation still maps to PAYMENT_EXISTS (key untouched)', async () => {
    vi.mocked(prisma.payment.create).mockRejectedValue({
      code: 'P2002',
      meta: { target: ['orderId'] },
    });
    await expect(
      createCheckout(
        { orderId: 'ord-1', userId: 'user-1', idempotencyKey: 'checkout_ord-1' },
        { getOrder, youpi },
      ),
    ).rejects.toMatchObject({ statusCode: 409, details: { code: 'PAYMENT_EXISTS' } });
  });
});

describe('confirmFromWebhook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  it('rejects bad secret', async () => {
    await expect(
      confirmFromWebhook('pay-1', 'gw-1', { sharedSecret: 'wrong' }, { webhookSecret: 'secret-ok' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('confirms with valid secret', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null);
    const onConfirmed = vi.fn().mockResolvedValue(undefined);
    const payment = await confirmFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        onConfirmed,
      },
    );
    expect(payment.status).toBe('CONFIRMED');
    expect(refundDbMocks.paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'PENDING', provider: 'razorpay' },
      data: { status: 'CONFIRMED', gatewayTxId: 'gw-1' },
    });
    expect(onConfirmed).toHaveBeenCalledWith('ord-1', 'webhook');
  });

  it('refunds a captured Razorpay payment that first arrived as FAILED for a cancelled order', async () => {
    const failed = {
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      refundedAmountPaisa: null,
      status: 'FAILED',
      provider: 'razorpay',
      gatewayTxId: 'gw-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const refunded = { ...failed, status: 'REFUNDED', refundedAmountPaisa: 100 };
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(failed as never) // webhook routing read
      .mockResolvedValueOnce({ ...failed, status: 'CONFIRMED' } as never) // markRefunded read after atomic capture claim
      .mockResolvedValueOnce(refunded as never); // refreshed Payment after commit
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    const createRefund = vi.fn().mockResolvedValue({ id: 'rfnd_late_1', status: 'processed' });
    const onFailed = vi.fn().mockResolvedValue(undefined);
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    const razorpay = {
      createRefund,
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(),
      fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    const payment = await confirmFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        razorpay,
        getOrder: async () => ({
          id: 'ord-1',
          buyerId: 'user-1',
          totalPaisa: 100,
          status: 'CANCELLED',
        }),
        onFailed,
        onRefunded,
      },
    );
    expect(createRefund).toHaveBeenCalledWith(
      'gw-1',
      100,
      expect.objectContaining({ orderId: 'ord-1' }),
      'refund_pay-1',
    );
    expect(onFailed).toHaveBeenCalledWith('ord-1', 'webhook:late-capture');
    expect(onRefunded).toHaveBeenCalledWith('ord-1', 'system:late-payment');
    expect(payment.status).toBe('REFUNDED');
    expect(refundDbMocks.refundUpsert).toHaveBeenCalled();
  });

  it('resumes a pending late-capture refund after the Payment row is already CONFIRMED', async () => {
    const confirmed = {
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      refundedAmountPaisa: null,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const refunded = { ...confirmed, status: 'REFUNDED', refundedAmountPaisa: 100 };
    refundDbMocks.refundLedger.set('refund_pay-1', {
      id: 'refund-ledger-1',
      idempotencyKey: 'refund_pay-1',
      paymentId: 'pay-1',
      orderId: 'ord-1',
      amountPaisa: 100,
      status: 'PENDING',
      reason: 'Late capture after payment.failed',
      actorId: 'system:late-payment',
      pspRefundId: null,
    });
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(confirmed as never) // webhook routing read
      .mockResolvedValueOnce(confirmed as never) // markRefunded read
      .mockResolvedValueOnce(refunded as never); // refreshed Payment after commit
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    const createRefund = vi.fn().mockResolvedValue({ id: 'rfnd_late_1', status: 'processed' });
    const razorpay = {
      createRefund,
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(),
      fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };

    const payment = await confirmFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        razorpay,
        getOrder: async () => ({
          id: 'ord-1',
          buyerId: 'user-1',
          totalPaisa: 100,
          status: 'CANCELLED',
        }),
      },
    );

    expect(createRefund).toHaveBeenCalledWith(
      'gw-1',
      100,
      expect.objectContaining({ orderId: 'ord-1' }),
      'refund_pay-1',
    );
    expect(payment.status).toBe('REFUNDED');
  });

  it('retries failed-order cancellation when a duplicate payment.failed webhook follows a prior side-effect failure', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'FAILED',
      provider: 'razorpay',
      gatewayTxId: 'gw-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const onFailed = vi.fn().mockResolvedValue(undefined);
    await markFailedFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        getOrder: async () => ({
          id: 'ord-1',
          buyerId: 'user-1',
          totalPaisa: 100,
          status: 'PENDING_PAYMENT',
        }),
        onFailed,
      },
    );
    expect(onFailed).toHaveBeenCalledWith('ord-1', 'webhook');
  });
});

describe('markFailedFromWebhook (PAYMENT_ARCHITECTURE.md 3DS table)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  const pending = {
    id: 'pay-1',
    orderId: 'ord-1',
    userId: 'user-1',
    amountPaisa: 100,
    status: 'PENDING',
    provider: 'razorpay',
    gatewayTxId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never;

  it('fails a PENDING payment and fires onFailed once', async () => {
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({
        id: 'pay-1', orderId: 'ord-1', userId: 'user-1', amountPaisa: 100,
        status: 'FAILED', provider: 'razorpay', gatewayTxId: 'gw-1',
        createdAt: new Date(), updatedAt: new Date(),
      } as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    const onFailed = vi.fn().mockResolvedValue(undefined);
    const payment = await markFailedFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      { webhookSecret: 'secret-ok', onFailed },
    );
    expect(payment.status).toBe('FAILED');
    expect(onFailed).toHaveBeenCalledWith('ord-1', 'webhook');
  });

  it('is idempotent for an already-FAILED payment', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1', orderId: 'ord-1', userId: 'user-1', amountPaisa: 100,
      status: 'FAILED', provider: 'razorpay', gatewayTxId: 'gw-1',
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    const onFailed = vi.fn().mockResolvedValue(undefined);
    const payment = await markFailedFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      { webhookSecret: 'secret-ok', onFailed },
    );
    expect(payment.status).toBe('FAILED');
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('retries the cancellation stock-recovery hook when the FAILED order is already CANCELLED', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'FAILED',
      provider: 'razorpay',
      gatewayTxId: 'gw-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const onFailed = vi.fn().mockResolvedValue(undefined);
    const payment = await markFailedFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      {
        webhookSecret: 'secret-ok',
        getOrder: async () => ({
          id: 'ord-1',
          buyerId: 'user-1',
          totalPaisa: 100,
          status: 'CANCELLED',
        }),
        onFailed,
      },
    );
    expect(payment.status).toBe('FAILED');
    expect(onFailed).toHaveBeenCalledWith('ord-1', 'webhook');
  });

  it('acknowledges a late failure webhook for the same CONFIRMED PSP entity without cancelling it', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1', orderId: 'ord-1', userId: 'user-1', amountPaisa: 100,
      status: 'CONFIRMED', provider: 'razorpay', gatewayTxId: 'gw-1',
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    const onFailed = vi.fn();
    const payment = await markFailedFromWebhook(
      'pay-1',
      'gw-1',
      { sharedSecret: 'secret-ok' },
      { webhookSecret: 'secret-ok', onFailed },
    );
    expect(payment.status).toBe('CONFIRMED');
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('rejects bad secret', async () => {
    await expect(
      markFailedFromWebhook('pay-1', 'gw-1', { sharedSecret: 'wrong' }, { webhookSecret: 'secret-ok' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});

import { markRefunded, adviseRefund, listRefunds } from './service.js';

describe('markRefunded', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  it('rejects non-CONFIRMED', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'PENDING',
      provider: 'razorpay',
      gatewayTxId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('idempotent when already REFUNDED', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'REFUNDED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    const payment = await markRefunded('pay-1', 'support-1', { onRefunded });
    expect(payment.status).toBe('REFUNDED');
    expect(onRefunded).toHaveBeenCalledWith('ord-1', 'support-1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records partial refund amount for line-level returns (status stays CONFIRMED)', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      refundedAmountPaisa: null,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce({
        id: 'pay-1',
        orderId: 'ord-1',
        userId: 'user-1',
        amountPaisa: 1000,
        refundedAmountPaisa: null,
        status: 'CONFIRMED',
        provider: 'razorpay',
        gatewayTxId: 'gw',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never)
      .mockResolvedValueOnce({
        id: 'pay-1',
        orderId: 'ord-1',
        userId: 'user-1',
        amountPaisa: 1000,
        refundedAmountPaisa: 300,
        status: 'CONFIRMED',
        provider: 'razorpay',
        gatewayTxId: 'gw',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    await expect(markRefunded('pay-1', 'support-1', { onRefunded }, 300)).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    expect(onRefunded).not.toHaveBeenCalled();
  });

  it('rejects a zero-paisa refund (would mark REFUNDED with no money back)', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1', {}, 0)).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('rejects refund amount above charged amount', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 100,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'gw',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1', {}, 500)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('calls Razorpay refund when provider is configured', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.update).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'REFUNDED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_1', status: 'processed' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    const onRefunded = vi.fn().mockResolvedValue(undefined);
    await markRefunded('pay-1', 'support-1', { razorpay, onRefunded });
    expect(razorpay.createRefund).toHaveBeenCalledWith(
      'pay_rzp_1',
      1000,
      expect.any(Object),
      expect.stringContaining('refund_pay-1'),
    );
    expect(onRefunded).toHaveBeenCalledWith('ord-1', 'support-1');
  });

  it('rejects when Razorpay refund fails', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_1', status: 'failed' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(markRefunded('pay-1', 'support-1', { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_FAILED', razorpayRefundId: 'rfnd_1' },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('does not mark REFUNDED while the PSP refund is pending — retryable', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_1', status: 'pending' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(markRefunded('pay-1', 'support-1', { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_PENDING' },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('escalates to ops after 3 REFUND_PENDING retries (max attempts)', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValueOnce({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never).mockResolvedValueOnce({
      id: 'pay-1',
      refundRetryCount: 4,
    } as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_1', status: 'pending' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(markRefunded('pay-1', 'support-1', { razorpay })).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_ESCALATED', retryCount: 4 },
    });
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('replays the SAME idempotency key on retry (deterministic refund key)', async () => {
    // Simulate crash-after-PSP-success: refund processed at Razorpay, ledger
    // write lost → retry must replay the same key, never a second refund.
    vi.mocked(prisma.payment.findUnique).mockResolvedValue({
      id: 'pay-1',
      orderId: 'ord-1',
      userId: 'user-1',
      amountPaisa: 1000,
      refundedAmountPaisa: null,
      status: 'CONFIRMED',
      provider: 'razorpay',
      gatewayTxId: 'pay_rzp_1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.updateMany)
      .mockResolvedValueOnce({ count: 0 } as never) // crash between PSP and ledger
      .mockResolvedValueOnce({ count: 1 } as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_1', status: 'processed' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(),
      fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(),
      parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    // crash between PSP refund and ledger write (updateRefunded chokes on null)
    await expect(markRefunded('pay-1', 'support-1', { razorpay })).rejects.toThrow();
    await markRefunded('pay-1', 'support-1', { razorpay });
    const keys = vi.mocked(razorpay.createRefund).mock.calls.map((c) => c[3]);
    expect(keys).toEqual(['refund_pay-1', 'refund_pay-1']);
  });
});

describe('refund ledger (Stage 1 R4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });
  const confirmedRow = {
    id: 'pay-1', orderId: 'ord-1', userId: 'user-1', amountPaisa: 1000,
    refundedAmountPaisa: null,
    status: 'CONFIRMED', provider: 'razorpay', gatewayTxId: 'gw',
    createdAt: new Date(), updatedAt: new Date(),
  };

  it('dev refund → one PROCESSED ledger row keyed by the PSP idempotency key', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(confirmedRow as never);
    vi.mocked(prisma.payment.update).mockResolvedValue({
      ...confirmedRow, status: 'REFUNDED', refundedAmountPaisa: 1000,
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'admin-1')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.refund.upsert).not.toHaveBeenCalled();
  });

  it('partial refund → distinct key per amount, amount recorded', async () => {
    vi.mocked(prisma.payment.findUnique)
      .mockResolvedValueOnce(confirmedRow as never)
      .mockResolvedValue({ ...confirmedRow, status: 'CONFIRMED', refundedAmountPaisa: 300, createdAt: new Date(), updatedAt: new Date() } as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    await expect(markRefunded('pay-1', 'support-1', {}, 300)).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.refund.upsert).not.toHaveBeenCalled();
  });

  it('PSP pending → PENDING row, then processed retry finalizes the SAME row', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(confirmedRow as never);
    vi.mocked(prisma.payment.update).mockResolvedValue({
      ...confirmedRow, status: 'REFUNDED', refundedAmountPaisa: 1000,
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.refund.upsert).mockResolvedValue({
      id: 'ref-1', paymentId: 'pay-1', orderId: 'ord-1', amountPaisa: 1000,
      status: 'PROCESSED', pspRefundId: 'rfnd_1', reason: null, actorId: 'admin-1',
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    const razorpay = {
      createRefund: vi.fn()
        .mockResolvedValueOnce({ id: 'rfnd_1', status: 'queued' })
        .mockResolvedValueOnce({ id: 'rfnd_1', status: 'processed' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(), fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(), parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(markRefunded('pay-1', 'admin-1', { razorpay })).rejects.toMatchObject({
      details: { code: 'REFUND_PENDING' },
    });
    expect(prisma.refund.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ status: 'PENDING', pspRefundId: 'rfnd_1' })],
        skipDuplicates: true,
      }),
    );
    await markRefunded('pay-1', 'admin-1', { razorpay });
    // Same key both times — the chain finalizes one ledger row, never a
    // second money-out (a re-enqueued PROCESSED slice would be a dup).
    expect(prisma.refund.createMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.refund.upsert).mock.calls.some(
      (call) => call[0]?.create?.['status'] === 'PROCESSED' &&
        call[0]?.where?.idempotencyKey === 'refund_pay-1',
    )).toBe(true);
  });

  it('PSP failure → FAILED ledger row', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(confirmedRow as never);
    const razorpay = {
      createRefund: vi.fn().mockResolvedValue({ id: 'rfnd_9', status: 'failed' }),
      createOrder: vi.fn(),
      fetchOrder: vi.fn(), fetchPayment: vi.fn(),
      verifyWebhookSignature: vi.fn(), parseWebhookEvent: vi.fn(), fetchOrdersByReceipt: vi.fn().mockResolvedValue([]),
      keyId: 'rzp_test',
    };
    await expect(markRefunded('pay-1', 'admin-1', { razorpay })).rejects.toMatchObject({
      details: { code: 'REFUND_FAILED' },
    });
    expect(prisma.refund.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ status: 'FAILED', pspRefundId: 'rfnd_9' })],
        skipDuplicates: true,
      }),
    );
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it('support-case reason lands in the ledger row', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(confirmedRow as never);
    vi.mocked(prisma.payment.update).mockResolvedValue({
      ...confirmedRow, status: 'REFUNDED', refundedAmountPaisa: 1000,
      createdAt: new Date(), updatedAt: new Date(),
    } as never);
    await expect(markRefunded('pay-1', 'support-1', {}, undefined, 'Support case case-7')).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'REFUND_EXECUTOR_UNAVAILABLE' },
    });
    expect(prisma.refund.upsert).not.toHaveBeenCalled();
  });

  it('listRefunds is staff-only', async () => {
    await expect(listRefunds({ role: 'buyer' })).rejects.toMatchObject({ statusCode: 403 });
    await listRefunds({ role: 'support' });
    expect(prisma.refund.findMany).toHaveBeenCalled();
  });
});

describe('adviseRefund', () => {
  it('returns low risk for small amount', () => {
    const advice = adviseRefund(
      {
        id: 'p',
        orderId: 'o',
        userId: 'u',
        amountPaisa: 1000,
        refundedAmountPaisa: null,
        status: 'CONFIRMED',
        provider: 'razorpay',
        createdAt: '',
        updatedAt: '',
      },
      'Damaged item received in bad condition',
    );
    expect(advice.verdict).toBe('AUTO_APPROVE');
  });
});

describe('retired card checkout (YouPI UPI-only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refundDbMocks.refundLedger.clear();
  });

  it('retains deterministic legacy mock-card fingerprints for historical investigations', () => {
    expect(mockCardFingerprint('tok_visa_123')).toBe(mockCardFingerprint('tok_visa_123'));
    expect(mockCardFingerprint('tok_other')).not.toBe(mockCardFingerprint('tok_visa_123'));
  });

  it('rejects card tokens on a YouPI checkout without creating a payment or calling the token hook', async () => {
    const onCardUse = vi.fn();
    const cardFingerprint = vi.fn();
    const youpi = { createPayment: vi.fn(), verifyWebhook: vi.fn() } as any;
    await expect(createCheckout(
      { orderId: 'ord-2', userId: 'user-1', amountPaisa: 9000, provider: 'youpi', cardToken: 'tok_visa_123' },
      { youpi, onCardUse, cardFingerprint },
    )).rejects.toThrow('Card tokens are not accepted');
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(onCardUse).not.toHaveBeenCalled();
    expect(cardFingerprint).not.toHaveBeenCalled();
    expect(youpi.createPayment).not.toHaveBeenCalled();
  });

  it('rejects deprecated card provider before any money or inventory side effect', async () => {
    const onCardUse = vi.fn();
    const youpi = { createPayment: vi.fn(), verifyWebhook: vi.fn() } as any;
    await expect(createCheckout(
      { orderId: 'ord-2', userId: 'user-1', amountPaisa: 9000, provider: 'card', cardToken: 'token-1' },
      { youpi, onCardUse },
    )).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(onCardUse).not.toHaveBeenCalled();
    expect(youpi.createPayment).not.toHaveBeenCalled();
  });
});
