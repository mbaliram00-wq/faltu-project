import { prisma } from '@faltu/db';
import { badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import type {
  SupportAuthorRole,
  SupportCase,
  SupportCaseMessage,
  SupportCaseStatus,
  SupportIntent,
} from './types.js';
import { SUPPORT_CASE_STATUSES, canTransitionSupportCase } from './types.js';

export interface SupportServiceDeps {
  /**
   * Routing-intent classifier injected at the composition root (monolith
   * wires moderation's classifyTicket — modules must not import siblings).
   * Advisory only; any failure falls back to 'other'.
   */
  classify: (text: string) => Promise<{ intent: SupportIntent }>;
}

export interface CreateCaseInput {
  buyerId?: string;
  riderId?: string;
  subject: string;
  message: string;
  orderId?: string;
}

const OPEN: SupportCaseStatus = 'OPEN';
const TERMINAL: SupportCaseStatus = 'CLOSED';

export async function createCase(
  input: CreateCaseInput,
  deps: SupportServiceDeps,
): Promise<SupportCase> {
  if (!input.buyerId && !input.riderId) {
    throw badRequest('buyerId or riderId is required');
  }
  let intent: SupportIntent = 'other';
  try {
    const c = await deps.classify(`${input.subject} ${input.message}`);
    intent = c.intent;
  } catch {
    intent = 'other';
  }
  return prisma.$transaction(async (tx) => {
    const created = await tx.supportCase.create({
      data: {
        buyerId: input.buyerId ?? null,
        riderId: input.riderId ?? null,
        orderId: input.orderId ?? null,
        subject: input.subject,
        intent,
      },
    });
    await tx.supportCaseMessage.create({
      data: {
        caseId: created.id,
        authorId: input.buyerId ?? input.riderId ?? '',
        authorRole: input.riderId ? 'rider' : 'buyer',
        body: input.message,
      },
    });
    return created as SupportCase;
  });
}

export async function listCases(opts: {
  buyerId?: string;
  riderId?: string;
  status?: SupportCaseStatus;
  limit?: number;
}): Promise<SupportCase[]> {
  const rows = await prisma.supportCase.findMany({
    where: {
      ...(opts.buyerId ? { buyerId: opts.buyerId } : {}),
      ...(opts.riderId ? { riderId: opts.riderId } : {}),
      ...(opts.status ? { status: opts.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: opts.limit ?? 50,
  });
  return rows as SupportCase[];
}

export async function getCase(id: string): Promise<SupportCase | null> {
  const row = await prisma.supportCase.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  return row as SupportCase | null;
}

export async function replyToCase(
  id: string,
  opts: { authorId: string; authorRole: SupportAuthorRole; body: string },
): Promise<SupportCaseMessage> {
  const existing = await prisma.supportCase.findUnique({ where: { id } });
  if (!existing) throw notFound('Support case not found');
  if (existing.status === TERMINAL) throw conflict('Support case is closed');
  if (opts.authorRole === 'buyer' && existing.buyerId !== opts.authorId) {
    throw forbidden('Only the case owner may reply as buyer');
  }
  if (opts.authorRole === 'rider' && existing.riderId !== opts.authorId) {
    throw forbidden('Only the case owner may reply as rider');
  }
  if (
    (opts.authorRole === 'buyer' || opts.authorRole === 'rider') &&
    existing.status !== OPEN
  ) {
    throw conflict('Support case is not open for replies');
  }
  const msg = await prisma.supportCaseMessage.create({
    data: {
      caseId: id,
      authorId: opts.authorId,
      authorRole: opts.authorRole,
      body: opts.body,
    },
  });
  if (opts.authorRole !== 'buyer' && opts.authorRole !== 'rider') {
    await prisma.supportCase.update({
      where: { id },
      data: { agentId: opts.authorId },
    });
  }
  return msg as SupportCaseMessage;
}

export async function updateCase(
  id: string,
  opts: { status?: SupportCaseStatus; intent?: SupportIntent; agentId: string },
): Promise<SupportCase> {
  const existing = await prisma.supportCase.findUnique({ where: { id } });
  if (!existing) throw notFound('Support case not found');
  if (existing.status === TERMINAL) throw conflict('Support case is closed');
  if (opts.status && !SUPPORT_CASE_STATUSES.includes(opts.status)) {
    throw badRequest('Invalid status');
  }
  // R7 transition machine: same-status stays an idempotent no-op; a real
  // status move must follow SUPPORT_CASE_TRANSITIONS (CLOSED is terminal).
  if (
    opts.status &&
    opts.status !== existing.status &&
    !canTransitionSupportCase(existing.status as SupportCaseStatus, opts.status)
  ) {
    throw conflict(`Cannot transition support case ${existing.status} → ${opts.status}`, {
      code: 'INVALID_CASE_TRANSITION',
      from: existing.status,
      to: opts.status,
    });
  }
  const updated = await prisma.supportCase.update({
    where: { id },
    data: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.intent ? { intent: opts.intent } : {}),
      agentId: opts.agentId,
      ...(opts.status
        ? {
            resolvedAt:
              opts.status === 'RESOLVED' || opts.status === 'CLOSED' ? new Date() : null,
          }
        : {}),
    },
  });
  return updated as SupportCase;
}
