/**
 * Policy-neutral rider application lifecycle.
 *
 * This module contains no identity fields, document types, storage adapters,
 * upload routes, or dispatch hooks. It deliberately models only the review
 * states already listed in the Phase 5 readiness plan. Legal/operations policy
 * must define required evidence and reviewer authority before runtime wiring.
 */
export const RIDER_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_CORRECTION',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;

export type RiderApplicationStatus = (typeof RIDER_APPLICATION_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<RiderApplicationStatus, readonly RiderApplicationStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['NEEDS_CORRECTION', 'APPROVED', 'REJECTED'],
  NEEDS_CORRECTION: ['SUBMITTED'],
  APPROVED: ['SUSPENDED'],
  REJECTED: [],
  // Reactivation requires a fresh review; no direct SUSPENDED → APPROVED path.
  SUSPENDED: ['UNDER_REVIEW'],
};

export function isRiderApplicationStatus(value: unknown): value is RiderApplicationStatus {
  return typeof value === 'string' &&
    (RIDER_APPLICATION_STATUSES as readonly string[]).includes(value);
}

/**
 * Unknown states and unsupported transitions fail closed. This is a domain
 * primitive only; it does not authorize a rider, assign a role, or change
 * dispatch eligibility until a reviewed persistence and API integration exists.
 */
export function canTransitionRiderApplication(
  from: string,
  to: string,
): boolean {
  if (!isRiderApplicationStatus(from) || !isRiderApplicationStatus(to)) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** True only for the explicit approval state; unknown values are not approved. */
export function isRiderApplicationApproved(status: string): boolean {
  return status === 'APPROVED';
}
