import { describe, it, expect, beforeEach } from 'vitest';
import {
  SubscriptionService,
  memSubscriptionsKv,
  cashbackPaisa,
  isActive,
  PRO_BENEFITS,
} from './index.js';

const AT = '2026-08-02T10:00:00Z';

describe('cashbackPaisa', () => {
  it('5% of order, paisa-exact', () => {
    expect(cashbackPaisa(20_000, 5)).toBe(1000);
    expect(cashbackPaisa(333, 5)).toBe(17);
  });
});

describe('SubscriptionService', () => {
  let kv: ReturnType<typeof memSubscriptionsKv>;
  let svc: SubscriptionService;

  beforeEach(() => {
    kv = memSubscriptionsKv();
    svc = new SubscriptionService(kv);
  });

  it('invite-only grant + entitlement + expiry', async () => {
    await svc.issueInvite({ code: 'EARLY100', issuedBy: 'ops' });
    const m = await svc.grantViaInvite({ userId: 'u1', code: 'earLy100', at: AT }); // case-insensitive
    expect(m.tier).toBe('pro');
    expect(m.via).toBe('invite:EARLY100');
    expect(await svc.benefitsFor('u1', AT)).toEqual(PRO_BENEFITS);

    // expired → no benefits
    const past = '2027-09-01T10:00:00Z'; // after 30d month
    expect(await svc.benefitsFor('u1', past)).toBeNull();
    expect(isActive(m, past)).toBe(false);
  });

  it('invite use limits; duplicate member rejected', async () => {
    await svc.issueInvite({ code: 'TWO', issuedBy: 'ops', maxUses: 2 });
    await svc.grantViaInvite({ userId: 'u1', code: 'TWO', at: AT });
    await expect(svc.grantViaInvite({ userId: 'u1', code: 'TWO', at: AT })).rejects.toThrow('already a member');
    await svc.grantViaInvite({ userId: 'u2', code: 'TWO', at: AT });
    await expect(svc.grantViaInvite({ userId: 'u3', code: 'TWO', at: AT })).rejects.toThrow('exhausted');
    await expect(svc.grantViaInvite({ userId: 'u4', code: 'GHOST', at: AT })).rejects.toThrow('invalid');
  });

  it('renewal extends from current expiry (not resetting)', async () => {
    await svc.issueInvite({ code: 'RENEW', issuedBy: 'ops' });
    await svc.grantViaInvite({ userId: 'u1', code: 'RENEW', at: AT });
    const first = await svc.getMembership('u1');
    await svc.renew('u1', AT);
    const second = await svc.getMembership('u1');
    expect(Date.parse(second!.expiresAt)).toBe(Date.parse(first!.expiresAt) + 30 * 86_400_000);
  });

  it('cancel kills entitlement', async () => {
    await svc.issueInvite({ code: 'CXL', issuedBy: 'ops' });
    await svc.grantViaInvite({ userId: 'u1', code: 'CXL', at: AT });
    await svc.cancel('u1');
    expect(await svc.benefitsFor('u1', AT)).toBeNull();
  });

  it('coins accrue only for members; redeem never negative', async () => {
    await svc.issueInvite({ code: 'COINS', issuedBy: 'ops' });
    await svc.grantViaInvite({ userId: 'u1', code: 'COINS', at: AT });
    expect(await svc.accrueCoins('u1', 20_000, AT)).toBe(1000); // 5%
    expect(await svc.accrueCoins('u1', 20_000, AT)).toBe(1000);
    const ledger = await svc.getCoins('u1');
    expect(ledger.balancePaisa).toBe(2000);

    const r1 = await svc.redeemCoins('u1', 800);
    expect(r1.redeemedPaisa).toBe(800);
    const r2 = await svc.redeemCoins('u1', 9_999);
    expect(r2.redeemedPaisa).toBe(1200); // capped at balance
    expect((await svc.getCoins('u1')).balancePaisa).toBe(0);

    // non-member accrual is a no-op
    expect(await svc.accrueCoins('u2', 50_000, AT)).toBe(0);
  });
});
