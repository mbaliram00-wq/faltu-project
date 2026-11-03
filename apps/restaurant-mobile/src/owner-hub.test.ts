import { describe, it, expect } from 'vitest';
import { funnelPct, barScaleMax, HUB_TABS, staffCreateInput, canReactivateStaff } from './owner-hub.js';

describe('Owner Hub helpers', () => {
  it('funnelPct', () => {
    expect(funnelPct(0, 0)).toBe(0);
    expect(funnelPct(10, 4)).toBe(40);
    expect(funnelPct(10, 10)).toBe(100);
  });
  it('barScaleMax', () => {
    expect(barScaleMax([])).toBe(1);
    expect(barScaleMax([0, 0])).toBe(1);
    expect(barScaleMax([3, 7])).toBe(7);
  });
  it('tab ids stable', () => {
    expect(HUB_TABS.map((t) => t.id)).toEqual(['overview', 'sales', 'funnel', 'dishes']);
  });

  it('builds least-privilege staff create payloads for partner and manager roles', () => {
    expect(staffCreateInput('partner', { name: '  Ramesh  ', phone: ' 9876543210 ', role: 'manager' }))
      .toEqual({ name: 'Ramesh', phone: '9876543210' });
    expect(staffCreateInput('manager', { name: 'Sita', role: 'kitchen' }))
      .toEqual({ name: 'Sita' });
  });

  it('allows explicit role assignment and staff reactivation only for admins', () => {
    expect(staffCreateInput('admin', { name: 'Ravi', role: 'manager' }))
      .toEqual({ name: 'Ravi', role: 'manager' });
    expect(canReactivateStaff('partner')).toBe(false);
    expect(canReactivateStaff('manager')).toBe(false);
    expect(canReactivateStaff('admin')).toBe(true);
  });
});
