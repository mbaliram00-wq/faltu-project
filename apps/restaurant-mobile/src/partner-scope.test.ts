import { describe, expect, it } from 'vitest';
import {
  outletAddressLine,
  outletApprovalLabel,
  outletScopeStatus,
  outletScopeTitle,
  scopedOutletIds,
  type OutletSummary,
} from './partner-scope.js';

const OUTLETS: OutletSummary[] = [
  { id: 'a', name: 'North Street', isOpen: true, location: '20th Main, Airport Road', approvedAt: '2026-10-20' },
  { id: 'b', name: ' dosa Plaza', isOpen: true, location: 'Sector 7, HSR Layout', approvedAt: null },
  { id: 'c', name: 'Third Outlet', isOpen: false, location: null, approvedAt: '2026-10-20' },
];

describe('outletScopeTitle', () => {
  it('matches Swiggy’s header wording', () => {
    expect(outletScopeTitle(3)).toBe('3 Outlets Selected');
    expect(outletScopeTitle(1)).toBe('1 Outlet Selected');
    expect(outletScopeTitle(0)).toBe('0 Outlets Selected');
  });
});

describe('outletScopeStatus', () => {
  it('splits online and offline for the selected outlets only', () => {
    expect(outletScopeStatus(OUTLETS, ['a', 'b', 'c'])).toBe('2 Online | 1 Offline');
    expect(outletScopeStatus(OUTLETS, ['a', 'b'])).toBe('2 Online');
    expect(outletScopeStatus(OUTLETS, ['c'])).toBe('1 Offline');
  });
});

describe('outletAddressLine', () => {
  it('prints the address in caps, like Swiggy', () => {
    expect(outletAddressLine(OUTLETS[0])).toBe('20TH MAIN, AIRPORT ROAD');
  });

  it('falls back to the outlet name when there is no address', () => {
    expect(outletAddressLine(OUTLETS[2])).toBe('THIRD OUTLET');
  });

  it('is empty for an unknown outlet', () => {
    expect(outletAddressLine(null)).toBe('');
  });
});

describe('outletApprovalLabel', () => {
  it('marks an unapproved restaurant as pending', () => {
    expect(outletApprovalLabel(null)).toBe('Pending approval');
    expect(outletApprovalLabel('2026-10-20T10:00:00.000Z')).toBe('Approved');
  });
});

describe('scopedOutletIds', () => {
  it('shows every outlet when nothing is selected', () => {
    expect(scopedOutletIds(OUTLETS, [])).toEqual(['a', 'b', 'c']);
  });

  it('keeps only the selected outlets that still exist', () => {
    expect(scopedOutletIds(OUTLETS, ['b', 'gone'])).toEqual(['b']);
  });
});
