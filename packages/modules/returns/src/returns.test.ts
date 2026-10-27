import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '@faltu/db';
import {
  createReturnRequest,
  cancelReturnRequest,
  inspectReturn,
  resolveReturn,
  listReturnRequests,
} from './service.js';
import { createReturnSchema } from './validators.js';

vi.mock('@faltu/db', () => ({
  prisma: {
    returnRequest: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    orderItem: {
      findMany: vi.fn(),
    },
  },
}));

const deps = {
  requestReturn: vi.fn(async () => ({ id: 'o1', status: 'RETURN_REQUESTED' })),
  completeReturn: vi.fn(async () => ({ id: 'o1', status: 'RETURNED' })),
  rejectOrder: vi.fn(async () => ({ id: 'o1', status: 'REJECTED' })),
  cancelReturn: vi.fn(async () => ({ id: 'o1', status: 'DELIVERED' })),
};

const row = {
  id: 'r1',
  orderId: 'o1',
  buyerId: 'b1',
  reasonCode: 'EXPIRED',
  description: 'milk expired',
  evidenceUrls: ['https://img.example/ev1.jpg'],
  orderItemIds: [],
  status: 'PENDING',
  verified: null,
  inspectorNotes: null,
  fssaiFlag: false,
  resolutionType: null,
  resolutionAmountPaisa: null,
  resolutionNotes: null,
  createdAt: new Date('2026-07-31T00:00:00Z'),
  updatedAt: new Date('2026-07-31T00:00:00Z'),
  resolvedAt: null,
};

describe('createReturnSchema evidence URL schemes', () => {
  it('rejects non-http(s) evidence URLs', () => {
    const base = { orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', reasonCode: 'EXPIRED' as const };
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: ['javascript:alert(1)'] })).toThrow();
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: ['data:text/html,<svg onload=alert(1)>'] })).toThrow();
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: ['file:///etc/passwd'] })).toThrow();
  });

  it('accepts https evidence URLs', () => {
    const base = { orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', reasonCode: 'EXPIRED' as const };
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: ['https://img.example/ev1.jpg'] })).not.toThrow();
  });

  it('caps evidence at 4 URLs, aligned with order return meta', () => {
    const base = { orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', reasonCode: 'EXPIRED' as const };
    const urls = Array.from({ length: 5 }, (_, i) => `https://img.example/ev${i + 1}.jpg`);
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: urls.slice(0, 4) })).not.toThrow();
    expect(() => createReturnSchema.parse({ ...base, evidenceUrls: urls })).toThrow();
  });
});

describe('createReturnRequest', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates row after order gate passes', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.returnRequest.create).mockResolvedValue({ ...row } as never);
    const out = await createReturnRequest(
      { orderId: 'o1', buyerId: 'b1', reasonCode: 'EXPIRED', evidenceUrls: ['https://img.example/ev1.jpg'] },
      deps,
    );
    expect(deps.requestReturn).toHaveBeenCalledWith(
      'o1',
      'b1',
      undefined,
      'EXPIRED',
      ['https://img.example/ev1.jpg'],
    );
    expect(out.status).toBe('PENDING');
    expect(out.evidenceUrls).toEqual(['https://img.example/ev1.jpg']);
  });

  it('rejects duplicate return for same order', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    await expect(
      createReturnRequest({ orderId: 'o1', buyerId: 'b1', reasonCode: 'EXPIRED' }, deps),
    ).rejects.toThrow(/already requested/i);
    expect(deps.requestReturn).not.toHaveBeenCalled();
  });

  it('does not create row when order gate fails', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue(null);
    vi.mocked(deps.requestReturn).mockResolvedValueOnce(null as never);
    await expect(
      createReturnRequest({ orderId: 'o1', buyerId: 'b1', reasonCode: 'EXPIRED' }, deps),
    ).rejects.toThrow(/not found/i);
    expect(prisma.returnRequest.create).not.toHaveBeenCalled();
  });

  it('persists orderItemIds for partial-line returns', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([
      { id: 'item-1' },
      { id: 'item-2' },
    ] as never);
    vi.mocked(prisma.returnRequest.create).mockResolvedValue({
      ...row,
      orderItemIds: ['item-1', 'item-2'],
    } as never);
    const out = await createReturnRequest(
      { orderId: 'o1', buyerId: 'b1', reasonCode: 'MISSING', orderItemIds: ['item-1', 'item-2'] },
      deps,
    );
    expect(out.orderItemIds).toEqual(['item-1', 'item-2']);
    expect(prisma.returnRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderItemIds: ['item-1', 'item-2'] }) }),
    );
  });

  it('rejects orderItemIds not belonging to the order', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([{ id: 'item-1' }] as never);
    await expect(
      createReturnRequest(
        { orderId: 'o1', buyerId: 'b1', reasonCode: 'MISSING', orderItemIds: ['item-1', 'item-9'] },
        deps,
      ),
    ).rejects.toThrow(/do not belong/i);
    expect(prisma.returnRequest.create).not.toHaveBeenCalled();
  });
});

describe('cancelReturnRequest', () => {
  beforeEach(() => vi.clearAllMocks());

  it('cancels only owner PENDING return', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'CANCELLED',
      resolvedAt: new Date('2026-07-31T00:00:00Z'),
    } as never);
    const out = await cancelReturnRequest('r1', 'b1', deps);
    expect(deps.cancelReturn).toHaveBeenCalledWith('o1', 'b1');
    expect(prisma.returnRequest.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
    expect(out.status).toBe('CANCELLED');
  });

  it('does not cancel when the order gate fails', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(deps.cancelReturn).mockResolvedValueOnce(null as never);
    await expect(cancelReturnRequest('r1', 'b1', deps)).rejects.toThrow(/not found/i);
    expect(prisma.returnRequest.update).not.toHaveBeenCalled();
  });

  it('rejects non-owner', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    await expect(cancelReturnRequest('r1', 'other', deps)).rejects.toThrow(/not found/i);
    expect(deps.cancelReturn).not.toHaveBeenCalled();
  });

  it('rejects cancel when already resolved', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
    } as never);
    await expect(cancelReturnRequest('r1', 'b1', deps)).rejects.toThrow(/PENDING/i);
    expect(deps.cancelReturn).not.toHaveBeenCalled();
  });
});

describe('inspectReturn', () => {
  beforeEach(() => vi.clearAllMocks());

  it('verified refund completes order flow and resolves', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      verified: true,
      resolutionType: 'REFUND',
      resolvedAt: new Date(),
    } as never);
    const out = await inspectReturn('r1', 'support1', { verified: true }, deps);
    expect(deps.completeReturn).toHaveBeenCalledWith('o1', 'support1', undefined, undefined);
    expect(out.resolutionType).toBe('REFUND');
    expect(out.verified).toBe(true);
  });

  it('partial-line return refunds only the returned lines', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({
      ...row,
      orderItemIds: ['item-1'],
    } as never);
    vi.mocked(prisma.orderItem.findMany).mockResolvedValue([
      { id: 'item-1', quantity: 2, unitPricePaisa: 500 },
    ] as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      orderItemIds: ['item-1'],
      status: 'RESOLVED',
      verified: true,
      resolutionType: 'REFUND',
      resolutionAmountPaisa: 1000,
      resolvedAt: new Date(),
    } as never);
    const out = await inspectReturn('r1', 'support1', { verified: true }, deps);
    expect(deps.completeReturn).toHaveBeenCalledWith('o1', 'support1', 1000, ['item-1']);
    expect(out.resolutionAmountPaisa).toBe(1000);
  });

  it('rejected inspection skips order flow', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      verified: false,
      fssaiFlag: true,
      resolutionType: 'REJECTED',
      resolvedAt: new Date(),
    } as never);
    const out = await inspectReturn('r1', 'support1', { verified: false, fssaiFlag: true }, deps);
    expect(deps.completeReturn).not.toHaveBeenCalled();
    expect(deps.rejectOrder).toHaveBeenCalledWith('o1', 'support1', undefined);
    expect(out.resolutionType).toBe('REJECTED');
    expect(out.fssaiFlag).toBe(true);
  });

  it('inspect rejected with notes passes them as the reject reason', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      verified: false,
      resolutionType: 'REJECTED',
      resolvedAt: new Date(),
    } as never);
    await inspectReturn('r1', 'support1', { verified: false, notes: 'no defect found' }, deps);
    expect(deps.rejectOrder).toHaveBeenCalledWith('o1', 'support1', 'no defect found');
  });
});

describe('resolveReturn / listReturnRequests', () => {
  beforeEach(() => vi.clearAllMocks());

  it('admin REFUND resolution completes order flow', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      resolutionType: 'REFUND',
      resolvedAt: new Date(),
    } as never);
    await resolveReturn('r1', 'admin1', { type: 'REFUND' }, deps);
    expect(deps.completeReturn).toHaveBeenCalledWith('o1', 'admin1', undefined);
  });

  it('admin REFUND resolution passes the requested amount to the ledger', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      resolutionType: 'REFUND',
      resolutionAmountPaisa: 500,
      resolvedAt: new Date(),
    } as never);
    const out = await resolveReturn('r1', 'admin1', { type: 'REFUND', amountPaisa: 500 }, deps);
    expect(deps.completeReturn).toHaveBeenCalledWith('o1', 'admin1', 500);
    expect(out.resolutionAmountPaisa).toBe(500);
  });

  it('admin REJECTED resolution drives order to REJECTED', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      resolutionType: 'REJECTED',
      resolvedAt: new Date(),
    } as never);
    await resolveReturn('r1', 'admin1', { type: 'REJECTED', notes: 'policy' }, deps);
    expect(deps.rejectOrder).toHaveBeenCalledWith('o1', 'admin1', 'policy');
    expect(deps.completeReturn).not.toHaveBeenCalled();
  });

  it('COUPON resolution does not touch order', async () => {
    vi.mocked(prisma.returnRequest.findUnique).mockResolvedValue({ ...row } as never);
    vi.mocked(prisma.returnRequest.update).mockResolvedValue({
      ...row,
      status: 'RESOLVED',
      resolutionType: 'COUPON',
      resolvedAt: new Date(),
    } as never);
    await resolveReturn('r1', 'admin1', { type: 'COUPON', amountPaisa: 500 }, deps);
    expect(deps.completeReturn).not.toHaveBeenCalled();
  });

  it('lists filtered by buyer and caps limit', async () => {
    vi.mocked(prisma.returnRequest.findMany).mockResolvedValue([{ ...row }] as never);
    await listReturnRequests({ buyerId: 'b1', limit: 10 });
    expect(prisma.returnRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { buyerId: 'b1' }, take: 10 }),
    );
  });
});
