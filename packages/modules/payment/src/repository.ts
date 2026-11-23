import { createHash } from 'node:crypto';
import { prisma } from '@faltu/db';
import type { Prisma } from '@faltu/db';
import { badRequest, conflict, notFound } from '@faltu/utils/error';
import type { CreateCheckoutInput, Payment, Refund } from './types.js';

function toPayment(row: {
  id: string;
  orderId: string;
  userId: string;
  amountPaisa: number;
  refundedAmountPaisa: number | null;
  status: string;
  provider: string;
  gatewayTxId: string | null;
  razorpayOrderId?: string | null;
  youpiPaymentId?: string | null;
  cardFingerprint?: string | null;
  createdAt: Date;
  updatedAt: Date;
}): Payment {
  return {
    id: row.id,
    orderId: row.orderId,
    userId: row.userId,
    amountPaisa: row.amountPaisa,
    refundedAmountPaisa: row.refundedAmountPaisa,
    status: row.status as Payment['status'],
    provider: row.provider,
    gatewayTxId: row.gatewayTxId ?? undefined,
    razorpayOrderId: row.razorpayOrderId ?? null,
    youpiPaymentId: row.youpiPaymentId ?? null,
    cardFingerprint: row.cardFingerprint ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Durable receipts for signed YouPI notifications. The inbox only acknowledges
 * an advisory event; it MUST NOT mutate Payment, Order, Refund or stock.
 *
 * Delivery IDs are stable across upstream retries. Legacy V1 events without
 * one are deduplicated by their exact signed-body SHA-256. The PK is a DB
 * concurrency guard, so Redis loss, restart or two servers cannot double-log
 * the same signed delivery.
 */
export async function recordYoupiWebhookDelivery(input: {
  paymentId: string;
  gatewayPaymentId: string;
  eventName: string;
  rawBody: string;
  deliveryId?: string;
}): Promise<{ duplicate: boolean }> {
  if (input.deliveryId !== undefined &&
      !/^[A-Za-z0-9._:-]{1,128}$/.test(input.deliveryId)) {
    throw badRequest('Invalid YouPI delivery identifier');
  }
  const bodySha256 = createHash('sha256').update(input.rawBody, 'utf8').digest('hex');
  const deliveryKey = input.deliveryId
    ? `id:${input.deliveryId}`
    : `legacy-body:${bodySha256}`;
  try {
    await prisma.youpiWebhookDelivery.create({
      data: {
        deliveryKey,
        paymentId: input.paymentId,
        gatewayPaymentId: input.gatewayPaymentId,
        eventName: input.eventName,
        bodySha256,
      },
    });
    return { duplicate: false };
  } catch (err) {
    if ((err as { code?: string })?.code !== 'P2002') throw err;
    // Only an exact byte-for-byte replay may be acknowledged as a duplicate.
    // Reusing a delivery ID with different signed contents is a conflict.
    const existing = await prisma.youpiWebhookDelivery.findUnique({
      where: { deliveryKey },
    });
    if (!existing ||
        existing.paymentId !== input.paymentId ||
        existing.gatewayPaymentId !== input.gatewayPaymentId ||
        existing.eventName !== input.eventName ||
        existing.bodySha256 !== bodySha256) {
      throw conflict('YouPI delivery key reused with inconsistent event', {
        code: 'YOUPI_DELIVERY_CONFLICT',
      });
    }
    return { duplicate: true };
  }
}

export async function findById(id: string): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({ where: { id } });
  if (!row) return null;
  return toPayment(row);
}

/**
 * Link one gateway-created YouPI hosted session to one internal Payment.
 * The DB unique constraint stops cross-payment reuse; this compare-and-set
 * refuses gateway ID rotation on retries. This is not settlement evidence.
 */
export async function linkYoupiCheckout(paymentId: string, providerSessionId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(providerSessionId)) {
    throw conflict('Invalid YouPI checkout session identifier', {
      code: 'YOUPI_SESSION_INVALID',
    });
  }
  try {
    const updated = await prisma.payment.updateMany({
      where: {
        id: paymentId,
        provider: 'youpi',
        status: 'PENDING',
        youpiPaymentId: null,
      },
      data: { youpiPaymentId: providerSessionId },
    });
    if (updated.count === 1) return;
  } catch (err) {
    if ((err as { code?: string })?.code !== 'P2002') throw err;
    // Unique constraint: another internal payment already owns this session.
    throw conflict('YouPI checkout session belongs to another payment', {
      code: 'YOUPI_SESSION_CONFLICT',
    });
  }
  const existing = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (
    existing?.provider !== 'youpi' ||
    existing.status !== 'PENDING' ||
    existing.youpiPaymentId !== providerSessionId
  ) {
    throw conflict('YouPI checkout session changed or payment is no longer pending', {
      code: 'YOUPI_SESSION_CONFLICT',
    });
  }
}

export async function findByGatewayTxId(gatewayTxId: string): Promise<Payment | null> {
  const row = await prisma.payment.findFirst({ where: { gatewayTxId } });
  if (!row) return null;
  return toPayment(row);
}

export async function findByOrderId(orderId: string): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({ where: { orderId } });
  if (!row) return null;
  return toPayment(row);
}

export async function findByRazorpayOrderId(razorpayOrderId: string): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({ where: { razorpayOrderId } });
  if (!row) return null;
  return toPayment(row);
}

export async function claimRazorpayOrderId(id: string, razorpayOrderId: string): Promise<Payment | null> {
  // Never let a provider order be claimed by two different internal payments.
  const owner = await prisma.payment.findUnique({ where: { razorpayOrderId } });
  if (owner && owner.id !== id) {
    throw conflict('Razorpay order already linked to another payment', {
      code: 'RAZORPAY_ORDER_CONFLICT',
      razorpayOrderId,
      paymentId: owner.id,
    });
  }
  // Conditional persistence: only claim when no provider order is stored yet.
  // This closes the race between two workers recovering/creating for the same row.
  await prisma.payment.updateMany({
    where: { id, razorpayOrderId: null },
    data: { razorpayOrderId },
  });
  const row = await prisma.payment.findUnique({ where: { id } });
  if (!row) return null;
  return toPayment(row);
}

export async function updateRazorpayOrderId(id: string, razorpayOrderId: string): Promise<Payment | null> {
  return claimRazorpayOrderId(id, razorpayOrderId);
}

export async function findByIdempotencyKey(idempotencyKey: string): Promise<Payment | null> {
  const row = await prisma.payment.findUnique({ where: { idempotencyKey } });
  if (!row) return null;
  return toPayment(row);
}

/**
 * A payment.failed callback can precede payment.captured for the same Razorpay
 * entity. Before refunding that late capture, atomically restore the captured
 * payment state and persist the refund intent. If the process exits after this
 * commit, a duplicate capture callback can find the PENDING refund claim and
 * resume the same idempotent provider refund.
 */
export async function prepareLateCaptureRefund(input: {
  paymentId: string;
  gatewayTxId: string;
  actorId: string;
  reason: string;
}): Promise<{ payment: Payment; refund: Refund }> {
  return prisma.$transaction(async (tx) => {
    let paymentRow = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!paymentRow) throw notFound('Payment');
    if (paymentRow.gatewayTxId !== input.gatewayTxId) {
      throw conflict('Captured transaction does not match the stored payment entity', {
        code: 'LATE_CAPTURE_TX_MISMATCH',
        paymentId: input.paymentId,
      });
    }
    if (paymentRow.status === 'FAILED') {
      const changed = await tx.payment.updateMany({
        where: {
          id: input.paymentId,
          status: 'FAILED',
          gatewayTxId: input.gatewayTxId,
        },
        data: { status: 'CONFIRMED' },
      });
      if (changed.count !== 1) {
        paymentRow = await tx.payment.findUnique({ where: { id: input.paymentId } });
      } else {
        paymentRow = await tx.payment.findUnique({ where: { id: input.paymentId } });
      }
    }
    if (!paymentRow) throw notFound('Payment');
    if (paymentRow.status === 'REFUNDED') {
      const committedRefund = await tx.refund.findUnique({
        where: { idempotencyKey: `refund_${paymentRow.id}` },
      });
      if (!committedRefund) {
        throw conflict('Late-capture payment is already refunded but its ledger row is missing', {
          code: 'LATE_CAPTURE_REFUND_LEDGER_MISSING',
          paymentId: input.paymentId,
        });
      }
      return { payment: toPayment(paymentRow), refund: toRefund(committedRefund) };
    }
    if (paymentRow.status !== 'CONFIRMED') {
      throw conflict('Late capture payment could not be claimed for refund', {
        code: 'LATE_CAPTURE_PAYMENT_CLAIM_FAILED',
        paymentId: input.paymentId,
      });
    }
    const refundableAmount = paymentRow.amountPaisa - (paymentRow.refundedAmountPaisa ?? 0);
    if (refundableAmount <= 0) {
      throw conflict('Late capture has no refundable balance', {
        code: 'LATE_CAPTURE_NO_REFUND_BALANCE',
        paymentId: input.paymentId,
      });
    }
    const refund = await upsertRefundRow(
      {
        idempotencyKey: `refund_${paymentRow.id}`,
        paymentId: paymentRow.id,
        orderId: paymentRow.orderId,
        amountPaisa: refundableAmount,
        status: 'PENDING',
        reason: input.reason,
        actorId: input.actorId,
      },
      tx,
    );
    return { payment: toPayment(paymentRow), refund };
  });
}

export async function findRefundByIdempotencyKey(idempotencyKey: string): Promise<Refund | null> {
  const row = await prisma.refund.findUnique({ where: { idempotencyKey } });
  return row ? toRefund(row) : null;
}

export async function listPayments(
  filter: {
    status?: string;
    /** Stage 83 */
    limit?: number;
    offset?: number;
    /** Stage 90 */
    provider?: string;
    /** Stage 94 */
    sort?:
      | 'created_asc'
      | 'created_desc'
      | 'amount_asc'
      | 'amount_desc'
      | 'status_asc'
      | 'status_desc'
      | 'provider_asc'
      | 'provider_desc'
      | 'userId_asc'
      | 'userId_desc'
      | 'orderId_asc'
      | 'orderId_desc'
      | 'gatewayTxId_asc'
      | 'gatewayTxId_desc';
    /** Stage 108 */
    minAmountPaisa?: number;
    maxAmountPaisa?: number;
    /** Stage 532 */
    exactAmountPaisa?: number;
    /** Stage 117 */
    userId?: string;
    /** Stage 131: createdAt window (ISO). */
    since?: string;
    until?: string;
    /** Stage 141 */
    orderId?: string;
    /** Stage 159: provider startsWith */
    providerPrefix?: string;
    /** Stage 168: require/exclude gatewayTxId */
    hasGatewayTx?: boolean;
    /** Stage 172: status startsWith (ignored when status exact set) */
    statusPrefix?: string;
    /** Stage 188 */
    orderIdPrefix?: string;
    /** Stage 192 */
    userIdPrefix?: string;
    /** Stage 202 */
    gatewayTxIdPrefix?: string;
    /** Stage 212 */
    providerSuffix?: string;
    /** Stage 222 */
    statusSuffix?: string;
    /** Stage 462 */
    statusContains?: string;
    /** Stage 471 */
    excludeStatusContains?: string;
    /** Stage 488 */
    excludeStatusSuffix?: string;
    /** Stage 498 */
    gatewayTxId?: string;
    /** Stage 504 */
    excludeGatewayTxId?: string;
    /** Stage 232 */
    updatedSince?: string;
    updatedUntil?: string;
    /** Stage 242 */
    userIdSuffix?: string;
    /** Stage 252 */
    orderIdSuffix?: string;
    /** Stage 261 */
    excludeStatus?: string;
    /** Stage 262 */
    gatewayTxIdSuffix?: string;
    /** Stage 272 */
    excludeProvider?: string;
    /** Stage 292 */
    excludeProviderPrefix?: string;
    /** Stage 302 */
    excludeStatusPrefix?: string;
    /** Stage 312 */
    excludeProviderSuffix?: string;
    /** Stage 322 */
    excludeUserId?: string;
    /** Stage 332 */
    excludeOrderIdPrefix?: string;
    /** Stage 515 */
    excludeOrderId?: string;
    /** Stage 342 */
    excludeGatewayTxIdPrefix?: string;
    /** Stage 352 */
    excludeOrderIdSuffix?: string;
    /** Stage 362 */
    excludeGatewayTxIdSuffix?: string;
    /** Stage 372 */
    excludeProviderContains?: string;
    /** Stage 381 */
    excludeOrderIdContains?: string;
    /** Stage 382 */
    excludeUserIdPrefix?: string;
    /** Stage 392 */
    excludeUserIdSuffix?: string;
    /** Stage 402 */
    excludeUserIdContains?: string;
    /** Stage 421 */
    excludeGatewayTxIdContains?: string;
    /** Stage 432 */
    providerContains?: string;
    /** Stage 442 */
    orderIdContains?: string;
    userIdContains?: string;
    gatewayTxIdContains?: string;
  } = {},
): Promise<Payment[]> {
  const n = filter.limit === undefined ? 200 : Math.floor(Number(filter.limit));
  const take = Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 200;
  const off = filter.offset === undefined ? 0 : Math.floor(Number(filter.offset));
  const skip = Number.isFinite(off) && off > 0 ? Math.min(10_000, off) : 0;
  const orderBy =
    filter.sort === 'created_asc'
      ? { createdAt: 'asc' as const }
      : filter.sort === 'amount_asc'
        ? { amountPaisa: 'asc' as const }
        : filter.sort === 'amount_desc'
          ? { amountPaisa: 'desc' as const }
          : filter.sort === 'status_asc'
            ? { status: 'asc' as const }
            : filter.sort === 'status_desc'
              ? { status: 'desc' as const }
              : filter.sort === 'provider_asc'
                ? { provider: 'asc' as const }
                : filter.sort === 'provider_desc'
                  ? { provider: 'desc' as const }
                  : filter.sort === 'userId_asc'
                    ? { userId: 'asc' as const }
                    : filter.sort === 'userId_desc'
                      ? { userId: 'desc' as const }
                      : filter.sort === 'orderId_asc'
                        ? { orderId: 'asc' as const }
                        : filter.sort === 'orderId_desc'
                          ? { orderId: 'desc' as const }
                          : filter.sort === 'gatewayTxId_asc'
                            ? { gatewayTxId: 'asc' as const }
                            : filter.sort === 'gatewayTxId_desc'
                              ? { gatewayTxId: 'desc' as const }
                              : { createdAt: 'desc' as const };
  const createdAt: { gte?: Date; lte?: Date } = {};
  if (filter.since) {
    const d = new Date(filter.since);
    if (!Number.isNaN(d.getTime())) createdAt.gte = d;
  }
  if (filter.until) {
    const d = new Date(filter.until);
    if (!Number.isNaN(d.getTime())) createdAt.lte = d;
  }
  const where: Record<string, unknown> = {};
  // Stage 532
  if (filter.exactAmountPaisa !== undefined) {
    const n = Number(filter.exactAmountPaisa);
    if (Number.isInteger(n) && n >= 0) where.amountPaisa = n;
  } else {
    const amount: { gte?: number; lte?: number } = {};
    if (filter.minAmountPaisa !== undefined) amount.gte = filter.minAmountPaisa;
    if (filter.maxAmountPaisa !== undefined) amount.lte = filter.maxAmountPaisa;
    if (amount.gte !== undefined || amount.lte !== undefined) where.amountPaisa = amount;
  }
  // status
  if (filter.status) where.status = filter.status;
  else if (filter.statusPrefix) where.status = { startsWith: filter.statusPrefix };
  else if (filter.statusSuffix) where.status = { endsWith: filter.statusSuffix };
  else if (filter.statusContains) where.status = { contains: filter.statusContains };
  else if (filter.excludeStatus) where.status = { not: filter.excludeStatus };
  else if (filter.excludeStatusPrefix) where.NOT = { ...(where.NOT as object || {}), status: { startsWith: filter.excludeStatusPrefix } };
  else if (filter.excludeStatusSuffix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), status: { endsWith: filter.excludeStatusSuffix } };
  else if (filter.excludeStatusContains) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), status: { contains: filter.excludeStatusContains } };
  // provider
  if (filter.provider) where.provider = filter.provider;
  else if (filter.providerPrefix) where.provider = { startsWith: filter.providerPrefix };
  else if (filter.providerSuffix) where.provider = { endsWith: filter.providerSuffix };
  else if (filter.excludeProvider) where.provider = { not: filter.excludeProvider };
  else if (filter.excludeProviderPrefix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { startsWith: filter.excludeProviderPrefix } };
  else if (filter.excludeProviderSuffix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { endsWith: filter.excludeProviderSuffix } };
  else if (filter.excludeProviderContains) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), provider: { contains: filter.excludeProviderContains } };
  else if (filter.providerContains) where.provider = { contains: filter.providerContains };
  // userId
  if (filter.userId) where.userId = filter.userId;
  else if (filter.userIdPrefix) where.userId = { startsWith: filter.userIdPrefix };
  else if (filter.userIdSuffix) where.userId = { endsWith: filter.userIdSuffix };
  else if (filter.excludeUserId) where.userId = { not: filter.excludeUserId };
  else if (filter.excludeUserIdPrefix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { startsWith: filter.excludeUserIdPrefix } };
  else if (filter.excludeUserIdSuffix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { endsWith: filter.excludeUserIdSuffix } };
  else if (filter.excludeUserIdContains) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), userId: { contains: filter.excludeUserIdContains } };
  else if (filter.userIdContains) where.userId = { contains: filter.userIdContains };
  // orderId
  if (filter.orderId) where.orderId = filter.orderId;
  else if (filter.excludeOrderId) where.orderId = { not: filter.excludeOrderId };
  else if (filter.orderIdPrefix) where.orderId = { startsWith: filter.orderIdPrefix };
  else if (filter.orderIdSuffix) where.orderId = { endsWith: filter.orderIdSuffix };
  else if (filter.excludeOrderIdPrefix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { startsWith: filter.excludeOrderIdPrefix } };
  else if (filter.excludeOrderIdSuffix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { endsWith: filter.excludeOrderIdSuffix } };
  else if (filter.excludeOrderIdContains) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), orderId: { contains: filter.excludeOrderIdContains } };
  else if (filter.orderIdContains) where.orderId = { contains: filter.orderIdContains };
  if (createdAt.gte !== undefined || createdAt.lte !== undefined) where.createdAt = createdAt;
  {
    const u: { gte?: Date; lte?: Date } = {};
    if (filter.updatedSince) {
      const d = new Date(filter.updatedSince);
      if (!Number.isNaN(d.getTime())) u.gte = d;
    }
    if (filter.updatedUntil) {
      const d = new Date(filter.updatedUntil);
      if (!Number.isNaN(d.getTime())) u.lte = d;
    }
    if (u.gte !== undefined || u.lte !== undefined) where.updatedAt = u;
  }
  Object.assign(where, opts_has_gateway(filter.hasGatewayTx));
  // gatewayTxId
  if (filter.gatewayTxId) where.gatewayTxId = filter.gatewayTxId;
  else if (filter.excludeGatewayTxId) where.gatewayTxId = { not: filter.excludeGatewayTxId };
  else if (filter.gatewayTxIdPrefix) where.gatewayTxId = { startsWith: filter.gatewayTxIdPrefix };
  else if (filter.gatewayTxIdSuffix) where.gatewayTxId = { endsWith: filter.gatewayTxIdSuffix };
  else if (filter.excludeGatewayTxIdPrefix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { startsWith: filter.excludeGatewayTxIdPrefix } };
  else if (filter.excludeGatewayTxIdSuffix) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { endsWith: filter.excludeGatewayTxIdSuffix } };
  else if (filter.excludeGatewayTxIdContains) where.NOT = { ...(typeof where.NOT === 'object' && where.NOT ? where.NOT : {}), gatewayTxId: { contains: filter.excludeGatewayTxIdContains } };
  else if (filter.gatewayTxIdContains) where.gatewayTxId = { contains: filter.gatewayTxIdContains };

  const rows = await prisma.payment.findMany({
    where: where as Prisma.PaymentWhereInput,
    orderBy,
    take,
    skip,
  });
  return rows.map(toPayment);
}

function opts_has_gateway(
  has?: boolean,
): { gatewayTxId: { not: null } } | { gatewayTxId: null } | Record<string, never> {
  if (has === true) return { gatewayTxId: { not: null } };
  if (has === false) return { gatewayTxId: null };
  return {};
}

export async function create(input: CreateCheckoutInput): Promise<Payment> {
  try {
    const row = await prisma.payment.create({
      data: {
        orderId: input.orderId,
        userId: input.userId,
        amountPaisa: input.amountPaisa,
        provider: input.provider,
        status: 'PENDING',
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        ...(input.cardFingerprint ? { cardFingerprint: input.cardFingerprint } : {}),
      },
    });
    return toPayment(row);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'P2002' && !input.idempotencyKey) {
      throw conflict('Payment already exists for order', { code: 'PAYMENT_EXISTS', orderId: input.orderId });
    }
    // With an Idempotency-Key, P2002 (orderId OR idempotencyKey constraint)
    // surfaces raw — the service resolves the concurrent same-key race (replay
    // winner / IDEMPOTENCY_KEY_CONFLICT / PAYMENT_EXISTS), like confirmPayment
    // re-fetches after a lost update.
    throw err;
  }
}

export async function updateStatus(id: string, status: string, gatewayTxId?: string): Promise<Payment | null> {
  const [row] = await prisma.$transaction(async (tx) => {
    if (gatewayTxId)
      await tx.processedWebhook
        .upsert({ where: { gatewayTxId }, create: { gatewayTxId }, update: {} })
        .catch(() => undefined);
    const updated = await tx.payment.update({
      where: { id },
      data: { status, ...(gatewayTxId ? { gatewayTxId } : {}) },
    });
    return [updated];
  });
  return toPayment(row);
}

/**
 * Apply an immediately processed refund slice and its ledger state atomically.
 * This shares the refund-row lock/order with webhook reconciliation so an API
 * response racing its webhook cannot add the same refund amount twice.
 */
export async function applyRefundSlice(input: {
  idempotencyKey: string;
  paymentId: string;
  orderId: string;
  amountPaisa: number;
  expectedPaymentAmountPaisa: number;
  expectedPreviousRefundedPaisa: number | null;
  expectedNextRefundedPaisa: number;
  status: 'CONFIRMED' | 'REFUNDED';
  pspRefundId?: string;
  reason?: string;
  actorId?: string;
  supportCaseId?: string;
}): Promise<Payment | null> {
  if (
    input.expectedNextRefundedPaisa !== (input.expectedPreviousRefundedPaisa ?? 0) + input.amountPaisa ||
    input.expectedNextRefundedPaisa > input.expectedPaymentAmountPaisa
  ) {
    throw new Error('REFUND_AMOUNT_TOTAL_MISMATCH');
  }

  await prisma.$transaction(async (tx) => {
    const existing = await tx.refund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (
        existing.paymentId !== input.paymentId ||
        existing.orderId !== input.orderId ||
        existing.amountPaisa !== input.amountPaisa
      ) {
        throw new Error('REFUND_IDEMPOTENCY_KEY_CONFLICT');
      }
      // Another concurrent request already committed this exact chain. The
      // ledger row is our idempotency guard; repair its durable side effect if
      // this is the full-refund chain and the payment is already fully refunded.
      if (existing.status === 'PROCESSED') {
        if (input.status === 'REFUNDED') {
          const currentPayment = await tx.payment.findUnique({ where: { id: input.paymentId } });
          if (currentPayment?.status === 'REFUNDED') {
            await enqueueRefundOrderSideEffect(tx, {
              refundId: existing.id,
              orderId: input.orderId,
              actorId: input.actorId ?? existing.actorId ?? 'system:refund',
            });
          }
        }
        return;
      }
    }

    // Acquire/advance the ledger row first; on a failed compare-and-set below,
    // the thrown error rolls this write back with the transaction.
    await tx.refund.upsert({
      where: { idempotencyKey: input.idempotencyKey },
      create: {
        idempotencyKey: input.idempotencyKey,
        paymentId: input.paymentId,
        orderId: input.orderId,
        amountPaisa: input.amountPaisa,
        status: 'PROCESSED',
        pspRefundId: input.pspRefundId,
        reason: input.reason,
        actorId: input.actorId,
        ...(input.supportCaseId ? { supportCaseId: input.supportCaseId } : {}),
      },
      update: {
        status: 'PROCESSED',
        ...(input.supportCaseId ? { supportCaseId: input.supportCaseId } : {}),
        ...(input.pspRefundId ? { pspRefundId: input.pspRefundId } : {}),
        ...(input.actorId ? { actorId: input.actorId } : {}),
      },
    });

    const paymentClaim = await tx.payment.updateMany({
      where: {
        id: input.paymentId,
        orderId: input.orderId,
        status: 'CONFIRMED',
        amountPaisa: input.expectedPaymentAmountPaisa,
        refundedAmountPaisa: input.expectedPreviousRefundedPaisa,
      },
      data: {
        refundedAmountPaisa: input.expectedNextRefundedPaisa,
        status: input.status,
        refundRetryCount: 0,
      },
    });
    if (paymentClaim.count === 0) {
      // A concurrent callback may have committed this same refund after our
      // ledger read. If both its final ledger state and cumulative payment
      // total match this exact idempotency chain, treat the race as a replay.
      // Otherwise fail so callers reload truth rather than report success from
      // a stale snapshot.
      const [currentRefund, currentPayment] = await Promise.all([
        tx.refund.findUnique({ where: { idempotencyKey: input.idempotencyKey } }),
        tx.payment.findUnique({ where: { id: input.paymentId } }),
      ]);
      const sameCommittedSlice =
        currentRefund?.status === 'PROCESSED' &&
        currentRefund.paymentId === input.paymentId &&
        currentRefund.orderId === input.orderId &&
        currentRefund.amountPaisa === input.amountPaisa &&
        currentPayment?.refundedAmountPaisa === input.expectedNextRefundedPaisa &&
        currentPayment?.status === input.status;
      if (!sameCommittedSlice) {
        throw new Error('REFUND_PAYMENT_RECONCILIATION_RACE');
      }
    }

    if (input.status === 'REFUNDED') {
      const committedRefund = await tx.refund.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (!committedRefund) throw new Error('Committed refund ledger row could not be reloaded');
      await enqueueRefundOrderSideEffect(tx, {
        refundId: committedRefund.id,
        orderId: input.orderId,
        actorId: input.actorId ?? committedRefund.actorId ?? 'system:refund',
      });
    }
  });

  return findById(input.paymentId);
}

/** Update refunded amount + status. `status` is 'REFUNDED' for a full refund or
 *  'CONFIRMED' for a partial slice. `expectedPreviousRefundedPaisa` is an
 *  optimistic-lock guard so concurrent slices cannot both apply. */
export async function updateRefunded(
  id: string,
  refundedAmountPaisa?: number,
  status = 'REFUNDED',
  expectedPreviousRefundedPaisa?: number | null,
): Promise<Payment | null> {
  const where: Record<string, unknown> = { id, status: 'CONFIRMED' };
  if (expectedPreviousRefundedPaisa !== undefined) {
    where.refundedAmountPaisa = expectedPreviousRefundedPaisa;
  }
  const res = await prisma.payment.updateMany({
    where: where as never,
    data: { status, refundedAmountPaisa: refundedAmountPaisa ?? null, refundRetryCount: 0 },
  });
  if ((res?.count ?? 0) === 0) return null;
  return findById(id);
}

/**
 * Atomic attempt counter for refunds stuck at REFUND_PENDING (PSP accepted the
 * refund but hasn't processed it). Increments on CONFIRMED only; returns the
 * new count, or null when the payment left CONFIRMED (race lost).
 */
export async function bumpRefundRetry(id: string): Promise<number | null> {
  const res = await prisma.payment.updateMany({
    where: { id, status: 'CONFIRMED' },
    data: { refundRetryCount: { increment: 1 } },
  });
  if ((res?.count ?? 0) === 0) return null;
  const row = await prisma.payment.findUnique({ where: { id }, select: { refundRetryCount: true } });
  return row?.refundRetryCount ?? 1;
}

/**
 * Race-safe confirm: atomically flips PENDING → CONFIRMED only if not already
 * confirmed, then returns the row. Returns null when the payment was already
 * CONFIRMED (under any tx id) or when another payment claimed the tx id
 * (P2002 on the @unique gatewayTxId) — callers re-fetch by tx id then.
 */
export async function confirmById(
  id: string,
  gatewayTxId: string,
  allowedProvider?: 'mock',
): Promise<Payment | null> {
  try {
    const row = await prisma.$transaction(async (tx) => {
      const res = await tx.payment.updateMany({
        // For the direct confirmation test seam, provider identity must be
        // checked atomically with PENDING status. Legacy signed webhooks use
        // the separate provider-verified service path, without this mock gate.
        where: { id, status: 'PENDING', ...(allowedProvider ? { provider: allowedProvider } : {}) },
        data: { status: 'CONFIRMED', gatewayTxId },
      });
      // A stale, missing or non-mock payment must not leave a stray
      // ProcessedWebhook claim behind. Both operations are one transaction.
      if (res.count === 0) return null;
      await tx.processedWebhook.upsert({
        where: { gatewayTxId },
        create: { gatewayTxId },
        update: {},
      });
      return tx.payment.findUnique({ where: { id } });
    });
    return row ? toPayment(row) : null;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'P2002') return null;
    throw err;
  }
}

/**
 * Race-safe fail: atomically flips PENDING → FAILED only if not already
 * confirmed/failed, then returns the row. Returns null when the payment was
 * already past PENDING (duplicate/late `payment.failed` webhook) — callers
 * treat null as idempotent no-op.
 */
export async function failById(id: string, gatewayTxId?: string): Promise<Payment | null> {
  const res = await prisma.payment.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'FAILED', ...(gatewayTxId ? { gatewayTxId } : {}) },
  });
  if (res.count === 0) return null;
  return findById(id);
}

/** Stage 4 lite: raise ledger amount when order total grows after add-items. */
/**
 * Raise mock-payment ledger truth monotonically. A stale worker must never
 * lower a newer confirmed amount or rewrite a refunded/failed payment.
 * If another worker already committed the same target, the read-back is
 * idempotently successful; otherwise a mismatch remains a reconciliation
 * conflict rather than an unsafe overwrite.
 */
export async function increaseConfirmedAmount(id: string, amountPaisa: number): Promise<Payment | null> {
  // Direct ledger-only increases are exclusively for non-production mock
  // payments. Match provider in the same SQL statement: a stale service
  // snapshot may NEVER inflate a settled PSP amount after adapter removal.
  if (process.env.NODE_ENV === 'production') {
    throw conflict('Production payments cannot be increased without a verified charge', {
      code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE',
    });
  }
  await prisma.payment.updateMany({
    where: { id, status: 'CONFIRMED', provider: 'mock', amountPaisa: { lt: amountPaisa } },
    data: { amountPaisa },
  });
  const row = await prisma.payment.findUnique({ where: { id } });
  if (!row) return null;
  if (row.provider !== 'mock' || row.status !== 'CONFIRMED' || row.amountPaisa !== amountPaisa) {
    throw conflict('Payment provider, amount or state changed while syncing order total', {
      code: 'PAYMENT_AMOUNT_SYNC_CONFLICT',
    });
  }
  return toPayment(row);
}

/* ── Refund ledger (Stage 1 R4) ─────────────────────────────────────────── */

function toRefund(row: {
  id: string;
  paymentId: string;
  orderId: string;
  idempotencyKey: string;
  amountPaisa: number;
  status: string;
  pspRefundId: string | null;
  reason: string | null;
  actorId: string | null;
  supportCaseId: string | null;
  supportCaseAuditRecordedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): Refund {
  return {
    id: row.id,
    paymentId: row.paymentId,
    orderId: row.orderId,
    idempotencyKey: row.idempotencyKey,
    amountPaisa: row.amountPaisa,
    status: row.status as Refund['status'],
    pspRefundId: row.pspRefundId ?? undefined,
    reason: row.reason ?? undefined,
    actorId: row.actorId ?? undefined,
    supportCaseId: row.supportCaseId,
    supportCaseAuditRecordedAt: row.supportCaseAuditRecordedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Create-or-reload a ledger row for one refund chain. Unique idempotencyKey →
 * a replay (crash between PSP write and ledger write, or a PENDING retry)
 * updates the existing row instead of registering a second money-out.
 */
export async function upsertRefundRow(
  input: {
    idempotencyKey: string;
    paymentId: string;
    orderId: string;
    amountPaisa: number;
    status: Refund['status'];
    pspRefundId?: string;
    reason?: string;
    actorId?: string;
    supportCaseId?: string;
  },
  client: Pick<Prisma.TransactionClient, 'refund'> = prisma,
): Promise<Refund> {
  const createData = {
    idempotencyKey: input.idempotencyKey,
    paymentId: input.paymentId,
    orderId: input.orderId,
    amountPaisa: input.amountPaisa,
    status: input.status,
    pspRefundId: input.pspRefundId,
    reason: input.reason,
    actorId: input.actorId,
    ...(input.supportCaseId ? { supportCaseId: input.supportCaseId } : {}),
  };

  // createMany(skipDuplicates) is safe both in and out of a transaction: a
  // concurrent creator does not abort a PostgreSQL transaction with P2002.
  await client.refund.createMany({
    data: [createData],
    skipDuplicates: true,
  });
  const existing = await client.refund.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (!existing) throw new Error('REFUND_LEDGER_ROW_DISAPPEARED');

  if (
    existing.paymentId !== input.paymentId ||
    existing.orderId !== input.orderId ||
    existing.amountPaisa !== input.amountPaisa
  ) {
    throw conflict('Refund idempotency key is already bound to a different refund', {
      code: 'REFUND_IDEMPOTENCY_KEY_CONFLICT',
      idempotencyKey: input.idempotencyKey,
    });
  }
  if (
    existing.supportCaseId &&
    input.supportCaseId &&
    existing.supportCaseId !== input.supportCaseId
  ) {
    throw conflict('Refund idempotency key is already bound to another support case', {
      code: 'REFUND_CASE_LINK_CONFLICT',
      idempotencyKey: input.idempotencyKey,
      refundId: existing.id,
    });
  }

  // A duplicate request may have read CONFIRMED before a concurrent request
  // committed the refund. Never let its PENDING/FAILED replay downgrade a
  // PROCESSED row. FAILED → PENDING retry and PENDING → PROCESSED remain valid.
  await client.refund.updateMany({
    where: {
      idempotencyKey: input.idempotencyKey,
      ...(input.status === 'PROCESSED' ? {} : { status: { not: 'PROCESSED' } }),
    },
    data: {
      ...(input.pspRefundId ? { pspRefundId: input.pspRefundId } : {}),
      ...(input.supportCaseId ? { supportCaseId: input.supportCaseId } : {}),
      ...(input.actorId ? { actorId: input.actorId } : {}),
      status: input.status,
    },
  });
  const row = await client.refund.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (!row) throw new Error('REFUND_LEDGER_ROW_DISAPPEARED');
  return toRefund(row);
}

/**
 * A Support refund may have reached the provider but not yet have a durable
 * case audit note (for example, after a provider timeout or process restart).
 * This lookup lets an idempotent retry repair that note without issuing a
 * second refund.
 */
export async function hasUnrecordedSupportRefund(
  idempotencyKey: string,
  supportCaseId: string,
): Promise<boolean> {
  const row = await prisma.refund.findFirst({
    where: {
      idempotencyKey,
      status: 'PROCESSED',
      supportCaseAuditRecordedAt: null,
      OR: [
        { supportCaseId },
        {
          supportCaseId: null,
          OR: [
            { reason: `Support case ${supportCaseId}` },
            { reason: `Support cancellation case ${supportCaseId}` },
          ],
        },
      ],
    },
    select: { id: true },
  });
  return row !== null;
}

export type RefundWebhookStatus = 'PROCESSED' | 'FAILED';

async function enqueueRefundOrderSideEffect(
  tx: Prisma.TransactionClient,
  input: { refundId: string; orderId: string; actorId?: string | null },
): Promise<void> {
  await tx.refundOrderOutbox.upsert({
    // One payment/order lifecycle can produce multiple refund slices. The
    // order transition is a once-per-order side effect, not once per slice.
    where: { orderId: input.orderId },
    create: {
      refundId: input.refundId,
      orderId: input.orderId,
      actorId: input.actorId ?? 'system:refund',
    },
    // Preserve attempts/lease state on duplicate webhook or API replay.
    update: {},
  });
}

export interface SupportRefundWebhookAuditContext {
  caseId: string;
  actorId: string | null;
  idempotencyKey: string;
  auditRecordedAt: Date | null;
}

function supportRefundWebhookAuditContext(ledger: {
  supportCaseId: string | null;
  actorId: string | null;
  idempotencyKey: string;
  supportCaseAuditRecordedAt: Date | null;
}): SupportRefundWebhookAuditContext | undefined {
  return ledger.supportCaseId
    ? {
        caseId: ledger.supportCaseId,
        actorId: ledger.actorId,
        idempotencyKey: ledger.idempotencyKey,
        auditRecordedAt: ledger.supportCaseAuditRecordedAt,
      }
    : undefined;
}

export type RefundWebhookReconcileResult =
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'MISMATCH'; reason: string }
  | {
      outcome: 'FINAL';
      refund: Refund;
      payment: Payment | null;
      supportAudit?: SupportRefundWebhookAuditContext;
    }
  | {
      outcome: 'APPLIED';
      refund: Refund;
      payment: Payment;
      supportAudit?: SupportRefundWebhookAuditContext;
    };

/**
 * Reconcile an authenticated PSP refund callback without double-counting money.
 * Refund status and cumulative Payment totals move in one DB transaction.
 * Pending → final is the only callback transition; terminal ledger rows never
 * regress when delayed or duplicate provider events arrive.
 */
export async function reconcileRefundWebhook(input: {
  pspRefundId: string;
  paymentGatewayTxId: string;
  amountPaisa: number;
  status: RefundWebhookStatus;
  refundIdempotencyKey?: string;
}): Promise<RefundWebhookReconcileResult> {
  return prisma.$transaction(async (tx) => {
    let matches = await tx.refund.findMany({
      where: { pspRefundId: input.pspRefundId },
      take: 2,
    });

    // If the provider created the refund but the HTTP response carrying its
    // refund ID was lost, recover the pre-written PENDING claim using the
    // operation key echoed in the refund's receipt/notes.
    if (matches.length === 0 && input.refundIdempotencyKey) {
      const byOperationKey = await tx.refund.findUnique({
        where: { idempotencyKey: input.refundIdempotencyKey },
      });
      if (byOperationKey) {
        if (byOperationKey.pspRefundId && byOperationKey.pspRefundId !== input.pspRefundId) {
          return { outcome: 'MISMATCH' as const, reason: 'REFUND_IDEMPOTENCY_PROVIDER_ID_MISMATCH' };
        }
        matches = [byOperationKey];
      }
    }
    if (matches.length === 0) return { outcome: 'NOT_FOUND' as const };
    if (matches.length !== 1) {
      return { outcome: 'MISMATCH' as const, reason: 'AMBIGUOUS_REFUND_ID' };
    }

    const ledger = matches[0]!;
    if (input.refundIdempotencyKey && ledger.idempotencyKey !== input.refundIdempotencyKey) {
      return { outcome: 'MISMATCH' as const, reason: 'REFUND_IDEMPOTENCY_KEY_MISMATCH' };
    }
    const paymentRow = await tx.payment.findUnique({ where: { id: ledger.paymentId } });
    if (!paymentRow) return { outcome: 'MISMATCH' as const, reason: 'PAYMENT_MISSING' };
    if (
      ledger.amountPaisa !== input.amountPaisa ||
      paymentRow.gatewayTxId !== input.paymentGatewayTxId ||
      paymentRow.orderId !== ledger.orderId
    ) {
      return { outcome: 'MISMATCH' as const, reason: 'IDENTIFIER_OR_AMOUNT_MISMATCH' };
    }

    if (ledger.status !== 'PENDING') {
      // Repair older fully-refunded rows that predate this outbox. The unique
      // refundId key makes duplicate callbacks safe and preserves worker state.
      if (ledger.status === 'PROCESSED' && paymentRow.status === 'REFUNDED') {
        await enqueueRefundOrderSideEffect(tx, {
          refundId: ledger.id,
          orderId: ledger.orderId,
          actorId: ledger.actorId ?? 'system:refund-webhook',
        });
      }
      return {
        outcome: 'FINAL' as const,
        refund: toRefund(ledger),
        payment: toPayment(paymentRow),
        ...(supportRefundWebhookAuditContext(ledger)
          ? { supportAudit: supportRefundWebhookAuditContext(ledger) }
          : {}),
      };
    }

    const refundClaim = await tx.refund.updateMany({
      where: {
        id: ledger.id,
        status: 'PENDING',
        OR: [{ pspRefundId: input.pspRefundId }, { pspRefundId: null }],
      },
      data: { status: input.status, pspRefundId: input.pspRefundId },
    });
    if (refundClaim.count === 0) {
      const currentRefund = await tx.refund.findUnique({ where: { id: ledger.id } });
      const currentPayment = await tx.payment.findUnique({ where: { id: ledger.paymentId } });
      if (!currentRefund) throw new Error('Refund ledger disappeared during webhook reconciliation');
      return {
        outcome: 'FINAL' as const,
        refund: toRefund(currentRefund),
        payment: currentPayment ? toPayment(currentPayment) : null,
        ...(supportRefundWebhookAuditContext(currentRefund)
          ? { supportAudit: supportRefundWebhookAuditContext(currentRefund) }
          : {}),
      };
    }

    if (input.status === 'FAILED') {
      const updatedRefund = await tx.refund.findUnique({ where: { id: ledger.id } });
      if (!updatedRefund) throw new Error('Failed refund ledger row could not be reloaded');
      return {
        outcome: 'APPLIED' as const,
        refund: toRefund(updatedRefund),
        payment: toPayment(paymentRow),
        ...(supportRefundWebhookAuditContext(updatedRefund)
          ? { supportAudit: supportRefundWebhookAuditContext(updatedRefund) }
          : {}),
      };
    }

    // PROCESSED means money is back. Add this slice exactly once, guarded by
    // the previous refund total so concurrent distinct callbacks cannot lose
    // updates or over-refund the captured amount.
    if (paymentRow.status !== 'CONFIRMED') {
      throw new Error('REFUND_PAYMENT_NOT_CONFIRMED');
    }
    const alreadyRefunded = paymentRow.refundedAmountPaisa ?? 0;
    const nextRefunded = alreadyRefunded + ledger.amountPaisa;
    if (nextRefunded > paymentRow.amountPaisa) {
      throw new Error('REFUND_TOTAL_EXCEEDS_CAPTURED_AMOUNT');
    }
    const paymentClaim = await tx.payment.updateMany({
      where: {
        id: paymentRow.id,
        status: 'CONFIRMED',
        refundedAmountPaisa: paymentRow.refundedAmountPaisa,
      },
      data: {
        refundedAmountPaisa: nextRefunded,
        status: nextRefunded >= paymentRow.amountPaisa ? 'REFUNDED' : 'CONFIRMED',
        refundRetryCount: 0,
      },
    });
    if (paymentClaim.count === 0) {
      // Throwing rolls back the ledger's PENDING → PROCESSED claim as well;
      // the provider can retry against the fresh cumulative payment total.
      throw new Error('REFUND_PAYMENT_RECONCILIATION_RACE');
    }

    const [updatedRefund, updatedPayment] = await Promise.all([
      tx.refund.findUnique({ where: { id: ledger.id } }),
      tx.payment.findUnique({ where: { id: paymentRow.id } }),
    ]);
    if (!updatedRefund || !updatedPayment) {
      throw new Error('Refund reconciliation rows could not be reloaded');
    }
    if (updatedPayment.status === 'REFUNDED') {
      await enqueueRefundOrderSideEffect(tx, {
        refundId: updatedRefund.id,
        orderId: updatedRefund.orderId,
        actorId: updatedRefund.actorId ?? 'system:refund-webhook',
      });
    }
    return {
      outcome: 'APPLIED' as const,
      refund: toRefund(updatedRefund),
      payment: toPayment(updatedPayment),
      ...(supportRefundWebhookAuditContext(updatedRefund)
        ? { supportAudit: supportRefundWebhookAuditContext(updatedRefund) }
        : {}),
    };
  });
}

export async function findRefundRows(paymentId: string): Promise<Refund[]> {
  const rows = await prisma.refund.findMany({
    where: { paymentId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toRefund);
}

export interface RefundFilter {
  status?: string;
  from?: Date;
  to?: Date;
  orderId?: string;
  take?: number;
}

export async function listRefundRows(filter: RefundFilter): Promise<Refund[]> {
  const rows = await prisma.refund.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.orderId ? { orderId: filter.orderId } : {}),
      ...(filter.from || filter.to
        ? { createdAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lt: filter.to } : {}) } }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(filter.take ?? 100, 500),
  });
  return rows.map(toRefund);
}

/** Finance rollup over the same window: totals + per-day buckets. */
export async function refundSummary(
  from?: Date,
  to?: Date,
): Promise<{ totalAmountPaisa: number; count: number; processedAmountPaisa: number }> {
  const where = {
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } }
      : {}),
  };
  const rows = await prisma.refund.aggregate({
    where,
    _sum: { amountPaisa: true },
    _count: { _all: true },
  });
  const processed = await prisma.refund.aggregate({
    where: { ...where, status: 'PROCESSED' },
    _sum: { amountPaisa: true },
  });
  return {
    totalAmountPaisa: rows._sum.amountPaisa ?? 0,
    count: rows._count._all,
    processedAmountPaisa: processed._sum.amountPaisa ?? 0,
  };
}
