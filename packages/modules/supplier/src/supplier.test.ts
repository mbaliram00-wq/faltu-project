import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  requests: new Map<string, Record<string, unknown>>(),
  receipts: new Map<string, Record<string, unknown>>(),
  prisma: {
    product: { findFirst: vi.fn() },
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

function seedRequest(id = 'request-001', quantity = 10, status = 'OPEN') {
  const request = {
    id,
    storeId: `store-${id}`,
    productId: `product-${id}`,
    quantity,
    status,
    createdAt: new Date('2026-11-04T00:00:00.000Z'),
    updatedAt: new Date('2026-11-04T00:00:00.000Z'),
  };
  db.requests.set(request.id, request);
  return request;
}

function receiptRows(requestId: string) {
  return [...db.receipts.values()].filter((r) => r.requestId === requestId);
}

function seedReceipt(input: {
  id: string;
  requestId: string;
  quantity: number;
  coldChain?: boolean;
  status?: 'PENDING' | 'COMMITTED';
}) {
  const row = {
    ...input,
    coldChain: input.coldChain ?? false,
    status: input.status ?? 'COMMITTED',
    receivedAt: new Date('2026-11-04T00:00:00.000Z'),
    createdAt: new Date('2026-11-04T00:00:00.000Z'),
  };
  db.receipts.set(row.id, row);
  return row;
}

function setupTransactionMock() {
  let tail: Promise<void> = Promise.resolve();
  (prisma.$transaction as unknown as {
    mockImplementation(fn: (callback: (tx: unknown) => Promise<unknown>) => Promise<unknown>): void;
  }).mockImplementation(async (callback) => {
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
  vi.mocked(prisma.product.findFirst).mockResolvedValue({ id: 'product-request-001' } as never);

  vi.mocked(prisma.replenishmentRequest.findUnique).mockImplementation((async ({ where }: {
    where: { id: string };
  }) => db.requests.get(where.id) ?? null) as never);

  vi.mocked(prisma.replenishmentRequest.findMany).mockImplementation((async ({ where }: {
    where: { storeId?: string; status?: string };
  }) => [...db.requests.values()]
    .filter((row) => !where.storeId || row.storeId === where.storeId)
    .filter((row) => !where.status || row.status === where.status)
    .map((request) => ({
      ...request,
      receipts: receiptRows(String(request.id)).map((receipt) => ({
        id: receipt.id,
        quantity: receipt.quantity,
        coldChain: receipt.coldChain,
        status: receipt.status,
      })),
    }))) as never);

  vi.mocked(prisma.replenishmentRequest.update).mockImplementation((async ({ where, data }: {
    where: { id: string };
    data: Record<string, unknown>;
  }) => {
    const current = db.requests.get(where.id);
    if (!current) throw new Error('request missing');
    const updated = { ...current, ...data, updatedAt: new Date() };
    db.requests.set(where.id, updated);
    return updated;
  }) as never);

  vi.mocked(prisma.inboundReceipt.findUnique).mockImplementation((async ({ where }: {
    where: { id: string };
  }) => db.receipts.get(where.id) ?? null) as never);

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
    where: { id: string };
    data: Record<string, unknown>;
  }) => {
    const current = db.receipts.get(where.id);
    if (!current) throw new Error('receipt missing');
    const updated = { ...current, ...data };
    db.receipts.set(where.id, updated);
    return updated;
  }) as never);

  vi.mocked(prisma.inboundReceipt.aggregate).mockImplementation((async ({ where }: {
    where: { requestId: string; status?: string | { in: string[] } };
  }) => {
    const rows = receiptRows(where.requestId).filter((row) => {
      if (!where.status) return true;
      if (typeof where.status === 'string') return row.status === where.status;
      return where.status.in.includes(String(row.status));
    });
    const total = rows.reduce((sum, row) => sum + Number(row.quantity), 0);
    return { _sum: { quantity: total || null } };
  }) as never);

  setupTransactionMock();
}

const receiveDeps = (
  applyReceipt: (
    storeId: string,
    lines: { productId: string; quantity: number }[],
    operationKey: string,
  ) => Promise<boolean>,
) => ({
  applyReceipt,
  isMenuStore: async () => false,
});

describe('replenishment status', () => {
  it('carries only the three lifecycle states', () => {
    expect([...REPLENISHMENT_STATUSES]).toEqual(['OPEN', 'RECEIVED', 'CANCELLED']);
  });

  it('a partial receipt leaves the request OPEN', () => {
    expect(replenishmentStatusAfter(10, 4)).toBe('OPEN');
    expect(replenishmentStatusAfter(10, 9)).toBe('OPEN');
  });

  it('an exact cumulative receipt closes the request', () => {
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
    expect(first.id).toBe('receipt-001');
    expect(db.requests.get('request-001')?.status).toBe('OPEN');

    const second = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-002', quantity: 4,
    }, deps);
    expect(second.id).toBe('receipt-002');
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
    expect(receiptRows('request-001').reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(10);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenNthCalledWith(
      1,
      'store-request-001',
      [{ productId: 'product-request-001', quantity: 6 }],
      'supplier-receipt:receipt-001',
    );
    expect(apply).toHaveBeenNthCalledWith(
      2,
      'store-request-001',
      [{ productId: 'product-request-001', quantity: 4 }],
      'supplier-receipt:receipt-002',
    );
  });

  it('rejects cumulative overage before the inventory write', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-003', quantity: 6,
    }, deps);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-004', quantity: 5,
    }, deps)).rejects.toMatchObject({
      details: { code: 'RECEIPT_OVER_QUANTITY', requested: 10, alreadyReceived: 6, remaining: 4 },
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
    expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((row) => row.status === 'rejected')).toHaveLength(1);
    expect(receiptRows('request-001').reduce((sum, row) => sum + Number(row.quantity), 0)).toBe(6);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed stock claim pending and resumes it with the same receiptId', async () => {
    const apply = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const deps = receiveDeps(apply);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-007', quantity: 10,
    }, deps)).rejects.toMatchObject({
      details: { code: 'RECEIPT_STOCK_FAILED' },
    });
    expect(db.receipts.get('receipt-007')?.status).toBe('PENDING');
    expect(db.requests.get('request-001')?.status).toBe('OPEN');

    const result = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-007', quantity: 10,
    }, deps);
    expect(result.id).toBe('receipt-007');
    expect(db.receipts.get('receipt-007')?.status).toBe('COMMITTED');
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls[0]?.[2]).toBe(apply.mock.calls[1]?.[2]);
  });

  it('replays the inventory operation after a crash between stock commit and receipt finalization', async () => {
    const appliedKeys = new Set<string>();
    const apply = vi.fn(async (
      _storeId: string,
      _lines: { productId: string; quantity: number }[],
      key: string,
    ) => {
      if (!appliedKeys.has(key)) {
        appliedKeys.add(key);
        throw new Error('simulated crash after inventory commit');
      }
      return true;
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
    expect(recovered.id).toBe('receipt-008');
    expect(db.receipts.get('receipt-008')?.status).toBe('COMMITTED');
    expect(appliedKeys.size).toBe(1);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls[0]?.[2]).toBe(apply.mock.calls[1]?.[2]);
  });

  it('rejects reuse of a receiptId with a different request or quantity', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-009', quantity: 4,
    }, deps);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-009', quantity: 5,
    }, deps)).rejects.toMatchObject({
      details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' },
    });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('rejects a receipt id already bound to a different replenishment request', async () => {
    const apply = vi.fn().mockResolvedValue(true);
    const deps = receiveDeps(apply);
    await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-cross-request', quantity: 2,
    }, deps);
    seedRequest('request-002', 10);
    await expect(receiveReplenishment({
      requestId: 'request-002', receiptId: 'receipt-cross-request', quantity: 2,
    }, deps)).rejects.toMatchObject({
      details: { code: 'RECEIPT_IDEMPOTENCY_CONFLICT' },
    });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('keeps pending claims in the unreceived balance until stock is committed', async () => {
    const apply = vi.fn().mockResolvedValue(false);
    const deps = receiveDeps(apply);
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-010', quantity: 5,
    }, deps)).rejects.toMatchObject({ details: { code: 'RECEIPT_STOCK_FAILED' } });

    const [request] = await listReplenishments({ storeId: 'store-request-001' });
    expect(request).toMatchObject({
      quantity: 10,
      receivedQuantity: 0,
      pendingQuantity: 5,
      remainingQuantity: 5,
      pendingReceipts: [{ id: 'receipt-010', quantity: 5, coldChain: false }],
    });
  });

  it('keeps restaurant receipts audit-only without an inventory mutation', async () => {
    const apply = vi.fn();
    const result = await receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-011', quantity: 10,
    }, { applyReceipt: apply, isMenuStore: async () => true });
    expect(result.id).toBe('receipt-011');
    expect(apply).not.toHaveBeenCalled();
    expect(db.receipts.get('receipt-011')?.status).toBe('COMMITTED');
    expect(db.requests.get('request-001')?.status).toBe('RECEIVED');
  });

  it('fails closed when no inventory writer is configured and retains the claim for retry', async () => {
    await expect(receiveReplenishment({
      requestId: 'request-001', receiptId: 'receipt-012', quantity: 1,
    })).rejects.toMatchObject({
      details: { code: 'RECEIPT_STOCK_WRITER_UNAVAILABLE' },
    });
    expect(db.receipts.get('receipt-012')?.status).toBe('PENDING');
    expect(db.requests.get('request-001')?.status).toBe('OPEN');
  });
});

describe('replenishment list balance mapping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.requests.clear();
    db.receipts.clear();
    setupDelegateMocks();
  });

  it('exposes committed, pending and remaining quantities with retry ids', async () => {
    seedRequest();
    seedReceipt({ id: 'receipt-013', requestId: 'request-001', quantity: 3, status: 'COMMITTED' });
    seedReceipt({ id: 'receipt-014', requestId: 'request-001', quantity: 2, status: 'PENDING' });
    const [request] = await listReplenishments({ storeId: 'store-request-001' });
    expect(request).toMatchObject({
      quantity: 10,
      receivedQuantity: 3,
      pendingQuantity: 2,
      remainingQuantity: 5,
      pendingReceipts: [{ id: 'receipt-014', quantity: 2, coldChain: false }],
    });
  });
});
