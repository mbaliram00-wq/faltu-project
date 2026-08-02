import { describe, it, expect, beforeEach } from 'vitest';
import {
  SupplierService,
  memSupplierKv,
  bulkUnitPricePaisa,
  commissionOn,
  netOn,
  cycleWindow,
} from './index.js';

describe('bulk pricing', () => {
  it('applies MOQ tiers by quantity', () => {
    const tiers = [
      { moq: 10, unitPaisa: 9_000 },
      { moq: 50, unitPaisa: 8_000 },
    ];
    expect(bulkUnitPricePaisa(10_000, 5, tiers)).toMatchObject({ unitPaisa: 10_000, tier: 'base' });
    expect(bulkUnitPricePaisa(10_000, 10, tiers)).toMatchObject({ unitPaisa: 9_000, tier: 'moq10' });
    expect(bulkUnitPricePaisa(10_000, 60, tiers)).toMatchObject({ unitPaisa: 8_000, tier: 'moq50' });
  });
});

describe('settlement math', () => {
  it('commission rounds to paisa', () => {
    expect(commissionOn(3333, 12)).toBe(400);
    expect(commissionOn(10_000, 12)).toBe(1200);
  });

  it('net never negative', () => {
    expect(netOn(1_000, 2_000, 500)).toBe(0);
    expect(netOn(10_000, 1_200, 500)).toBe(8_300);
  });
});

describe('cycleWindow', () => {
  it('weekly starts Monday', () => {
    const { start, end } = cycleWindow('2026-08-05T10:00:00Z', 'weekly'); // Wed
    expect(start).toBe('2026-08-03T00:00:00.000Z');
    expect(end).toBe('2026-08-10T00:00:00.000Z');
  });

  it('fortnightly is 14 days from Monday', () => {
    const { start, end } = cycleWindow('2026-08-05T10:00:00Z', 'fortnightly');
    expect(end).toBe('2026-08-17T00:00:00.000Z');
  });
});

describe('SupplierService', () => {
  let kv: ReturnType<typeof memSupplierKv>;
  let svc: SupplierService;
  let supplierId: string;

  beforeEach(async () => {
    kv = memSupplierKv();
    svc = new SupplierService(kv);
    const acct = await svc.registerAccount({
      name: 'Fresh Farms',
      payoutCycle: 'weekly',
      commissionPct: 12,
      perOrderDeductionPaisa: 500,
      productIds: ['p1', 'p2'],
    });
    supplierId = acct.id;
  });

  it('full lifecycle: create → accept → fulfill → statement → paid', async () => {
    const order = await svc.createSupplyOrder({
      supplierId,
      storeId: 's1',
      items: [{ productId: 'p1', quantity: 10 }, { productId: 'p2', quantity: 5 }],
      baseUnitPaisa: { p1: 10_000, p2: 8_000 },
      tiers: [{ moq: 10, unitPaisa: 9_000 }],
    });
    expect(order.tier).toBe('moq10'); // p1 qty 10 hits tier; tier label from first line
    expect(order.grossPaisa).toBe(10 * 9_000 + 5 * 8_000); // 130_000
    expect(order.commissionPaisa).toBe(15_600); // 12% of 130k
    expect(order.netPaisa).toBe(114_400);

    await expect(svc.transitionOrder(order.id, 'FULFILLED')).rejects.toThrow('only ACCEPTED');
    await svc.transitionOrder(order.id, 'ACCEPTED');
    await svc.transitionOrder(order.id, 'FULFILLED');

    const statement = await svc.generateStatement(supplierId, { at: order.fulfilledAt });
    expect(statement).not.toBeNull();
    expect(statement?.netPaisa).toBe(114_400 - 500); // per-order deduction
    expect(statement?.lines).toHaveLength(1);
    expect(statement?.status).toBe('PENDING');

    await svc.markPaid(statement!.id);
    expect((await svc.getStatement(statement!.id))?.status).toBe('PAID');
  });

  it('rejected orders never enter settlements', async () => {
    const order = await svc.createSupplyOrder({
      supplierId,
      storeId: 's1',
      items: [{ productId: 'p1', quantity: 1 }],
      baseUnitPaisa: { p1: 10_000 },
    });
    await svc.transitionOrder(order.id, 'REJECTED');
    expect(await svc.generateStatement(supplierId, { at: new Date().toISOString() })).toBeNull();
  });

  it('settlement honors payout cycle window (old fulfilled order excluded)', async () => {
    const old = await svc.createSupplyOrder({
      supplierId,
      storeId: 's1',
      items: [{ productId: 'p1', quantity: 1 }],
      baseUnitPaisa: { p1: 10_000 },
    });
    await svc.transitionOrder(old.id, 'ACCEPTED');
    await svc.transitionOrder(old.id, 'FULFILLED');
    const fulfilled = await svc.getSupplyOrder(old.id);
    const statement = await svc.generateStatement(supplierId, {
      at: new Date(Date.parse(fulfilled!.fulfilledAt!) + 8 * 86_400_000).toISOString(), // next week
    });
    expect(statement).toBeNull();
  });
});
