import { describe, it, expect } from 'vitest';
import { PolicyEngine, staticDecision, ownershipMap } from './index.js';

describe('PolicyEngine static matrix', () => {
  const engine = new PolicyEngine([
    { id: 'order-read-picker', resource: 'order', action: 'read', roles: ['picker', 'ops', 'buyer'] },
    { id: 'order-update-picker', resource: 'order', action: 'update', roles: ['picker'] },
    { id: 'payout-admin', resource: 'payout', action: 'approve', roles: ['admin', 'finance'] },
    { id: 'payout-buyer-deny', resource: 'payout', action: 'approve', roles: ['buyer'], effect: 'deny' },
  ]);

  it('allows role in matrix', async () => {
    expect(await engine.authorize({ role: 'picker', resource: 'order', action: 'read', context: { user: {} } }))
      .toMatchObject({ allowed: true, ruleId: 'order-read-picker' });
  });

  it('denies role not in matrix', async () => {
    const d = await engine.authorize({ role: 'buyer', resource: 'order', action: 'update', context: { user: {} } });
    expect(d.allowed).toBe(false);
    expect(d.reason).toBe('no matching rule');
  });

  it('deny rule overrides allow for same action', async () => {
    const d = await engine.authorize({ role: 'buyer', resource: 'payout', action: 'approve', context: { user: {} } });
    expect(d.allowed).toBe(false);
    expect(d.ruleId).toBe('payout-buyer-deny');
  });
});

describe('PolicyEngine ABAC conditions', () => {
  const engine = new PolicyEngine([
    {
      id: 'order-edit-own-store',
      resource: 'order',
      action: 'edit',
      roles: ['manager'],
      conditions: [{ attr: 'user.storeId', op: 'same-store' }],
    },
    {
      id: 'refund-under-2k',
      resource: 'refund',
      action: 'create',
      roles: ['support'],
      conditions: [{ attr: 'resource.amountPaisa', op: 'lte', value: 200_000 }],
    },
    {
      id: 'ops-north-zone',
      resource: 'ops-board',
      action: 'view',
      roles: ['ops'],
      conditions: [{ attr: 'user.zone', op: 'in', value: ['north', 'central'] }],
    },
  ]);

  it('same-store gate passes and fails', async () => {
    const ctx = { user: { storeId: 's1' }, resource: { storeId: 's1' } };
    expect(await engine.authorize({ role: 'manager', resource: 'order', action: 'edit', context: ctx }))
      .toMatchObject({ allowed: true });
    const cross = { user: { storeId: 's1' }, resource: { storeId: 's2' } };
    expect((await engine.authorize({ role: 'manager', resource: 'order', action: 'edit', context: cross })).allowed)
      .toBe(false);
  });

  it('amount threshold', async () => {
    const small = { user: {}, resource: { amountPaisa: 100_000 } };
    const big = { user: {}, resource: { amountPaisa: 500_000 } };
    expect((await engine.authorize({ role: 'support', resource: 'refund', action: 'create', context: small })).allowed).toBe(true);
    expect((await engine.authorize({ role: 'support', resource: 'refund', action: 'create', context: big })).allowed).toBe(false);
  });

  it('zone membership', async () => {
    const north = { user: { zone: 'north' } };
    const south = { user: { zone: 'south' } };
    expect((await engine.authorize({ role: 'ops', resource: 'ops-board', action: 'view', context: north })).allowed).toBe(true);
    expect((await engine.authorize({ role: 'ops', resource: 'ops-board', action: 'view', context: south })).allowed).toBe(false);
  });
});

describe('PolicyEngine ReBAC ownership', () => {
  const engine = new PolicyEngine([
    { id: 'own-orders', resource: 'order', action: 'read', requireOwnership: true },
    { id: 'org-dept-files', resource: 'file', action: 'read', requireOwnership: true },
  ]);

  it('direct owner passes', async () => {
    const d = await engine.authorize({
      role: 'buyer',
      resource: 'order',
      action: 'read',
      context: { user: { id: 'u1' }, resource: { id: 'o1' }, owners: ownershipMap([['o1', 'u1']]) },
    });
    expect(d.allowed).toBe(true);
  });

  it('non-owner denied', async () => {
    const d = await engine.authorize({
      role: 'buyer',
      resource: 'order',
      action: 'read',
      context: { user: { id: 'u2' }, resource: { id: 'o1' }, owners: ownershipMap([['o1', 'u1']]) },
    });
    expect(d.allowed).toBe(false);
  });

  it('org ancestor passes for member in same org', async () => {
    const d = await engine.authorize({
      role: 'employee',
      resource: 'file',
      action: 'read',
      context: {
        user: { id: 'emp1' },
        resource: { id: 'f1' },
        owners: ownershipMap([['f1', 'mgr1']]),
        orgParents: { emp1: 'orgA', mgr1: 'orgA' },
      },
    });
    expect(d.allowed).toBe(true);
  });

  it('cross-org denied', async () => {
    const d = await engine.authorize({
      role: 'employee',
      resource: 'file',
      action: 'read',
      context: {
        user: { id: 'emp1' },
        resource: { id: 'f1' },
        owners: ownershipMap([['f1', 'mgr1']]),
        orgParents: { emp1: 'orgA', mgr1: 'orgB' },
      },
    });
    expect(d.allowed).toBe(false);
  });
});

describe('staticDecision', () => {
  it('matrix helper', () => {
    expect(staticDecision('admin', 'payout', 'approve', ['admin', 'finance']).allowed).toBe(true);
    expect(staticDecision('buyer', 'payout', 'approve', ['admin', 'finance']).allowed).toBe(false);
  });
});
