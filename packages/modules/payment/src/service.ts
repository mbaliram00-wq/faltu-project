import * as repo from './repository.js';
import { createHash } from 'node:crypto';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '@faltu/utils/error';
import { assessRefund, type RefundAssessment } from './refund-engine.js';
import { authorizeWebhook, type WebhookAuthInput } from './webhook-auth.js';
import { type RazorpayProvider } from './razorpay.js';
import type { Payment, CreateCheckoutInput } from './types.js';

export interface OrderCheckoutView {
  id: string;
  buyerId: string;
  totalPaisa: number;
  status: string;
}

/**
 * Mock PSP fingerprint (FRAUD_DETECTION.md card velocity): deterministic
 * sha256 over the opaque token — same token → same card. Real PSPs return
 * their own network token; inject `cardFingerprint` to replace this.
 */
export function mockCardFingerprint(cardToken: string): string {
  return createHash('sha256').update(`mockpsp:${cardToken}`).digest('hex').slice(0, 16);
}

export interface PaymentServiceDeps {
  /** Load order for checkout validation (injected — no order package dep). */
  getOrder?: (orderId: string) => Promise<OrderCheckoutView | null>;
  /** After payment CONFIRMED (injected). */
  onConfirmed?: (orderId: string, actorId: string) => Promise<void>;
  /** After payment REFUNDED (injected — e.g. advance order to REFUNDED). */
  onRefunded?: (orderId: string, actorId: string) => Promise<void>;
  /** After payment FAILED via webhook (injected — cancel order, release inventory). */
  onFailed?: (orderId: string, actorId: string) => Promise<void>;
  /** Shared secret for POST /payments/webhook (Stage 1 sim / future PSP). */
  webhookSecret?: string;
  /** Dedicated Razorpay webhook secret for HMAC verification (never reuse shared secret). */
  razorpayWebhookSecret?: string;
  /** Razorpay provider for real refunds (A3.5). When provided, refunds call Razorpay API. */
  razorpay?: RazorpayProvider;
  /** PSP fingerprint resolver — default {@link mockCardFingerprint}. */
  cardFingerprint?: (cardToken: string) => string;
  /**
   * Card velocity hook, fired once per checkout that carried a cardToken.
   * The monolith owns the Redis window + FraudScore escalation; errors are
   * swallowed (velocity must never break checkout).
   */
  onCardUse?: (cardFingerprint: string, orderId: string) => Promise<void>;
}

const CHECKOUT_STATUSES = new Set(['CREATED', 'PENDING_PAYMENT']);

export interface CheckoutBody {
  orderId: string;
  userId: string;
  amountPaisa?: number;
  provider?: string;
  /** Opaque tokenized-card handle — fingerprinted via deps.cardFingerprint (default mock). */
  cardToken?: string;
  /** Optional Idempotency-Key (POST /payments/checkout): replay returns the existing payment. */
  idempotencyKey?: string;
}

export interface CheckoutResult {
  payment: Payment;
  /** true when the caller's Idempotency-Key replayed an existing payment (route → 200). */
  replayed: boolean;
}

/**
 * Replay guard for a caller-supplied Idempotency-Key: the key must map to
 * exactly one payment, so a retried request with the same key but a different
 * body is a client bug, not a new checkout. Compares the RESOLVED request
 * (amountPaisa defaulted from the order, provider defaulted to razorpay) —
 * that is what the stored row was created from.
 */
function assertReplayMatches(
  existing: Payment,
  expected: { orderId: string; userId: string; amountPaisa: number; provider: string; idempotencyKey?: string },
): void {
  if (
    existing.orderId !== expected.orderId ||
    existing.userId !== expected.userId ||
    existing.amountPaisa !== expected.amountPaisa ||
    existing.provider !== expected.provider
  ) {
    throw conflict('Idempotency-Key already used with a different request', {
      code: 'IDEMPOTENCY_KEY_CONFLICT',
      idempotencyKey: expected.idempotencyKey,
      paymentId: existing.id,
    });
  }
}

export async function createCheckout(
  input: CheckoutBody,
  deps: PaymentServiceDeps = {},
): Promise<CheckoutResult> {
  let amountPaisa = input.amountPaisa;
  const provider = input.provider?.trim() || 'razorpay';

  if (deps.getOrder) {
    const order = await deps.getOrder(input.orderId);
    if (!order) throw notFound('Order');
    if (order.buyerId !== input.userId) throw forbidden('Not order owner');
    if (amountPaisa === undefined) {
      amountPaisa = order.totalPaisa;
    } else if (order.totalPaisa !== amountPaisa) {
      throw badRequest('amountPaisa must match order totalPaisa', {
        expected: order.totalPaisa,
        received: amountPaisa,
      });
    }
  }

  if (amountPaisa === undefined || !Number.isInteger(amountPaisa) || amountPaisa <= 0) {
    throw badRequest('amountPaisa is required when order lookup is not available');
  }

  const full: CreateCheckoutInput = {
    orderId: input.orderId,
    userId: input.userId,
    amountPaisa,
    provider,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.cardToken
      ? { cardFingerprint: (deps.cardFingerprint ?? mockCardFingerprint)(input.cardToken) }
      : {}),
  };
  const expected = {
    orderId: input.orderId,
    userId: input.userId,
    amountPaisa,
    provider,
    idempotencyKey: input.idempotencyKey,
  };

  // Idempotency-Key replay (audit: double-tap duplicated order+payment).
  // Lookup first — replay returns the existing row regardless of order
  // status (retry-safe after confirm); the unique(idempotencyKey) constraint
  // closes the concurrent double-tap race on the create path below.
  if (input.idempotencyKey) {
    const existing = await repo.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      assertReplayMatches(existing, expected);
      return { payment: existing, replayed: true };
    }
  }

  if (deps.getOrder) {
    const order = await deps.getOrder(input.orderId);
    if (order && !CHECKOUT_STATUSES.has(order.status)) {
      throw conflict(`Order not payable in status ${order.status}`, {
        code: 'ORDER_NOT_PAYABLE',
        status: order.status,
      });
    }
  }

  try {
    const payment = await repo.create(full);
    if (full.cardFingerprint && deps.onCardUse) {
      // Card velocity input (FRAUD_DETECTION.md) — best-effort, never breaks checkout.
      await deps.onCardUse(full.cardFingerprint, payment.orderId).catch(() => undefined);
    }
    return { payment, replayed: false };
  } catch (err) {
    // Lost a concurrent same-key race (unique violation surfaced raw by the
    // repo) — re-fetch and return the winner, exactly one payment per key.
    if (input.idempotencyKey && (err as { code?: string })?.code === 'P2002') {
      const winner = await repo.findByIdempotencyKey(input.idempotencyKey);
      if (winner) {
        assertReplayMatches(winner, expected);
        return { payment: winner, replayed: true };
      }
      throw conflict('Payment already exists for order', {
        code: 'PAYMENT_EXISTS',
        orderId: input.orderId,
      });
    }
    throw err;
  }
}

export async function getPayment(id: string): Promise<Payment | null> {
  return repo.findById(id);
}

/**
 * Stage 4 lite: after add-items, sync payment.amountPaisa up to order.totalPaisa.
 * Only increases; never decreases. No PSP capture call.
 */
export async function syncAmountToOrderTotal(
  orderId: string,
  orderTotalPaisa: number,
): Promise<Payment | null> {
  const payment = await repo.findByOrderId(orderId);
  if (!payment) return null;
  // CONFIRMED is NOT skipped: Stage 4 lite adds items after payment (5-min
  // window) — the charge must track the higher order total. Only terminal
  // money states (REFUNDED/FAILED) stay frozen.
  if (payment.status === 'REFUNDED' || payment.status === 'FAILED') {
    return payment;
  }
  if (orderTotalPaisa === payment.amountPaisa) return payment;
  return repo.updateAmount(payment.id, orderTotalPaisa);
}

export async function confirmPayment(
  id: string,
  gatewayTxId: string,
  actorId: string,
  deps: PaymentServiceDeps = {},
): Promise<Payment | null> {
  const existing = await repo.findByGatewayTxId(gatewayTxId);
  if (existing) {
    // Replay: do not re-fire onConfirmed (idempotent side effect).
    return existing;
  }

  const confirmed = await repo.confirmById(id, gatewayTxId);
  if (confirmed) {
    if (deps.onConfirmed) {
      await deps.onConfirmed(confirmed.orderId, actorId);
    }
    return confirmed;
  }

  // Lost a race (already CONFIRMED under this tx id or a different one) — re-fetch.
  const byTx = await repo.findByGatewayTxId(gatewayTxId);
  if (byTx) {
    if (deps.onConfirmed && byTx.status === 'CONFIRMED') {
      await deps.onConfirmed(byTx.orderId, actorId);
    }
    return byTx;
  }
  return repo.findById(id);
}

/** Webhook path: shared secret or Razorpay HMAC + confirm by paymentId (no JWT). */
export async function confirmFromWebhook(
  paymentId: string,
  gatewayTxId: string,
  auth: WebhookAuthInput | string | undefined,
  deps: PaymentServiceDeps = {},
): Promise<Payment> {
  // Back-compat: string = shared secret only
  const authInput: WebhookAuthInput =
    typeof auth === 'string' || auth === undefined ? { sharedSecret: auth } : auth;

  if (!authorizeWebhook(deps.webhookSecret, authInput, deps.razorpayWebhookSecret)) {
    throw unauthorized('Invalid webhook authentication');
  }
  const payment = await repo.findById(paymentId);
  if (!payment) throw notFound('Payment');
  if (payment.status === 'CONFIRMED') {
    // Replay: side effect already fired on first confirm.
    return payment;
  }
  const confirmed = await confirmPayment(paymentId, gatewayTxId, 'webhook', deps);
  if (!confirmed) throw notFound('Payment');
  return confirmed;
}

/**
 * Webhook path for failure events (Razorpay `payment.failed`): PENDING →
 * FAILED atomically; fires onFailed once so the order is cancelled and
 * inventory released (PAYMENT_ARCHITECTURE.md 3DS / SCA table). Late/duplicate
 * failure webhooks on CONFIRMED payments are rejected (never cancel a paid
 * order from a stale event).
 */
export async function markFailedFromWebhook(
  paymentId: string,
  gatewayTxId: string,
  auth: WebhookAuthInput | string | undefined,
  deps: PaymentServiceDeps = {},
): Promise<Payment> {
  const authInput: WebhookAuthInput =
    typeof auth === 'string' || auth === undefined ? { sharedSecret: auth } : auth;

  if (!authorizeWebhook(deps.webhookSecret, authInput, deps.razorpayWebhookSecret)) {
    throw unauthorized('Invalid webhook authentication');
  }
  const payment = await repo.findById(paymentId);
  if (!payment) throw notFound('Payment');
  if (payment.status === 'FAILED') return payment; // idempotent (no re-fire)
  if (payment.status !== 'PENDING') {
    throw conflict(`Cannot fail payment in status ${payment.status}`, {
      code: 'PAYMENT_NOT_FAILABLE',
      status: payment.status,
    });
  }
  const failed = await repo.failById(paymentId, gatewayTxId);
  if (!failed) throw notFound('Payment');
  if (deps.onFailed) await deps.onFailed(failed.orderId, 'webhook');
  return failed;
}

export async function findByGatewayTxId(gatewayTxId: string): Promise<Payment | null> {
  return repo.findByGatewayTxId(gatewayTxId);
}

export async function getPaymentByOrderId(orderId: string): Promise<Payment | null> {
  return repo.findByOrderId(orderId);
}

export async function listPayments(
  filter: {
    status?: string;
    limit?: number;
    offset?: number;
    provider?: string;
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
    minAmountPaisa?: number;
    maxAmountPaisa?: number;
    /** Stage 532 */
    exactAmountPaisa?: number;
    userId?: string;
    /** Stage 131 */
    since?: string;
    until?: string;
    /** Stage 141 */
    orderId?: string;
    /** Stage 159 */
    providerPrefix?: string;
    /** Stage 168 */
    hasGatewayTx?: boolean;
    /** Stage 172 */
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
  return repo.listPayments(filter);
}

export function canListPayments(user: { role: string }): boolean {
  return user.role === 'admin' || user.role === 'support';
}

/** Refund via Razorpay (A3.5) or ledger-only (dev). */
export async function markRefunded(
  id: string,
  actorId: string,
  deps: PaymentServiceDeps = {},
  refundAmountPaisa?: number,
): Promise<Payment> {
  const payment = await repo.findById(id);
  if (!payment) throw notFound('Payment');
  if (refundAmountPaisa != null) {
    if (!Number.isInteger(refundAmountPaisa) || refundAmountPaisa <= 0 || refundAmountPaisa > payment.amountPaisa) {
      // Zero is refused too: a "₹0 refund" would flip a paid order to REFUNDED
      // with no money returned (₹≥1, integer paisa only).
      throw conflict(`Invalid refund amount for payment`, {
        code: 'INVALID_REFUND_AMOUNT',
        amountPaisa: refundAmountPaisa,
        chargedPaisa: payment.amountPaisa,
      });
    }
  }
  if (payment.status === 'REFUNDED') {
    if (deps.onRefunded) await deps.onRefunded(payment.orderId, actorId);
    return payment;
  }
  if (payment.status !== 'CONFIRMED') {
    throw conflict(`Cannot refund payment in status ${payment.status}`, {
      code: 'PAYMENT_NOT_REFUNDABLE',
      status: payment.status,
    });
  }

  // Call Razorpay refund API if provider is configured (production).
  // PAYMENT_ARCHITECTURE.md idempotency table: key = `transactionId:attempt`.
  // Deterministic per payment → a retry (after crash between PSP success and
  // ledger write) replays the SAME refund, never a second money-out.
  if (deps.razorpay && payment.gatewayTxId) {
    const idempotencyKey = `refund_${payment.id}`;
    const razorpayRefund = await deps.razorpay.createRefund(
      payment.gatewayTxId,
      refundAmountPaisa ?? payment.amountPaisa,
      { reason: 'Customer request', orderId: payment.orderId },
      idempotencyKey,
    );
    if (razorpayRefund.status === 'failed') {
      throw conflict('Razorpay refund failed', {
        code: 'REFUND_FAILED',
        razorpayRefundId: razorpayRefund.id,
      });
    }
    if (razorpayRefund.status !== 'processed') {
      // pending/queued: money not back yet — keep the payment CONFIRMED so the
      // ledger never claims REFUNDED before funds return; retry (same key →
      // same refund) until processed. After MAX_REFUND_RETRIES the same
      // idempotent retries won't help — escalate to ops instead of looping.
      const retryCount = await repo.bumpRefundRetry(id);
      const MAX_REFUND_RETRIES = 3;
      if (retryCount !== null && retryCount > MAX_REFUND_RETRIES) {
        throw conflict('Razorpay refund stuck pending after 3 retries — manual ops required', {
          code: 'REFUND_ESCALATED',
          razorpayRefundId: razorpayRefund.id,
          retryCount,
        });
      }
      throw conflict('Razorpay refund pending, retry shortly', {
        code: 'REFUND_PENDING',
        razorpayRefundId: razorpayRefund.id,
        status: razorpayRefund.status,
        retryCount: retryCount ?? undefined,
      });
    }
  }

  const updated = await repo.updateRefunded(id, refundAmountPaisa);
  if (!updated) {
    // Guard lost the race (concurrent refund already flipped it) — a 404 here
    // would lie; the truth is "already refunded / no longer refundable".
    throw conflict('Payment already refunded or no longer refundable', {
      code: 'PAYMENT_NOT_REFUNDABLE',
    });
  }
  if (deps.onRefunded) await deps.onRefunded(updated.orderId, actorId);
  return updated;
}

export function canViewPayment(
  user: { sub: string; role: string },
  payment: { userId: string },
): boolean {
  return user.role === 'admin' || user.role === 'support' || payment.userId === user.sub;
}

export function canRefundPayment(user: { role: string }): boolean {
  return user.role === 'admin' || user.role === 'support';
}

/** Stage 1 advice from pure assessRefund rules (no account history yet). */
export function adviseRefund(payment: Payment, reason = 'Customer request'): RefundAssessment {
  return assessRefund({
    userId: payment.userId,
    orderId: payment.orderId,
    amountPaisa: payment.amountPaisa,
    reason,
    daysSinceLastRefund: 999,
    refundCount90d: 0,
    orderCount90d: 5,
    accountAgeDays: 90,
    isFirstOrder: false,
  });
}
