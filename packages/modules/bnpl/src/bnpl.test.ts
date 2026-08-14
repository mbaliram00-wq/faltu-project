import { describe, it, expect, beforeEach } from 'vitest';
import { BnplService, memBnplKv, creditLimitPaisa, eligibility, installmentSchedule } from './index.js';

describe('creditLimitPaisa', () => {
  it('base 5k, +500/yr, cap 20k', () => {
    expect(creditLimitPaisa(0)).toBe(500_000);
    expect(creditLimitPaisa(365)).toBe(550_000);
    expect(creditLimitPaisa(365 * 40)).toBe(2_000_000);
  });
});

describe('eligibility', () => {
  it('needs 30+ days account age', () => {
    expect(eligibility({ accountAgeDays: 29, delinquentCount: 0 }).eligible).toBe(false);
    expect(eligibility({ accountAgeDays: 30, delinquentCount: 0 }).eligible).toBe(true);
  });
  it('2+ delinquent installments block', () => {
    expect(eligibility({ accountAgeDays: 90, delinquentCount: 2 }).eligible).toBe(false);
    expect(eligibility({ accountAgeDays: 90, delinquentCount: 1 }).eligible).toBe(true);
  });
});

describe('installmentSchedule', () => {
  it('splits evenly, remainder to last, paisa-exact', () => {
    const inst = installmentSchedule({
      amountPaisa: 10_000,
      orderId: 'o1',
      schedule: '3x',
      startIso: '2026-08-02T00:00:00Z',
    });
    expect(inst).toHaveLength(3);
    expect(inst.map((i) => i.amountPaisa)).toEqual([3333, 3333, 3334]);
    expect(inst.reduce((a, b) => a + b.amountPaisa, 0)).toBe(10_000);
    expect(Date.parse(inst[2]!.dueAt)).toBeGreaterThan(Date.parse(inst[0]!.dueAt));
  });
});

describe('BnplService', () => {
  let kv: ReturnType<typeof memBnplKv>;
  let svc: BnplService;

  beforeEach(() => {
    kv = memBnplKv();
    svc = new BnplService(kv);
  });

  it('approves within limit and persists schedule', async () => {
    const d = await svc.approve({ userId: 'u1', amountPaisa: 60_000, orderId: 'o1', accountAgeDays: 90 });
    if (!d.approved) throw new Error('should approve');
    expect(d.installments).toHaveLength(3);
    expect(d.limitRemainingPaisa).toBe(500_000 - 60_000);
    await svc.lockCredit('u1', 'o1', 60_000);
    await svc.saveSchedule('u1', 'o1', d.installments);
    const acct = await svc.getAccount('u1');
    expect(acct?.usedPaisa).toBe(60_000);
    expect(await svc.getInstallments('u1', 'o1')).toHaveLength(3);
  });

  it('rejects under-age and delinquent users', async () => {
    await svc.ensureAccount('u1', 10);
    expect((await svc.approve({ userId: 'u1', amountPaisa: 1000, orderId: 'o1', accountAgeDays: 10 })).approved).toBe(
      false,
    );
    await svc.recordMissedInstallment('u1');
    await svc.recordMissedInstallment('u1');
    expect((await svc.approve({ userId: 'u1', amountPaisa: 1000, orderId: 'o1', accountAgeDays: 90 })).approved).toBe(
      false,
    );
  });

  it('rejects over-limit', async () => {
    const d = await svc.approve({ userId: 'u1', amountPaisa: 400_000, orderId: 'o1', accountAgeDays: 90 });
    if (!d.approved) throw new Error('first approve should pass');
    await svc.lockCredit('u1', 'o1', 400_000);
    const d2 = await svc.approve({ userId: 'u1', amountPaisa: 200_000, orderId: 'o2', accountAgeDays: 90 });
    expect(d2.approved).toBe(false);
    if (!d2.approved) expect(d2.reason).toBe('over-limit');
  });

  it('payInstallment reduces outstanding', async () => {
    const d = await svc.approve({ userId: 'u1', amountPaisa: 30_000, orderId: 'o1', accountAgeDays: 90 });
    if (!d.approved) throw new Error('should approve');
    await svc.lockCredit('u1', 'o1', 30_000);
    await svc.saveSchedule('u1', 'o1', d.installments);
    expect(await svc.payInstallment('u1', 'o1', 1)).toBe(true);
    expect(await svc.payInstallment('u1', 'o1', 1)).toBe(false); // double-pay rejected
    const acct = await svc.getAccount('u1');
    expect(acct?.usedPaisa).toBe(30_000 - 10_000);
    const list = await svc.getInstallments('u1', 'o1');
    expect(list[0]!.paid).toBe(true);
    expect(list[1]!.paid).toBe(false);
  });

  it('delinquency counting gates future approval', async () => {
    await svc.ensureAccount('u1', 90);
    await svc.recordMissedInstallment('u1');
    expect((await svc.getAccount('u1'))?.delinquentCount).toBe(1);
    expect((await svc.approve({ userId: 'u1', amountPaisa: 1000, orderId: 'o1', accountAgeDays: 90 })).approved).toBe(
      true,
    );
    await svc.recordMissedInstallment('u1');
    expect((await svc.approve({ userId: 'u1', amountPaisa: 1000, orderId: 'o1', accountAgeDays: 90 })).approved).toBe(
      false,
    );
  });
});
