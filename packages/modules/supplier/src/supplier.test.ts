import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  requests: new Map<string, Record<string, unknown>>(),
  receipts: new Map<string, Record<string, unknown>>(),
  prisma: {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    replenishmentRequest: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    inboundReceipt: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      aggregate: vi.fn(),
    },
  },
}));

vi.mock('@faltu/db', () => ({ prisma: db.prisma }));

import { prisma } from '@faltu/db';
import {
  listReplenishments,
  receiveReplenishment,
  replenishmentStatusAfter,
  REPLENISHMENT_STATUSES,
} from './service.js';

function seedRequest(quantity = 10, status = 'OPEN') {
  const request = {
    id: 'request-001',
    storeId: 'store-001',
    productId: 'product-001',
    quantity,
    status,
    createdAt: new Date('2026-11-04T00:00:00.000Z'),
  };
  db.requests.set(request.id, request);
  return request;
}

function receiptRows(requestId: string) {
  return [...db.receipts.values()].filter((r) => r.requestId === requestId);
}

function seedReceipt(input: {
  id: string; requestId: string; quantity: number; coldChain?: boolean; status?: string;
}) {
  const row = {
    ...input,
    coldChain: input.coldChain ?? false,
    status: input.status ?? 'APPLIED',
    receivedAt: new Date('2026-11-04T00:00:00.000Z'),
    createdAt: new Date('2026-11-04T00:00:00.000Z'),
  };
  db.receipts.set(row.id, row);
  return row;
}

function setupTransactionMock() {
  let tail: Promise<void> = Promise.resolve();
  (prisma.$transaction as unknown as { mockImplementation(fn: (callback: (tx: unknown) => Promise<unknown>) => Promise<unknown>): void }).mockImplementation(async (callback) => {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      return await callback(prisma);
    } finally {
      release();
    }
  });
}

function setupDelegateMocks() {
  (prisma.$queryRaw as unknown as { mockResolvedValue(value: unknown): void }).mockResolvedValue([]);
  vi.mocked(prisma.replenishmentRequest.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    db.requests.get(where.id) ?? null) as never);
  vi.mocked(prisma.replenishmentRequest.findMany).mockImplementation((async () =>
    [...db.requests.values()].map((request) => ({
      ...request,
      receipts: receiptRows(String(request.id)).map((receipt) => ({
        id: receipt.id,
        quantity: receipt.quantity,
        status: receipt.status,
      })),
    })) as never) as never);
  vi.mocked(prisma.replenishmentRequest.update).mockImplementation((async ({ where, data }: {
    where: { id: string }; data: Record<string, unknown>;
  }) => {
    const current = db.requests.get(where.id);
    if (!current) throw new Error('request missing');
    const updated = { ...current, ...data, updatedAt: new Date() };
    db.requests.set(where.id, updated);
    return updated;
  }) as never);
  vi.mocked(prisma.inboundReceipt.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    db.receipts.get(where.id) ?? null) as never);
  vi.mocked(prisma.inboundReceipt.create).mockImplementation((async ({ data }: {
    data: Record<string, unknown>;
  }) => {
    if (db.receipts.has(String(data.id))) {
      throw Object.assign(new Error('duplicate receipt id'), { code: 'P2002' });
    }
    const created = {
      ...data,
      receivedAt: new Date('2026-11-04T00:00:00.000Z'),
      createdAt: new Date('2026-11-04T00:00:00.000Z'),
    };
    db.receipts.set(String(created.id), created);
    return created;
  }) as never);
  vi.mocked(prisma.inboundReceipt.update).mockImplementation((async ({ where, data }: {
    where: { id: string }; data: Record<string, unknown>;
  }) => {
    const current = db.receipts.get(where.id);
    if (!current) throw new Error('receipt missing');
    const updated = { ...current, ...data };
    db.receipts.set(where.id, updated);
    return updated;
  }) as never);
  vi.mocked(prisma.inboundReceipt.aggregate).mockImplementation((async ({ where }: {
    where: { requestId: string; status?: string };
  }) => {
    const total = receiptRows(where.requestId)
      .filter((r) => !where.status || r.status === where.status)
      .reduce((sum, r) => sum + Number(r.quantity), 0);
    return { _sum: { quantity: total || null } };
  }) as never);
  setupTransactionMock();
}

const receiveDeps = (applyReceipt: (storeId: string, lines: { productId: string; quantity: number }[], operationKey: string) => Promise<boolean>) => ({
  applyReceipt,
  isMenuStore: async () => false,
});

describe('replenishment status', () => {
  it('carries only the three lifecycle states', () => {
    expect([...REPLENISHMENT_STATUSES]).toEqual(['OPEN', 'RECEIVED', 'CANCELLED']);
  });

  it('a partial receipt leaves the request OPEN', () => {
    expect(replenishmentStatusAfter(10, 4)).toBe('OPEN');
  });

  it('an exact receipt closes the request', () => {
    expect(replenishmentStatusAfter(10, 10)).toBe('RECEIVED');
  });
});

describe('receiveReplenishment quantity claims and recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.requests.clear();
    db.receipts.clear();
    seedRequest();
    setupDelegateMocks();
  });

  it('accepts multiple partial receipts up to the exact requested quantity', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);

    const first = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-001', quantity: 6,
    }, deps);
    expect(first.status).toBe('APPLIED');
    expect(db.requests.get('request-001')?.status).toBe('OPEN');

    const second = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-002', quantity: 4,
    }, deps);
    expect(second.status).toBe('APPLIED');
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
    expect(receiptRows('request-001').reduce((sum, r) => sum + Number(r.quantity), 0)).toBe(10);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenNthCalledWith(1, 'store-001', [{ productId: 'product-001', quantity: 6 }], 'supplier-receipt:receipt-001');
    expect(apply).toHaveBeenNthCalledWith(2, 'store-001', [{ productId: 'product-001', quantity: 4 }], 'supplier-receipt:receipt-002');
  });

  it('rejects cumulative overage before the inventory write', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({ requestId: 'request-001', receiptId: 'receipt-003', quantity: 6 }, deps);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-004', quantity: 5,
    }, deps)).rejects.toMatchObject({
      details: { code: 'RECEIPT_OVER_QUANTITY', requested: 10, alreadyClaimed: 6, remaining: 4 },
    });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent receipts so two 6-unit claims cannot exceed a 10-unit request', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    const results = await Promise.allSettled([
      receiveReplenishment({ requestId: 'request-001', receiptId: 'receipt-005', quantity: 6 }, deps),
      receiveReplenishment({ requestId: 'request-001', receiptId: 'receipt-006', quantity: 6 }, deps),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(receiptRows('request-001').reduce((sum, r) => sum + Number(r.quantity), 0)).toBe(6);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('leaves a failed stock claim pending and resumes it with the same receiptId', async () => {
    const apply = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const deps = receiveDeps(apply);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-007', quantity: 10,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_STOCK_PENDING' } });
    expect(db.receipts.get('receipt-007')?.status).toBe('PENDING');
    expect(db.requests.get('request-001')?.status).toBe('OPEN');

    const result = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-007', quantity: 10,
    }, deps);
    expect(result.status).toBe('APPLIED');
    expect(db.receipts.get('receipt-007')?.status).toBe('APPLIED');
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls[0]?.[2]).toBe(apply.mock.calls[1]?.[2]);
  });

  it('replays the inventory operation after a crash between stock commit and receipt finalization', async () => {
    const appliedKeys = new Set<string>();
    const apply = vi.fn(async (_storeId: string, _lines: { productId: string; quantity: number }[], key: string) => {
      if (!appliedKeys.has(key)) {
        appliedKeys.add(key); // inventory journal committed the stock movement
        throw new Error('simulated crash after inventory commit');
      }
      return true; // inventory journal replay: no second movement
    });
    const deps = receiveDeps(apply);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-008', quantity: 10,
    }, deps)).rejects.toThrow('simulated crash');
    expect(db.receipts.get('receipt-008')?.status).toBe('PENDING');
    expect(appliedKeys.size).toBe(1);

    const recovered = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-008', quantity: 10,
    }, deps);
    expect(recovered.status).toBe('APPLIED');
    expect(appliedKeys.size).toBe(1);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls[0]?.[2]).toBe(apply.mock.calls[1]?.[2]);
  });

  it('rejects reuse of a receiptId with a different request or quantity', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({ requestId: 'request-001', receiptId: 'receipt-009', quantity: 4 }, deps);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-009', quantity: 5,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' } });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('rejects a request already claimed to its full quantity even while a stock write is pending', async () => {
    const apply = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const deps = receiveDeps(apply);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-010', quantity: 10,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_STOCK_PENDING' } });
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-011', quantity: 1,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_OVER_QUANTITY' } });
    await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-010', quantity: 10,
    }, deps);
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
  });

  it('keeps restaurant receipts audit-only without an inventory mutation', async () => {
    const apply = vi.fn();
    const result = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-012', quantity: 10,
    }, { applyReceipt: apply, isMenuStore: async () => true });
    expect(result.status).toBe('APPLIED');
    expect(apply).not.toHaveBeenCalled();
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
  });

  it('surfaces pending claims and remaining quantity in replenishment lists', async () => {
    seedReceipt({ id: 'receipt-013', requestId: 'request-001', quantity: 3, status: 'APPLIED' });
    seedReceipt({ id: 'receipt-014', requestId: 'request-001', quantity: 2, status: 'PENDING' });
    const [request] = await listReplenishments({ storeId: 'store-001' });
    expect(request).toMatchObject({
      quantity: 10,
      receivedQuantity: 3,
      pendingQuantity: 2,
      remainingQuantity: 5,
      pendingReceipts: [{ id: 'receipt-014', quantity: 2 }],
    });
  });
  it('fails closed before claiming receipt quantity when inventory writing is not configured', async () => {
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-no-writer', quantity: 1,
    })).rejects.toMatchObject({ details: { code: 'RECEIPT_STOCK_NOT_CONFIGURED' } });
    expect(db.receipts.size).toBe(0);
    expect(prisma.inboundReceipt.create).not.toHaveBeenCalled();
  });

  it('rejects a receiptId already bound to a different replenishment request', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-cross-request', quantity: 2,
    }, deps);
    const second = {
      id: 'request-002',
      storeId: 'store-002',
      productId: 'product-002',
      quantity: 10,
      status: 'OPEN',
      createdAt: new Date('2026-11-04T00:00:00.000Z'),
    };
    db.requests.set(second.id, second);
    await expect(receiveReplenishment({
      requestId: 'request-002', receiptId: 'receipt-cross-request', quantity: 2,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' } });
    expect(apply).toHaveBeenCalledTimes(1);
  });

});
