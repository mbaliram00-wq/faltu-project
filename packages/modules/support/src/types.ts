/** Support case lifecycle. CLOSED is terminal; RESOLVED can be reopened to OPEN. */
export const SUPPORT_CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'] as const;
export type SupportCaseStatus = (typeof SUPPORT_CASE_STATUSES)[number];

/**
 * Stage 1 R7 case state machine. Enforced ONLY on real transitions (same-status
 * patches stay idempotent no-ops). Rules:
 *   OPEN     → RESOLVED (resolvedAt) | CLOSED (fast close by an agent)
 *   RESOLVED → OPEN (reopen) | CLOSED (accept the resolution)
 *   CLOSED   → terminal; body/replies keep working for the audit trail but
 *              statuses freeze forever.
 */
export const SUPPORT_CASE_TRANSITIONS: Record<SupportCaseStatus, readonly SupportCaseStatus[]> = {
  OPEN: ['RESOLVED', 'CLOSED'],
  RESOLVED: ['OPEN', 'CLOSED'],
  CLOSED: [],
};

export function canTransitionSupportCase(from: SupportCaseStatus, to: SupportCaseStatus): boolean {
  return SUPPORT_CASE_TRANSITIONS[from].includes(to);
}

/** Routing intents — mirrors moderation TicketIntent (no sibling imports). */
export const SUPPORT_INTENTS = [
  'refund',
  'order_status',
  'delivery',
  'payment',
  'account',
  'product',
  'other',
] as const;
export type SupportIntent = (typeof SUPPORT_INTENTS)[number];

export const SUPPORT_AUTHOR_ROLES = ['buyer', 'rider', 'support', 'admin'] as const;
export type SupportAuthorRole = (typeof SUPPORT_AUTHOR_ROLES)[number];

export interface SupportCaseMessage {
  id: string;
  caseId: string;
  authorId: string;
  authorRole: SupportAuthorRole;
  body: string;
  createdAt: Date;
}

export interface SupportCase {
  id: string;
  buyerId: string | null;
  riderId: string | null;
  orderId: string | null;
  subject: string;
  status: SupportCaseStatus;
  intent: SupportIntent;
  agentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  messages?: SupportCaseMessage[];
}
