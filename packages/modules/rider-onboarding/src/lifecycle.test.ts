import { describe, expect, it } from 'vitest';
import {
  RIDER_APPLICATION_STATUSES,
  canTransitionRiderApplication,
  isRiderApplicationApproved,
  isRiderApplicationStatus,
} from './lifecycle.js';

describe('rider application lifecycle', () => {
  it('exposes the planned review states without defining identity evidence', () => {
    expect(RIDER_APPLICATION_STATUSES).toEqual([
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'NEEDS_CORRECTION',
      'APPROVED',
      'REJECTED',
      'SUSPENDED',
    ]);
  });

  it.each([
    ['DRAFT', 'SUBMITTED'],
    ['SUBMITTED', 'UNDER_REVIEW'],
    ['UNDER_REVIEW', 'NEEDS_CORRECTION'],
    ['UNDER_REVIEW', 'APPROVED'],
    ['UNDER_REVIEW', 'REJECTED'],
    ['NEEDS_CORRECTION', 'SUBMITTED'],
    ['APPROVED', 'SUSPENDED'],
    ['SUSPENDED', 'UNDER_REVIEW'],
  ])('allows %s → %s', (from, to) => {
    expect(canTransitionRiderApplication(from, to)).toBe(true);
  });

  it.each([
    ['DRAFT', 'APPROVED'],
    ['DRAFT', 'UNDER_REVIEW'],
    ['SUBMITTED', 'APPROVED'],
    ['NEEDS_CORRECTION', 'APPROVED'],
    ['APPROVED', 'REJECTED'],
    ['SUSPENDED', 'APPROVED'],
    ['REJECTED', 'SUBMITTED'],
    ['APPROVED', 'APPROVED'],
    ['UNKNOWN', 'APPROVED'],
    ['DRAFT', 'UNKNOWN'],
  ])('rejects %s → %s', (from, to) => {
    expect(canTransitionRiderApplication(from, to)).toBe(false);
  });

  it('recognizes known statuses and rejects arbitrary values', () => {
    expect(isRiderApplicationStatus('UNDER_REVIEW')).toBe(true);
    expect(isRiderApplicationStatus('APPROVED')).toBe(true);
    expect(isRiderApplicationStatus('PENDING')).toBe(false);
    expect(isRiderApplicationStatus(null)).toBe(false);
  });

  it('treats only APPROVED as approved and fails closed on unknown states', () => {
    for (const status of RIDER_APPLICATION_STATUSES) {
      expect(isRiderApplicationApproved(status)).toBe(status === 'APPROVED');
    }
    expect(isRiderApplicationApproved('UNKNOWN')).toBe(false);
  });
});
