import { prisma } from '@faltu/db';
import { conflict, notFound } from '@faltu/utils/error';
import type {
  ReturnReasonCode,
  ReturnRequest,
  ReturnResolutionType,
} from './types.js';

export interface ReturnsServiceDeps {
  /**
   * Existing order flow: enforces DELIVERED + return window, sets order to
   * RETURN_REQUESTED. Throws when order not returnable.
   */
  requestReturn: (
    orderId: string,
    buyerId: string,
    reason?: string,
    code?: string,
  ) => Promise<{ id: string; status: string } | null>;
  /**
   * Existing order flow: RETURN_REQUESTED → RETURNED, restocks AVAILABLE,
   * auto-refunds CONFIRMED payment via onReturnCompleted.
   */
  completeReturn: (
    orderId: string,
    actorId: string,
  ) => Promise<{ id: string; status: string } | null>;
}

export interface CreateReturnInput {
  orderId: string;
  buyerId: string;
  reasonCode: ReturnReasonCode;
  description?: string;
  evidenceUrls?: string[];
}

export async function createReturnRequest(
  input: CreateReturnInput,
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const existing = await prisma.returnRequest.findUnique({
    where: { orderId: input.orderId },
  });
  if (existing) {
    throw conflict(
      `Return already requested for order (status ${existing.status})`,
      { returnId: existing.id },
    );
  }
  // Gate on the order flow first — order stays DELIVERED until this succeeds.
  const order = await deps.requestReturn(
    input.orderId,
    input.buyerId,
    input.description,
    input.reasonCode,
  );
  if (!order) throw notFound('Order');
  const row = await prisma.returnRequest.create({
    data: {
      orderId: input.orderId,
      buyerId: input.buyerId,
      reasonCode: input.reasonCode,
      description: input.description,
      evidenceUrls: input.evidenceUrls?.length ? input.evidenceUrls : undefined,
    },
  });
  return mapReturn(row);
}

export async function getReturnRequest(id: string): Promise<ReturnRequest | null> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  return row ? mapReturn(row) : null;
}

export async function listReturnRequests(opts: {
  buyerId?: string;
  status?: string;
  limit?: number;
}): Promise<ReturnRequest[]> {
  const rows = await prisma.returnRequest.findMany({
    where: {
      ...(opts.buyerId ? { buyerId: opts.buyerId } : {}),
      ...(opts.status ? { status: opts.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(opts.limit ?? 50, 200),
  });
  return rows.map(mapReturn);
}

/** Buyer cancels a PENDING return. Order stays RETURN_REQUESTED (support may still complete it). */
export async function cancelReturnRequest(
  id: string,
  buyerId: string,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.buyerId !== buyerId) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only cancel a PENDING return (got ${row.status})`);
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: { status: 'CANCELLED', resolvedAt: new Date() },
  });
  return mapReturn(updated);
}

/**
 * Ops inspection decision: verified → restock + refund via order flow,
 * rejected → RESOLVED REJECTED. Single-step; no INSPECTING stage.
 */
export async function inspectReturn(
  id: string,
  actorId: string,
  body: { verified: boolean; notes?: string; fssaiFlag?: boolean },
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only inspect a PENDING return (got ${row.status})`);
  }
  const resolutionType: ReturnResolutionType = body.verified ? 'REFUND' : 'REJECTED';
  if (body.verified) {
    // Restock + auto-refund; payment ledger is the amount source of truth.
    const order = await deps.completeReturn(row.orderId, actorId);
    if (!order) throw notFound('Order');
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      verified: body.verified,
      inspectorNotes: body.notes,
      fssaiFlag: body.fssaiFlag ?? false,
      resolutionType,
      resolutionNotes: body.notes,
      resolvedAt: new Date(),
    },
  });
  return mapReturn(updated);
}

/** Admin override resolution on a PENDING return. REFUND also completes the order flow. */
export async function resolveReturn(
  id: string,
  actorId: string,
  body: { type: ReturnResolutionType; amountPaisa?: number; notes?: string },
  deps: ReturnsServiceDeps,
): Promise<ReturnRequest> {
  const row = await prisma.returnRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Return');
  if (row.status !== 'PENDING') {
    throw conflict(`Can only resolve a PENDING return (got ${row.status})`);
  }
  if (body.type === 'REFUND') {
    const order = await deps.completeReturn(row.orderId, actorId);
    if (!order) throw notFound('Order');
  }
  const updated = await prisma.returnRequest.update({
    where: { id },
    data: {
      status: 'RESOLVED',
      resolutionType: body.type,
      resolutionAmountPaisa: body.amountPaisa,
      resolutionNotes: body.notes,
      resolvedAt: new Date(),
    },
  });
  return mapReturn(updated);
}

function mapReturn(row: {
  id: string;
  orderId: string;
  buyerId: string;
  reasonCode: string;
  description: string | null;
  evidenceUrls: unknown;
  status: string;
  verified: boolean | null;
  inspectorNotes: string | null;
  fssaiFlag: boolean;
  resolutionType: string | null;
  resolutionAmountPaisa: number | null;
  resolutionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}): ReturnRequest {
  return {
    id: row.id,
    orderId: row.orderId,
    buyerId: row.buyerId,
    reasonCode: row.reasonCode as ReturnReasonCode,
    description: row.description,
    evidenceUrls: Array.isArray(row.evidenceUrls) ? (row.evidenceUrls as string[]) : [],
    status: row.status as ReturnRequest['status'],
    verified: row.verified,
    inspectorNotes: row.inspectorNotes,
    fssaiFlag: row.fssaiFlag,
    resolutionType: row.resolutionType as ReturnResolutionType | null,
    resolutionAmountPaisa: row.resolutionAmountPaisa,
    resolutionNotes: row.resolutionNotes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}
