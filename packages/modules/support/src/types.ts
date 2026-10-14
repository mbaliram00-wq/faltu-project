/** Support case lifecycle. CLOSED is terminal; RESOLVED can be reopened to OPEN. */
export const SUPPORT_CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'] as const;
export type SupportCaseStatus = (typeof SUPPORT_CASE_STATUSES)[number];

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
