import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '@faltu/db';
import {
  createCase,
  listCases,
  getCase,
  getCaseTimeline,
  replyToCase,
  updateCase,
  withSupportRefundCaseAuthorization,
} from './service.js';
import { canTransitionSupportCase } from './types.js';
import { createCaseSchema } from './validators.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    supportCase: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    supportCaseMessage: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    refund: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

const deps = {
  classify: vi.fn(async () => ({ intent: 'refund' as const })),
  canAccessOrder: vi.fn(async () => true),
};

const caseRow = {
  id: 'c1',
  buyerId: 'b1',
  orderId: null,
  subject: 'Missing item',
  status: 'OPEN',
  intent: 'other',
  agentId: null,
  createdAt: new Date('2026-10-11T00:00:00Z'),
  updatedAt: new Date('2026-10-11T00:00:00Z'),
  resolvedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  // Default: no unresolved refund rows. The R7 blocking tests override this to
  // return a pending/stale-audit ledger row; without a default, that mock leaks
  // into later updateCase tests and falsely blocks every status change.
  (prisma.refund.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(null);
});

function mockSupportTransaction() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    supportCase: prisma.supportCase,
    supportCaseMessage: prisma.supportCaseMessage,
    refund: prisma.refund,
  };
  (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  );
  return tx;
}

describe('createCase', () => {
  it('classifies the case and creates the initial buyer message', async () => {
    const tx = {
      supportCase: { create: vi.fn(async () => caseRow) },
      supportCaseMessage: { create: vi.fn(async () => ({ id: 'm1' })) },
    };
    (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    );
    const out = await createCase(
      {
        viewer: { role: 'buyer', id: 'b1' },
        buyerId: 'b1',
        subject: 'Missing item',
        message: 'Milk carton missing',
      },
      deps,
    );
    expect(deps.classify).toHaveBeenCalledWith('Missing item Milk carton missing');
    expect(tx.supportCase.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ buyerId: 'b1', intent: 'refund' }),
    });
    expect(tx.supportCaseMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ authorRole: 'buyer', body: 'Milk carton missing' }),
    });
    expect(out.id).toBe('c1');
  });

  it('falls back to other when classifier throws', async () => {
    const tx = {
      supportCase: { create: vi.fn(async () => caseRow) },
      supportCaseMessage: { create: vi.fn(async () => ({ id: 'm1' })) },
    };
    (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    );
    const boom = { classify: vi.fn(async () => { throw new Error('down'); }) };
    await createCase(
      { viewer: { role: 'buyer', id: 'b1' }, buyerId: 'b1', subject: 'x y', message: 'z w' },
      boom,
    );
    expect(tx.supportCase.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ intent: 'other' }),
    });
  });

  it('creates a rider case with riderId and rider role', async () => {
    const riderRow = { ...caseRow, buyerId: null, riderId: 'r1' };
    const tx = {
      supportCase: { create: vi.fn(async () => riderRow) },
      supportCaseMessage: { create: vi.fn(async () => ({ id: 'm1' })) },
    };
    (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    );
    await createCase(
      {
        viewer: { role: 'rider', id: 'r1' },
        riderId: 'r1',
        subject: 'Late delivery',
        message: 'Order 45 min late',
      },
      deps,
    );
    expect(tx.supportCase.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ riderId: 'r1', buyerId: null }),
    });
    expect(tx.supportCaseMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ authorRole: 'rider', authorId: 'r1' }),
    });
  });

  it('rejects when neither buyerId nor riderId is given', async () => {
    await expect(
      createCase(
        {
          viewer: { role: 'buyer', id: 'b1' },
          subject: 'x y z',
          message: 'hello there',
        },
        deps,
      ),
    ).rejects.toThrow();
  });

  describe('linked order authorization (#427)', () => {
    function mockTransaction() {
      const tx = {
        supportCase: { create: vi.fn(async () => caseRow) },
        supportCaseMessage: { create: vi.fn(async () => ({ id: 'm1' })) },
      };
      (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
        async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
      );
      return tx;
    }

    it('authorizes the buyer before persisting an order-linked case', async () => {
      const tx = mockTransaction();
      const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      await createCase(
        {
          viewer: { role: 'buyer', id: 'b1' },
          buyerId: 'b1',
          subject: 'Missing item',
          message: 'Milk carton missing',
          orderId,
        },
        deps,
      );
      expect(deps.canAccessOrder).toHaveBeenCalledWith(orderId, { role: 'buyer', id: 'b1' });
      expect(tx.supportCase.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ buyerId: 'b1', orderId }),
      });
    });

    it('rejects a case claiming both a buyer and a rider', async () => {
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b1' },
            buyerId: 'b1',
            riderId: 'r1',
            subject: 'Missing item',
            message: 'Milk carton missing',
          },
          deps,
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(deps.canAccessOrder).not.toHaveBeenCalled();
      expect(deps.classify).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('replays an idempotent linked case without creating a duplicate', async () => {
      const tx = mockSupportTransaction();
      (tx.supportCase.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...caseRow,
        id: 'c-existing',
        orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        idempotencyKey: 'key-1',
        idempotencyHash: JSON.stringify({
          subject: 'Missing item',
          message: 'Milk carton missing',
          orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        }),
        messages: [{ id: 'm1', body: 'Milk carton missing', createdAt: new Date() }],
      });
      const out = await createCase(
        {
          viewer: { role: 'buyer', id: 'b1' },
          buyerId: 'b1',
          subject: 'Missing item',
          message: 'Milk carton missing',
          orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          idempotencyKey: 'key-1',
        },
        deps,
      );
      expect(out.id).toBe('c-existing');
      expect(tx.supportCase.create).not.toHaveBeenCalled();
      expect(deps.canAccessOrder).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
        role: 'buyer',
        id: 'b1',
      });
    });

    it('rejects idempotency replay with a changed payload', async () => {
      const tx = mockSupportTransaction();
      (tx.supportCase.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...caseRow,
        id: 'c-existing',
        orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        idempotencyKey: 'key-1',
        idempotencyHash: JSON.stringify({
          subject: 'Different subject',
          message: 'Different message',
          orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        }),
        messages: [],
      });
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b1' },
            buyerId: 'b1',
            subject: 'Missing item',
            message: 'Milk carton missing',
            orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            idempotencyKey: 'key-1',
          },
          deps,
        ),
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(tx.supportCase.create).not.toHaveBeenCalled();
    });

    it('does not replay after linked-order access is revoked', async () => {
      const revoked = { ...deps, canAccessOrder: vi.fn(async () => false) };
      await expect(
        createCase(
          {
            viewer: { role: 'rider', id: 'r1' },
            riderId: 'r1',
            subject: 'Late delivery',
            message: 'Order 45 min late',
            orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            idempotencyKey: 'key-2',
          },
          revoked,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('does not leak another principal case via a replayed key', async () => {
      const tx = mockSupportTransaction();
      // buyer A's case exists with key-3; buyer B presents the same key
      (tx.supportCase.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      (tx.supportCase.create as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...caseRow,
        id: 'c-b',
        buyerId: 'b2',
      });
      const out = await createCase(
        {
          viewer: { role: 'buyer', id: 'b2' },
          buyerId: 'b2',
          subject: 'Missing item',
          message: 'Milk carton missing',
          idempotencyKey: 'key-3',
        },
        deps,
      );
      expect(out.id).toBe('c-b');
      // The replay lookup is scoped to the calling principal, so buyer A's
      // case (buyerId=b1) can never be returned to buyer B.
      expect(tx.supportCase.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ buyerId: 'b2', idempotencyKey: 'key-3' }),
        }),
      );
    });

    it('refuses to attribute a case to a different actor', async () => {
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b2' },
            buyerId: 'b1',
            subject: 'Missing item',
            message: 'Milk carton missing',
          },
          deps,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(deps.canAccessOrder).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('authorizes a rider against the current assignment', async () => {
      const tx = mockTransaction();
      const orderId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      await createCase(
        {
          viewer: { role: 'rider', id: 'r1' },
          riderId: 'r1',
          subject: 'Late delivery',
          message: 'Order 45 min late',
          orderId,
        },
        deps,
      );
      expect(deps.canAccessOrder).toHaveBeenCalledWith(orderId, { role: 'rider', id: 'r1' });
      expect(tx.supportCase.create).toHaveBeenCalledTimes(1);
    });

    it('refuses a foreign or missing order link without creating a case', async () => {
      const foreign = {
        classify: vi.fn(async () => ({ intent: 'other' as const })),
        canAccessOrder: vi.fn(async () => false),
      };
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b1' },
            buyerId: 'b1',
            subject: 'Missing item',
            message: 'Milk carton missing',
            orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          },
          foreign,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('fails closed when order authorization is not configured', async () => {
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b1' },
            buyerId: 'b1',
            subject: 'Missing item',
            message: 'Milk carton missing',
            orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          },
          { classify: async () => ({ intent: 'other' as const }) },
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('fails closed when order authorization throws', async () => {
      await expect(
        createCase(
          {
            viewer: { role: 'buyer', id: 'b1' },
            buyerId: 'b1',
            subject: 'Missing item',
            message: 'Milk carton missing',
            orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          },
          {
            classify: async () => ({ intent: 'other' as const }),
            canAccessOrder: async () => {
              throw new Error('order module unavailable');
            },
          },
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('keeps unlinked support cases working without the authorization port', async () => {
      const tx = mockTransaction();
      await createCase(
        {
          viewer: { role: 'buyer', id: 'b1' },
          buyerId: 'b1',
          subject: 'Missing item',
          message: 'Milk carton missing',
        },
        { classify: async () => ({ intent: 'other' as const }) },
      );
      expect(tx.supportCase.create).toHaveBeenCalledTimes(1);
    });
  });
});

describe('listCases', () => {
  it('scopes to buyer when buyerId given', async () => {
    (prisma.supportCase.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    await listCases({ buyerId: 'b1', status: 'OPEN', limit: 10 });
    expect(prisma.supportCase.findMany).toHaveBeenCalledWith({
      where: { buyerId: 'b1', status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  });

  it('scopes to rider when riderId given', async () => {
    (prisma.supportCase.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    await listCases({ riderId: 'r1', status: 'OPEN', limit: 10 });
    expect(prisma.supportCase.findMany).toHaveBeenCalledWith({
      where: { riderId: 'r1', status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
  });

  it('filters by exact orderId before applying the result limit', async () => {
    (prisma.supportCase.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    await listCases({ orderId: 'order-1', limit: 200 });
    expect(prisma.supportCase.findMany).toHaveBeenCalledWith({
      where: { orderId: 'order-1' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  });
});

describe('getCase', () => {
  it('includes messages', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      messages: [],
    });
    const out = await getCase('c1');
    expect(prisma.supportCase.findUnique).toHaveBeenCalledWith({
      where: { id: 'c1' },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    expect(out?.id).toBe('c1');
  });
});

describe('replyToCase', () => {
  it('rejects buyer reply on non-open case', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      status: 'RESOLVED',
    });
    await expect(
      replyToCase('c1', { authorId: 'b1', authorRole: 'buyer', body: 'hello' }),
    ).rejects.toThrow(/not open/i);
  });

  it('rejects buyer reply on someone elses case', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    await expect(
      replyToCase('c1', { authorId: 'b2', authorRole: 'buyer', body: 'hello' }),
    ).rejects.toThrow(/owner/i);
  });

  it('rejects rider reply on someone elses case', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      buyerId: null,
      riderId: 'r1',
    });
    await expect(
      replyToCase('c1', { authorId: 'r2', authorRole: 'rider', body: 'hello' }),
    ).rejects.toThrow(/owner/i);
  });

  it('accepts rider reply on own case', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      buyerId: null,
      riderId: 'r1',
    });
    (prisma.supportCaseMessage.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'm3' });
    const out = await replyToCase('c1', { authorId: 'r1', authorRole: 'rider', body: 'Thanks' });
    expect(out.id).toBe('m3');
    expect(prisma.supportCase.update).not.toHaveBeenCalled();
  });

  it('rejects any reply on closed case', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      status: 'CLOSED',
    });
    await expect(
      replyToCase('c1', { authorId: 'a1', authorRole: 'support', body: 'hello' }),
    ).rejects.toThrow(/closed/i);
  });

  it('records agent reply and stamps agentId', async () => {
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    (prisma.supportCaseMessage.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'm2' });
    (prisma.supportCase.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const out = await replyToCase('c1', {
      authorId: 'a1',
      authorRole: 'support',
      body: 'Checking now',
    });
    expect(out.id).toBe('m2');
    expect(prisma.supportCase.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { agentId: 'a1' },
    });
  });
});

describe('updateCase', () => {
  it('sets resolvedAt on resolve', async () => {
    const tx = mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    (prisma.supportCase.update as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      status: 'RESOLVED',
    });
    await updateCase('c1', { status: 'RESOLVED', agentId: 'a1' });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.supportCase.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: expect.objectContaining({
        status: 'RESOLVED',
        agentId: 'a1',
        resolvedAt: expect.any(Date),
      }),
    });
  });

  it('blocks status and intent changes while a linked refund is pending PSP reconciliation', async () => {
    mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    (prisma.refund.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'refund-1',
      status: 'PENDING',
    });

    await expect(
      updateCase('c1', { status: 'CLOSED', agentId: 'a1' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_RECONCILIATION_REQUIRED' }),
    });
    expect(prisma.supportCase.update).not.toHaveBeenCalled();

    await expect(
      updateCase('c1', { intent: 'delivery', agentId: 'a1' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_RECONCILIATION_REQUIRED' }),
    });
    expect(prisma.supportCase.update).not.toHaveBeenCalled();
  });

  it('blocks case mutation after processed refund until its audit note is recorded', async () => {
    mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    (prisma.refund.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'refund-1',
      status: 'PROCESSED',
    });

    await expect(
      updateCase('c1', { status: 'CLOSED', agentId: 'a1' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_RECONCILIATION_REQUIRED' }),
    });
    expect(prisma.supportCase.update).not.toHaveBeenCalled();
  });

  it('does not touch resolvedAt on intent-only update', async () => {
    mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    (prisma.supportCase.update as ReturnType<typeof vi.fn>).mockResolvedValue(caseRow);
    await updateCase('c1', { intent: 'delivery', agentId: 'a1' });
    expect(prisma.supportCase.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { intent: 'delivery', agentId: 'a1' },
    });
  });

  it('rejects updates on closed cases', async () => {
    mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      status: 'CLOSED',
    });
    await expect(
      updateCase('c1', { status: 'RESOLVED', agentId: 'a1' }),
    ).rejects.toThrow(/closed/i);
  });

  it('clears resolvedAt when reopened', async () => {
    mockSupportTransaction();
    (prisma.supportCase.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...caseRow,
      status: 'RESOLVED',
    });
    (prisma.supportCase.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    await updateCase('c1', { status: 'OPEN', agentId: 'a1' });
    expect(prisma.supportCase.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: expect.objectContaining({ status: 'OPEN', resolvedAt: null }),
    });
  });
});

describe('withSupportRefundCaseAuthorization', () => {
  it('holds the shared case lock through payment work and writes the audit note before release', async () => {
    const tx = mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'order-1',
      intent: 'refund',
    } as never);
    vi.mocked(prisma.supportCaseMessage.create).mockResolvedValue({ id: 'refund-message' } as never);
    vi.mocked(prisma.supportCase.update).mockResolvedValue(caseRow as never);
    vi.mocked(prisma.refund.findUnique).mockResolvedValue({
      id: 'refund-1',
      paymentId: 'payment-1',
      status: 'PROCESSED',
      supportCaseId: 'c1',
      supportCaseAuditRecordedAt: null,
    } as never);
    vi.mocked(prisma.refund.updateMany).mockResolvedValue({ count: 1 } as never);

    const sequence: string[] = [];
    tx.$queryRaw.mockImplementation(async () => {
      sequence.push('lock');
      return [];
    });
    const validateCase = vi.fn((row: any) => {
      sequence.push('validate');
      expect(row.orderId).toBe('order-1');
    });
    const work = vi.fn(async (appendAuditNote: (idempotencyKey: string, paymentId: string, body: string) => Promise<void>) => {
      sequence.push('work');
      await appendAuditNote('refund-key-1', 'payment-1', 'Refund issued');
      sequence.push('complete');
      return 'refund-result';
    });

    const result = await withSupportRefundCaseAuthorization('c1', 'agent-1', validateCase, work);

    expect(result).toBe('refund-result');
    expect(sequence).toEqual(['lock', 'validate', 'work', 'complete']);
    expect(work).toHaveBeenCalledTimes(1);
    expect(prisma.supportCaseMessage.create).toHaveBeenCalledWith({
      data: {
        caseId: 'c1',
        authorId: 'agent-1',
        authorRole: 'support',
        body: 'Refund issued',
      },
    });
    expect(prisma.supportCase.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { agentId: 'agent-1' },
    });
    expect(prisma.refund.updateMany).toHaveBeenCalledWith({
      where: {
        idempotencyKey: 'refund-key-1',
        paymentId: 'payment-1',
        status: 'PROCESSED',
        supportCaseAuditRecordedAt: null,
        OR: [{ supportCaseId: null }, { supportCaseId: 'c1' }],
      },
      data: {
        supportCaseId: 'c1',
        supportCaseAuditRecordedAt: expect.any(Date),
      },
    });
  });

  it('blocks case closure after a durable claim while the PSP call runs outside the case transaction', async () => {
    let caseState: any = { ...caseRow, orderId: 'order-1', intent: 'refund' };
    let refundState: any = null;
    let transactionTail = Promise.resolve();
    let lockRequestCount = 0;
    let resolveSecondLock!: () => void;
    const secondLockRequested = new Promise<void>((resolve) => {
      resolveSecondLock = resolve;
    });
    let resolveProvider!: () => void;
    const providerMayReturn = new Promise<void>((resolve) => {
      resolveProvider = resolve;
    });
    let notifyProviderStarted!: () => void;
    const providerStarted = new Promise<void>((resolve) => {
      notifyProviderStarted = resolve;
    });
    let caseUpdateCalls = 0;
    let closeSettled = false;

    (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (client: any) => Promise<unknown>) => {
        let releaseTransactionLock: (() => void) | undefined;
        const tx = {
          $queryRaw: vi.fn(async () => {
            lockRequestCount += 1;
            if (lockRequestCount === 2) resolveSecondLock();
            const prior = transactionTail;
            let release!: () => void;
            transactionTail = new Promise<void>((resolve) => { release = resolve; });
            await prior;
            releaseTransactionLock = release;
            return [];
          }),
          supportCase: {
            findUnique: vi.fn(async () => ({ ...caseState })),
            update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
              caseUpdateCalls += 1;
              caseState = { ...caseState, ...data };
              return caseState;
            }),
          },
          supportCaseMessage: {
            findFirst: vi.fn(async () => null),
            create: vi.fn(async () => ({ id: 'refund-audit-message' })),
          },
          refund: {
            findFirst: vi.fn(async () => refundState),
            updateMany: vi.fn(async () => ({ count: 1 })),
          },
        };
        try {
          return await fn(tx);
        } finally {
          releaseTransactionLock?.();
        }
      },
    );

    const providerCall = vi.fn(async () => {
      notifyProviderStarted();
      await providerMayReturn;
      throw new Error('Razorpay request timed out; provider outcome is unknown');
    });
    const refundAttempt = (async () => {
      await withSupportRefundCaseAuthorization(
        'c1',
        'agent-1',
        (row) => {
          if (!row || row.orderId !== 'order-1' || row.intent !== 'refund' ||
            (row.status !== 'OPEN' && row.status !== 'RESOLVED')) {
            throw new Error('case authorization invalid');
          }
        },
        async () => {
          // This durable row commits while the case lock is held. The provider
          // request starts only after the short authorization transaction ends.
          refundState = { id: 'refund-1', status: 'PENDING' };
        },
      );
      return providerCall();
    })();

    await providerStarted;
    const closeAttempt = updateCase('c1', { status: 'CLOSED', agentId: 'agent-2' })
      .then(() => null, (error: unknown) => error)
      .finally(() => { closeSettled = true; });

    // Case closure acquires the lock immediately, sees the durable PENDING
    // ledger claim, and fails without waiting for the PSP request to finish.
    await secondLockRequested;
    const closeError = await closeAttempt;
    expect(closeError).toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_RECONCILIATION_REQUIRED' }),
    });
    expect(closeSettled).toBe(true);
    expect(caseState.status).toBe('OPEN');
    expect(caseUpdateCalls).toBe(0);

    resolveProvider();
    await expect(refundAttempt).rejects.toThrow('Razorpay request timed out');
    expect(providerCall).toHaveBeenCalledTimes(1);
    expect(caseState.status).toBe('OPEN');
    expect(refundState).toMatchObject({ status: 'PENDING' });
  });

  it('links a legacy processed refund to the validated case during audit repair', async () => {
    mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'order-1',
      intent: 'refund',
    } as never);
    vi.mocked(prisma.refund.findUnique).mockResolvedValue({
      id: 'legacy-refund',
      paymentId: 'payment-1',
      status: 'PROCESSED',
      supportCaseId: null,
      supportCaseAuditRecordedAt: null,
    } as never);
    vi.mocked(prisma.refund.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.supportCaseMessage.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.supportCaseMessage.create).mockResolvedValue({ id: 'audit-message' } as never);

    await withSupportRefundCaseAuthorization(
      'c1',
      'agent-1',
      (row) => expect(row?.orderId).toBe('order-1'),
      async (appendAuditNote) => appendAuditNote('legacy-refund-key', 'payment-1', 'Refund audit repaired'),
    );

    expect(prisma.refund.updateMany).toHaveBeenCalledWith({
      where: {
        idempotencyKey: 'legacy-refund-key',
        paymentId: 'payment-1',
        status: 'PROCESSED',
        supportCaseAuditRecordedAt: null,
        OR: [{ supportCaseId: null }, { supportCaseId: 'c1' }],
      },
      data: {
        supportCaseId: 'c1',
        supportCaseAuditRecordedAt: expect.any(Date),
      },
    });
    expect(prisma.supportCaseMessage.create).toHaveBeenCalledWith({
      data: {
        caseId: 'c1',
        authorId: 'agent-1',
        authorRole: 'support',
        body: 'Refund audit repaired',
      },
    });
  });

  it('refuses to reassign a processed refund already attributed to a different case', async () => {
    mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'order-1',
      intent: 'refund',
    } as never);
    vi.mocked(prisma.refund.findUnique).mockResolvedValue({
      id: 'refund-1',
      paymentId: 'payment-1',
      status: 'PROCESSED',
      supportCaseId: 'other-case',
      supportCaseAuditRecordedAt: null,
    } as never);

    await expect(
      withSupportRefundCaseAuthorization(
        'c1',
        'agent-1',
        (row) => expect(row?.orderId).toBe('order-1'),
        async (appendAuditNote) => appendAuditNote('refund-key-1', 'payment-1', 'Refund audit repair'),
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      details: expect.objectContaining({ code: 'REFUND_CASE_LINK_CONFLICT' }),
    });
    expect(prisma.refund.updateMany).not.toHaveBeenCalled();
    expect(prisma.supportCaseMessage.create).not.toHaveBeenCalled();
  });

  it('does not run payment work when the locked case fails validation', async () => {
    mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'different-order',
    } as never);
    const work = vi.fn(async () => 'should-not-run');
    await expect(
      withSupportRefundCaseAuthorization(
        'c1',
        'agent-1',
        (row) => {
          expect(row?.orderId).toBe('different-order');
          throw new Error('case does not match payment');
        },
        work,
      ),
    ).rejects.toThrow('case does not match payment');
    expect(work).not.toHaveBeenCalled();
  });
});

describe('createCaseSchema', () => {
  it('rejects short subject/message and bad orderId', () => {
    expect(() => createCaseSchema.parse({ subject: 'ab', message: 'hello there' })).toThrow();
    expect(() => createCaseSchema.parse({ subject: 'Missing milk', message: 'ab' })).toThrow();
    expect(() =>
      createCaseSchema.parse({ subject: 'Missing milk', message: 'hello there', orderId: 'nope' }),
    ).toThrow();
  });

  it('accepts a valid case payload', () => {
    const out = createCaseSchema.parse({
      subject: 'Missing milk',
      message: 'One carton was not in the bag',
      orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    });
    expect(out.subject).toBe('Missing milk');
  });
});

describe('support case state machine (Stage 1 R7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('OPEN → RESOLVED passes and stamps resolvedAt', async () => {
    const tx = mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue(caseRow as never);
    vi.mocked(prisma.supportCase.update).mockResolvedValue({ ...caseRow, status: 'RESOLVED' } as never);
    const updated = await updateCase('c1', { status: 'RESOLVED', agentId: 'agent-1' });
    expect(updated.status).toBe('RESOLVED');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.supportCase.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'RESOLVED' }),
      }),
    );
  });

  it('OPEN → OPEN is an idempotent no-op (no 409)', async () => {
    mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue(caseRow as never);
    vi.mocked(prisma.supportCase.update).mockResolvedValue(caseRow as never);
    await updateCase('c1', { status: 'OPEN', agentId: 'agent-1' });
    expect(prisma.supportCase.update).toHaveBeenCalled();
  });

  it('CLOSED → anything is rejected at the door (case closed)', async () => {
    mockSupportTransaction();
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({ ...caseRow, status: 'CLOSED' } as never);
    await expect(updateCase('c1', { status: 'OPEN', agentId: 'agent-1' })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(prisma.supportCase.update).not.toHaveBeenCalled();
  });

  it('machine rules table', () => {
    expect(canTransitionSupportCase('OPEN', 'RESOLVED')).toBe(true);
    expect(canTransitionSupportCase('OPEN', 'CLOSED')).toBe(true);
    expect(canTransitionSupportCase('RESOLVED', 'OPEN')).toBe(true);
    expect(canTransitionSupportCase('RESOLVED', 'CLOSED')).toBe(true);
    expect(canTransitionSupportCase('CLOSED', 'OPEN')).toBe(false);
    expect(canTransitionSupportCase('CLOSED', 'RESOLVED')).toBe(false);
  });
});


describe('case timeline (Stage 1 W7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('merges the case messages with the order event trail, ordered by time', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'ord-1',
      messages: [
        {
          id: 'm1',
          caseId: 'c1',
          authorId: 'b1',
          authorRole: 'buyer',
          body: 'My order is late',
          createdAt: new Date('2026-10-22T10:05:00Z'),
        },
      ],
    } as never);
    const orderTimeline = vi.fn().mockResolvedValue([
      {
        at: '2026-10-22T10:00:00.000Z',
        kind: 'order' as const,
        label: 'STORE_ACCEPTED',
        actorId: 'partner-1',
      },
      {
        at: '2026-10-22T10:10:00.000Z',
        kind: 'order' as const,
        label: 'PICKED_UP',
        actorId: 'rider-1',
      },
    ]);
    const canAccessOrder = vi.fn(async () => true);
    const out = await getCaseTimeline(
      'c1',
      {
        classify: async () => ({ intent: 'other' as const }),
        orderTimeline,
        canAccessOrder,
      },
      { role: 'buyer', id: 'b1' },
    );
    expect(out.orderId).toBe('ord-1');
    expect(out.entries.map((e) => e.label)).toEqual([
      'STORE_ACCEPTED',
      'buyer',
      'PICKED_UP',
    ]);
    expect(canAccessOrder).toHaveBeenCalledWith('ord-1', { role: 'buyer', id: 'b1' });
    expect(orderTimeline).toHaveBeenCalledWith('ord-1');
  });

  it('a case without an order still lists its messages', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: null,
      messages: [
        {
          id: 'm1',
          caseId: 'c1',
          authorId: 'b1',
          authorRole: 'buyer',
          body: 'Question about my order',
          createdAt: new Date('2026-10-22T10:05:00Z'),
        },
      ],
    } as never);
    const orderTimeline = vi.fn();
    const out = await getCaseTimeline('c1', {
      classify: async () => ({ intent: 'other' as const }),
      orderTimeline,
    });
    expect(out.entries).toHaveLength(1);
    expect(orderTimeline).not.toHaveBeenCalled();
  });

  it('a failing order trail never hides the case', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'ord-1',
      messages: [],
    } as never);
    const out = await getCaseTimeline(
      'c1',
      {
        classify: async () => ({ intent: 'other' as const }),
        canAccessOrder: async () => true,
        orderTimeline: async () => {
          throw new Error('order gone');
        },
      },
      { role: 'buyer', id: 'b1' },
    );
    expect(out.entries).toEqual([]);
    expect(out.orderId).toBe('ord-1');
  });

  it('omits order events when a pre-existing link fails re-authorization', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'foreign-order',
      messages: [
        {
          id: 'm1',
          caseId: 'c1',
          authorId: 'b1',
          authorRole: 'buyer',
          body: 'My order is late',
          createdAt: new Date('2026-10-22T10:05:00Z'),
        },
      ],
    } as never);
    const orderTimeline = vi.fn();
    const out = await getCaseTimeline(
      'c1',
      {
        classify: async () => ({ intent: 'other' as const }),
        canAccessOrder: async () => false,
        orderTimeline,
      },
      { role: 'buyer', id: 'b1' },
    );
    expect(out.entries.map((e) => e.kind)).toEqual(['case']);
    expect(orderTimeline).not.toHaveBeenCalled();
  });

  it('fails closed when no viewer is supplied for a linked case', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'ord-1',
      messages: [],
    } as never);
    const orderTimeline = vi.fn();
    const out = await getCaseTimeline('c1', {
      classify: async () => ({ intent: 'other' as const }),
      canAccessOrder: async () => true,
      orderTimeline,
    });
    expect(out.entries).toEqual([]);
    expect(orderTimeline).not.toHaveBeenCalled();
  });

  it('degrades to case messages when order authorization throws', async () => {
    vi.mocked(prisma.supportCase.findUnique).mockResolvedValue({
      ...caseRow,
      orderId: 'ord-1',
      messages: [],
    } as never);
    const orderTimeline = vi.fn();
    const out = await getCaseTimeline(
      'c1',
      {
        classify: async () => ({ intent: 'other' as const }),
        canAccessOrder: async () => {
          throw new Error('order service down');
        },
        orderTimeline,
      },
      { role: 'buyer', id: 'b1' },
    );
    expect(out.entries).toEqual([]);
    expect(orderTimeline).not.toHaveBeenCalled();
  });
});
