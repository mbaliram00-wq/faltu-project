import { createHash } from 'node:crypto';
import { prisma } from '@faltu/db';
import type { Prisma } from '@faltu/db';
import { badRequest, conflict, forbidden, notFound } from '@faltu/utils/error';
import type {
  SupportAuthorRole,
  SupportCase,
  SupportCaseMessage,
  SupportCaseStatus,
  SupportIntent,
} from './types.js';
import { SUPPORT_CASE_STATUSES, canTransitionSupportCase } from './types.js';

/** Authenticated viewer used for linked-order authorization at the support seam. */
export interface SupportOrderViewer {
  role: string;
  id: string;
}

export interface SupportServiceDeps {
  /**
   * Routing-intent classifier injected at the composition root (monolith
   * wires moderation's classifyTicket — modules must not import siblings).
   * Advisory only; any failure falls back to 'other'.
   */
  classify: (text: string) => Promise<{ intent: SupportIntent }>;
  /**
   * Stage 1 W7: the case timeline over the AUTHORITATIVE order events.
   * Injected at the composition root (the monolith reads the order module's
   * event log — support must not import a sibling module, ADR-013). Missing →
   * the timeline is empty, the case itself still works.
   */
  orderTimeline?: (orderId: string) => Promise<SupportTimelineEntry[]>;
  /**
   * Composition-root authorization for a linked order. Returns true only when
   * this viewer may read that order (buyer ownership, the rider's current
   * assignment, or an authorized ops role) — shared-store membership is not
   * enough. Absent or false fails closed: order-linked case creation is
   * refused and the timeline omits order events.
   */
  canAccessOrder?: (orderId: string, viewer: SupportOrderViewer) => Promise<boolean>;
}

/** One entry of a case timeline: an order event (or a case message). */
export interface SupportTimelineEntry {
  at: string;
  kind: 'order' | 'case';
  /** Order status the event moved to, or the case message's author role. */
  label: string;
  /** Who caused it — buyer, rider, store, support, system. */
  actorId?: string;
  note?: string;
}

export interface CreateCaseInput {
  /** Authenticated actor opening the case; attribution must match this identity. */
  viewer: SupportOrderViewer;
  buyerId?: string;
  riderId?: string;
  subject: string;
  message: string;
  orderId?: string;
  idempotencyKey?: string;
}

const OPEN: SupportCaseStatus = 'OPEN';
const TERMINAL: SupportCaseStatus = 'CLOSED';

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function supportKey(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.trim())) {
    throw badRequest('Idempotency-Key must be 1-128 chars of [A-Za-z0-9._:-]');
  }
  return value.trim();
}

type StoredMessage = Prisma.SupportCaseMessageGetPayload<object>;
type StoredCase = Prisma.SupportCaseGetPayload<object> & { messages?: StoredMessage[] };

function publicMessage({ idempotencyKey: _key, idempotencyHash: _hash, ...row }: StoredMessage): SupportCaseMessage {
  return row as SupportCaseMessage;
}

function publicCase({ idempotencyKey: _key, idempotencyHash: _hash, messages, ...row }: StoredCase): SupportCase {
  return { ...row, ...(messages ? { messages: messages.map(publicMessage) } : {}) } as SupportCase;
}

/**
 * Serialize every authorization-sensitive SupportCase mutation against a
 * Support-triggered refund. Both sides must take this same transaction lock.
 * The namespace separates case locks from any other advisory-lock users.
 */
async function lockSupportCase(tx: Prisma.TransactionClient, caseId: string): Promise<void> {
  // The bare lock returns void, which Prisma's raw result parser cannot
  // deserialize ("column of type 'void'"). Wrapping it yields a scalar the
  // engine can decode; the lock still opens inside this same transaction.
  await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(19007, hashtext(${caseId}))) t`;
}

/**
 * Hold the case lock only for a short authorization/claim or audit transaction.
 * The payment module persists a durable PENDING refund claim before calling the
 * PSP outside this transaction; updateCase checks that claim before mutation.
 *
 * The supplied validator is shared with the payment module at the monolith
 * composition root. Audit note + ledger audit timestamp commit together.
 */
export async function withSupportRefundCaseAuthorization<T>(
  caseId: string | undefined,
  actorId: string,
  validateCase: (supportCase: SupportCase | null) => void,
  work: (
    appendAuditNote: (idempotencyKey: string, paymentId: string, body: string) => Promise<void>,
    tx: Prisma.TransactionClient,
  ) => Promise<T>,
): Promise<T> {
  if (!caseId) {
    validateCase(null);
    throw forbidden('Linked support case not found');
  }

  return prisma.$transaction(
    async (tx) => {
      await lockSupportCase(tx, caseId);
      const row = await tx.supportCase.findUnique({ where: { id: caseId } });
      validateCase(row as SupportCase | null);

      const appendAuditNote = async (
        idempotencyKey: string,
        paymentId: string,
        body: string,
      ): Promise<void> => {
        const refund = await tx.refund.findUnique({ where: { idempotencyKey } });
        if (!refund || refund.paymentId !== paymentId || refund.status !== 'PROCESSED') {
          throw conflict('Processed refund ledger row not found for audit repair', {
            code: 'REFUND_LEDGER_NOT_FOUND',
            paymentId,
            idempotencyKey,
          });
        }
        if (refund.supportCaseId && refund.supportCaseId !== caseId) {
          throw conflict('Refund ledger is already attributed to another support case', {
            code: 'REFUND_CASE_LINK_CONFLICT',
            paymentId,
            refundId: refund.id,
          });
        }
        if (refund.supportCaseAuditRecordedAt !== null) return;

        // Audit exactly the refund slice being authorized. Different partial
        // refunds on the same payment may legitimately reference different cases.
        const recorded = await tx.refund.updateMany({
          where: {
            idempotencyKey,
            paymentId,
            status: 'PROCESSED',
            supportCaseAuditRecordedAt: null,
            OR: [{ supportCaseId: null }, { supportCaseId: caseId }],
          },
          data: {
            supportCaseId: caseId,
            supportCaseAuditRecordedAt: new Date(),
          },
        });
        if (recorded.count === 0) return;

        const existingMessage = await tx.supportCaseMessage.findFirst({
          where: { caseId, authorId: actorId, authorRole: 'support', body },
          select: { id: true },
        });
        if (!existingMessage) {
          await tx.supportCaseMessage.create({
            data: { caseId, authorId: actorId, authorRole: 'support', body },
          });
        }
        await tx.supportCase.update({
          where: { id: caseId },
          data: { agentId: actorId },
        });
      };
      // The same Prisma transaction is exposed to the claim writer so the
      // durable PENDING refund row commits atomically with this case lock.
      return work(appendAuditNote, tx);
    },
    { maxWait: 5_000, timeout: 10_000 },
  );
}

export async function createCase(
  input: CreateCaseInput,
  deps: SupportServiceDeps,
): Promise<SupportCase> {
  if (!input.buyerId && !input.riderId) {
    throw badRequest('buyerId or riderId is required');
  }
  if (input.buyerId && input.riderId) {
    throw badRequest('buyerId and riderId are mutually exclusive');
  }
  // Attribution is bound to the authenticated actor: a caller cannot open a
  // case for a different buyer/rider and inherit that identity's order access.
  const actorRole = input.buyerId ? 'buyer' : 'rider';
  const actorId = (input.buyerId ?? input.riderId) as string;
  if (input.viewer.role !== actorRole || input.viewer.id !== actorId) {
    throw forbidden('Support case actor mismatch');
  }
  if (input.orderId) {
    // Fail closed: the order must belong to this buyer or be the rider's
    // current assignment. Same refusal for missing and foreign orders so the
    // response cannot confirm that an unrelated order exists.
    const allowed = deps.canAccessOrder
      ? await deps.canAccessOrder(input.orderId, input.viewer).catch(() => false)
      : false;
    if (!allowed) throw forbidden('Linked order not accessible');
  }
  const idempotencyKey = supportKey(input.idempotencyKey);
  const subject = input.subject.trim();
  const message = input.message.trim();
  let intent: SupportIntent = 'other';
  try {
    const c = await deps.classify(`${subject} ${message}`);
    intent = c.intent;
  } catch {
    intent = 'other';
  }
  const buyerId = input.buyerId ?? null;
  const riderId = input.riderId ?? null;
  const orderId = input.orderId ?? null;
  const payload = JSON.stringify({ subject, message, orderId });
  const idempotencyHash = idempotencyKey ? digest(payload) : undefined;

  const findReplay = async (client: Pick<Prisma.TransactionClient, 'supportCase'>) => {
    if (!idempotencyKey) return null;
    const existing = await client.supportCase.findFirst({
      where: { buyerId, riderId, storeId: null, idempotencyKey },
    });
    if (!existing) return null;
    // Early versions stored the canonical JSON instead of its digest.
    if (existing.idempotencyHash !== idempotencyHash && existing.idempotencyHash !== payload) {
      throw conflict('Idempotency-Key reused with a different support case payload', {
        code: 'IDEMPOTENCY_CONFLICT',
      });
    }
    return publicCase(existing);
  };

  return prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      // A null storeId cannot serialize customer creates through the store
      // index. Lock this actor's operation before the first read, even on a miss.
      await lockSupportCase(tx, digest(JSON.stringify(['create', buyerId, riderId, idempotencyKey])));
      const existing = await findReplay(tx);
      if (existing) return existing;
    }
    const created = await tx.supportCase.create({
      data: {
        buyerId,
        riderId,
        orderId,
        subject,
        intent,
        ...(idempotencyKey ? { idempotencyKey, idempotencyHash } : {}),
      },
    });
    await tx.supportCaseMessage.create({
      data: {
        caseId: created.id,
        authorId: input.buyerId ?? input.riderId ?? '',
        authorRole: input.riderId ? 'rider' : 'buyer',
        body: message,
      },
    });
    return publicCase(created);
  }).catch(async (error: unknown) => {
    // The unique index may win against a writer that did not take this lock.
    // PostgreSQL has already aborted the failed transaction, so read outside it.
    if (idempotencyKey && (error as { code?: unknown })?.code === 'P2002') {
      const winner = await findReplay(prisma);
      if (winner) return winner;
    }
    throw error;
  });
}

export async function listCases(opts: {
  buyerId?: string;
  riderId?: string;
  orderId?: string;
  status?: SupportCaseStatus;
  limit?: number;
}): Promise<SupportCase[]> {
  const rows = await prisma.supportCase.findMany({
    where: {
      ...(opts.buyerId ? { buyerId: opts.buyerId } : {}),
      ...(opts.riderId ? { riderId: opts.riderId } : {}),
      ...(opts.orderId ? { orderId: opts.orderId } : {}),
      ...(opts.status ? { status: opts.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: opts.limit ?? 50,
  });
  return rows.map(publicCase);
}

/**
 * Case timeline (Stage 1 W7). The case's own messages plus the order's
 * authoritative event trail, merged and ordered by time. The order events are
 * the truth about what happened to the order — a case message is what the
 * buyer said about it; the agent must see both, clearly separated.
 */
export async function getCaseTimeline(
  id: string,
  deps: SupportServiceDeps = { classify: async () => ({ intent: 'other' }) },
  viewer?: SupportOrderViewer,
): Promise<{ caseId: string; orderId: string | null; entries: SupportTimelineEntry[] }> {
  const supportCase = await getCase(id);
  if (!supportCase) throw notFound('Support case not found');
  const entries: SupportTimelineEntry[] = [];
  for (const msg of supportCase.messages ?? []) {
    entries.push({
      at: new Date(msg.createdAt).toISOString(),
      kind: 'case',
      label: msg.authorRole,
      actorId: msg.authorId,
      note: msg.body,
    });
  }
  if (supportCase.orderId && deps.orderTimeline) {
    // Re-authorize on every read: a case can predate linked-order validation,
    // and rider assignment can change after the case was opened. A failed
    // check degrades to the case messages instead of confirming the order.
    const allowed =
      viewer && deps.canAccessOrder
        ? await deps.canAccessOrder(supportCase.orderId, viewer).catch(() => false)
        : false;
    if (allowed) {
      try {
        for (const ev of await deps.orderTimeline(supportCase.orderId)) {
          entries.push(ev);
        }
      } catch {
        // The order trail is best-effort: a missing order must not hide the case.
      }
    }
  }
  entries.sort((a, b) => a.at.localeCompare(b.at));
  return { caseId: supportCase.id, orderId: supportCase.orderId, entries };
}

export async function getCase(id: string): Promise<SupportCase | null> {
  const row = await prisma.supportCase.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  return row ? publicCase(row) : null;
}

export async function replyToCase(
  id: string,
  opts: { authorId: string; authorRole: SupportAuthorRole; body: string; idempotencyKey?: string },
): Promise<SupportCaseMessage> {
  const rawKey = supportKey(opts.idempotencyKey);
  const body = opts.body.trim();
  // Keep this namespace and payload identical to the store reply route.
  // A legacy store case can already have its create key on message one.
  const idempotencyKey = rawKey ? 'reply/' + digest(JSON.stringify([id, opts.authorId, rawKey])) : undefined;
  const payload = JSON.stringify({ body });
  const idempotencyHash = idempotencyKey ? digest(payload) : undefined;

  return prisma.$transaction(async (tx) => {
    await lockSupportCase(tx, id);
    const existing = await tx.supportCase.findUnique({ where: { id } });
    if (!existing) throw notFound('Support case not found');
    if (opts.authorRole === 'buyer' && existing.buyerId !== opts.authorId) {
      throw forbidden('Only the case owner may reply as buyer');
    }
    if (opts.authorRole === 'rider' && existing.riderId !== opts.authorId) {
      throw forbidden('Only the case owner may reply as rider');
    }

    if (idempotencyKey && rawKey) {
      const lookup = (key: string) => tx.supportCaseMessage.findFirst({
        where: { caseId: id, authorId: opts.authorId, idempotencyKey: key },
      });
      const prior = (await lookup(idempotencyKey)) ?? (await lookup(rawKey));
      const initial = existing.storeId && existing.idempotencyKey === rawKey &&
        prior?.idempotencyKey === rawKey && prior.idempotencyHash === existing.idempotencyHash;
      if (prior && !initial) {
        if (prior.idempotencyHash !== idempotencyHash && prior.idempotencyHash !== payload &&
            prior.idempotencyHash !== digest(JSON.stringify({ message: body }))) {
          throw conflict('Idempotency-Key reused with a different reply payload', {
            code: 'IDEMPOTENCY_CONFLICT',
          });
        }
        return publicMessage(prior);
      }
    }

    // Replaying an authorized, committed reply above does not reopen the case.
    if (existing.status === TERMINAL) throw conflict('Support case is closed');
    const customer = opts.authorRole === 'buyer' || opts.authorRole === 'rider';
    if (customer && existing.status !== OPEN) throw conflict('Support case is not open for replies');
    const msg = await tx.supportCaseMessage.create({
      data: {
        caseId: id,
        authorId: opts.authorId,
        authorRole: opts.authorRole,
        body,
        ...(idempotencyKey ? { idempotencyKey, idempotencyHash } : {}),
      },
    });
    if (!customer) {
      await tx.supportCase.update({
        where: { id },
        data: { agentId: opts.authorId },
      });
    }
    return publicMessage(msg);
  });
}

export async function updateCase(
  id: string,
  opts: { status?: SupportCaseStatus; intent?: SupportIntent; agentId: string },
): Promise<SupportCase> {
  return prisma.$transaction(
    async (tx) => {
      // Case closure/reclassification must wait for any in-flight authorized
      // refund that holds this same case-scoped advisory transaction lock.
      await lockSupportCase(tx, id);
      const existing = await tx.supportCase.findUnique({ where: { id } });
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

      const statusOrIntentChanges =
        (opts.status !== undefined && opts.status !== existing.status) ||
        (opts.intent !== undefined && opts.intent !== existing.intent);
      if (statusOrIntentChanges) {
        const unresolvedRefund = await tx.refund.findFirst({
          where: {
            supportCaseId: id,
            OR: [
              { status: 'PENDING' },
              { status: 'PROCESSED', supportCaseAuditRecordedAt: null },
            ],
          },
          select: { id: true, status: true },
        });
        if (unresolvedRefund) {
          throw conflict('Support case cannot change while its refund is pending reconciliation', {
            code: 'REFUND_RECONCILIATION_REQUIRED',
            refundId: unresolvedRefund.id,
            refundStatus: unresolvedRefund.status,
          });
        }
      }

      const updated = await tx.supportCase.update({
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
      return publicCase(updated);
    },
    { maxWait: 5_000, timeout: 10_000 },
  );
}
