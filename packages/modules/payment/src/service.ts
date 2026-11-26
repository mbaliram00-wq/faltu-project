import * as repo from './repository.js';
import type { Prisma } from '@faltu/db';
import type { SupportRefundWebhookAuditContext } from './repository.js';
import { createHash } from 'node:crypto';
import { AppError, badRequest, conflict, forbidden, notFound, unauthorized } from '@faltu/utils/error';
import { assessRefund, type RefundAssessment } from './refund-engine.js';
import { authorizeWebhook, type WebhookAuthInput } from './webhook-auth.js';
import { type RazorpayProvider } from './razorpay.js';
import type { YoupiProvider, YoupiCheckout } from './youpi.js';
import type { Payment, CreateCheckoutInput, Refund } from './types.js';

export interface OrderCheckoutView {
  id: string;
  buyerId: string;
  totalPaisa: number;
  status: string;
  /** Authoritative tender; required for YouPI checkout, optional for legacy refund-only lookups. */
  paymentMethod?: string;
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
  /** Experimental checkout only. Never permits paid/fulfilled state. */
  youpi?: YoupiProvider;
  /**
   * Support→refund case gate (Stage 1 R7). Injected by the monolith composition
   * root (backed by the support module) so payment stays sibling-free.
   */
  supportRefunds?: SupportRefundGate;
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

/** Only an explicitly prepaid order can acquire a sandbox hosted payment obligation. */
function assertPrepaidTender(order: OrderCheckoutView): void {
  if (order.paymentMethod !== 'PREPAID') {
    throw conflict('Only explicitly prepaid orders can start YouPI checkout', { code: 'DELIVERY_TENDER_NOT_PREPAID' });
  }
}

/**
 * Order states that can still receive a payment (E2E_TEST_PLAN F3). A payment
 * that lands for any other state arrived for an order that is already gone
 * (cancelled by the buyer, rejected by the store, refunded, delivered …) —
 * the money must go back, not sit on a dead order.
 */
const PAYABLE_ORDER_STATUSES = new Set(['CREATED', 'PENDING_PAYMENT']);
const LATE_CAPTURE_CLOSED_ORDER_STATUSES = new Set(['CANCELLED']);

/** Actor recorded for a system-initiated refund (late payment reconciliation). */
const LATE_PAYMENT_ACTOR = 'system:late-payment';

/**
 * True when the order is no longer payable. Fails open (false) when the order
 * view is unavailable — a missing lookup must never turn a good payment into a
 * refund.
 */
async function isLatePaymentForClosedOrder(
  orderId: string,
  deps: PaymentServiceDeps,
): Promise<boolean> {
  if (!deps.getOrder) return false;
  try {
    const order = await deps.getOrder(orderId);
    if (!order) return false;
    return !PAYABLE_ORDER_STATUSES.has(order.status);
  } catch {
    return false;
  }
}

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
  /** Hosted checkout for sandbox-only YouPI experiments. */
  youpi?: YoupiCheckout;
}

/**
 * Replay guard for a caller-supplied Idempotency-Key: the key must map to
 * exactly one payment, so a retried request with the same key but a different
 * body is a client bug, not a new checkout. Compares the RESOLVED request
 * (amountPaisa defaulted from the order, provider defaulted to youpi) —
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


/**
 * Check payable status again on a pending retry (and before the first PSP
 * request). A stale idempotency key must not issue a new hosted checkout URL
 * for an order that has since been cancelled, rejected, or repriced.
 * This is a guard, not a substitute for the order state machine.
 */
async function assertPendingYoupiCheckoutPayable(
  payment: Payment,
  getOrder?: PaymentServiceDeps['getOrder'],
): Promise<void> {
  if (!getOrder) return;
  const order = await getOrder(payment.orderId);
  if (!order || order.id !== payment.orderId) throw notFound('Order');
  if (order.buyerId !== payment.userId) throw forbidden('Not order owner');
  assertPrepaidTender(order);
  if (!CHECKOUT_STATUSES.has(order.status)) {
    throw conflict('Order is no longer payable for a YouPI checkout session', {
      code: 'ORDER_NOT_PAYABLE',
      status: order.status,
    });
  }
  if (order.totalPaisa !== payment.amountPaisa) {
    throw conflict('Order total changed after payment creation', {
      code: 'PAYMENT_AMOUNT_MISMATCH',
    });
  }
}

/**
 * Retryable provider initiation: YouPI's idempotency key is the immutable
 * internal Payment.id. Persist the returned provider session BEFORE giving
 * its checkout URL to any buyer. Conflicting provider sessions fail closed.
 */
async function createBoundYoupiSession(
  payment: Payment,
  youpiProvider: YoupiProvider,
  getOrder?: PaymentServiceDeps['getOrder'],
): Promise<{ payment: Payment; youpi: YoupiCheckout }> {
  if (payment.provider !== 'youpi' || payment.status !== 'PENDING') {
    throw conflict('Only pending YouPI payments can start hosted checkout', {
      code: 'YOUPI_CHECKOUT_NOT_PAYABLE',
    });
  }
  const youpi = await youpiProvider.createPayment({
    paymentId: payment.id,
    orderId: payment.orderId,
    amountPaisa: payment.amountPaisa,
  });
  await repo.linkYoupiCheckout(payment.id, youpi.paymentId);
  // Payment creation is remote I/O. The buyer may have cancelled or the order
  // total may have changed while awaiting YouPI. Preserve session correlation
  // for subsequent advisory callbacks, but never hand out an obsolete URL.
  await assertPendingYoupiCheckoutPayable(payment, getOrder);
  return { payment: { ...payment, youpiPaymentId: youpi.paymentId }, youpi };
}

export async function createCheckout(
  input: CheckoutBody,
  deps: PaymentServiceDeps = {},
): Promise<CheckoutResult> {
  let amountPaisa = input.amountPaisa;
  // YouPI is the sole new online provider. Production prepaid is disabled
  // until an independently reconciled YouPI settlement/refund workflow exists.
  const provider = input.provider?.trim() || 'youpi';
  if (provider !== 'youpi') {
    throw badRequest('Razorpay and mock prepaid checkout are retired; only YouPI sandbox is permitted');
  }
  if (!deps.youpi) {
    throw conflict('Online payments are temporarily unavailable; choose Cash on Delivery', {
      code: 'ONLINE_PAYMENT_UNAVAILABLE',
    });
  }
  // The YouPI test adapter is UPI-only. Never ingest card tokens or feed
  // a card fingerprint/velocity path for a provider that cannot tokenize cards.
  if (input.cardToken) {
    throw badRequest('Card tokens are not accepted by YouPI sandbox checkout');
  }

  if (deps.getOrder) {
    const order = await deps.getOrder(input.orderId);
    if (!order || order.id !== input.orderId) throw notFound('Order');
    if (order.buyerId !== input.userId) throw forbidden('Not order owner');
    assertPrepaidTender(order);
    if (amountPaisa === undefined) {
      amountPaisa = order.totalPaisa;
    } else if (order.totalPaisa !== amountPaisa) {
      throw badRequest('amountPaisa must match order totalPaisa', {
        expected: order.totalPaisa,
        received: amountPaisa,
      });
    }
  }

  if (amountPaisa === undefined || !Number.isSafeInteger(amountPaisa) ||
      amountPaisa <= 0 || amountPaisa > 2_147_483_647) {
    throw badRequest('amountPaisa must be a positive PostgreSQL Int32 value');
  }

  // Never allow a client-supplied orderId + amount to initiate a real provider
  // session without the order module's authoritative buyer/total/status view.
  // The monolith injects getOrder; a missing composition dependency is an
  // unavailable checkout, not permission to skip ownership validation.
  if (!deps.getOrder) {
    throw new AppError(503, 'ORDER_LOOKUP_UNAVAILABLE',
      'Unable to validate this order for online checkout');
  }

  const full: CreateCheckoutInput = {
    orderId: input.orderId,
    userId: input.userId,
    amountPaisa,
    provider,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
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
      if (existing.provider === 'youpi' && existing.status === 'PENDING') {
        await assertPendingYoupiCheckoutPayable(existing, deps.getOrder);
        const result = await createBoundYoupiSession(existing, deps.youpi, deps.getOrder);
        return { ...result, replayed: true };
      }
      return { payment: existing, replayed: true };
    }
  }

  // Revalidate the authoritative order immediately before writing the
  // payment row. A vanished, transferred or repriced order must not create an
  // orphan payment attempt even if the initial lookup was still valid.
  const currentOrder = await deps.getOrder(input.orderId);
  if (!currentOrder || currentOrder.id !== input.orderId) throw notFound('Order');
  if (currentOrder.buyerId !== input.userId) throw forbidden('Not order owner');
  assertPrepaidTender(currentOrder);
  if (currentOrder.totalPaisa !== amountPaisa) {
    throw conflict('Order total changed before payment creation', {
      code: 'PAYMENT_AMOUNT_MISMATCH',
    });
  }
  if (!CHECKOUT_STATUSES.has(currentOrder.status)) {
    throw conflict(`Order not payable in status ${currentOrder.status}`, {
      code: 'ORDER_NOT_PAYABLE',
      status: currentOrder.status,
    });
  }

  // Establish the internal payment row BEFORE creating the provider order so the
  // provider-order notes can carry the stable internal payment id and a retry
  // can recover the same payment instead of creating a second one.
  let payment;
  try {
    payment = await repo.create(full);
  } catch (err) {
    if (input.idempotencyKey && (err as { code?: string })?.code === 'P2002') {
      const winner = await repo.findByIdempotencyKey(input.idempotencyKey);
      if (winner) {
        assertReplayMatches(winner, expected);
        if (winner.provider === 'youpi' && winner.status === 'PENDING') {
          await assertPendingYoupiCheckoutPayable(winner, deps.getOrder);
          const result = await createBoundYoupiSession(winner, deps.youpi, deps.getOrder);
          return { ...result, replayed: true };
        }
        return { payment: winner, replayed: true };
      }
    }
    const p2002 = (err as { code?: string })?.code === 'P2002';
    if (p2002) {
      throw conflict('Payment already exists for order', {
        code: 'PAYMENT_EXISTS',
        orderId: input.orderId,
      });
    }
    throw err;
  }

  // A returned checkout URL must have a durable binding to its exact
  // gateway session. A lost DB write leaves checkout pending and retryable,
  // never a buyer-visible URL that cannot be correlated later.
  await assertPendingYoupiCheckoutPayable(payment, deps.getOrder);
  const result = await createBoundYoupiSession(payment, deps.youpi, deps.getOrder);
  return { ...result, replayed: false };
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
  deps: PaymentServiceDeps = {},
): Promise<Payment | null> {
  const payment = await repo.findByOrderId(orderId);
  if (!payment) return null;
  // Add-items is allowed only for an order whose payment is already confirmed.
  // Never mutate amounts on PENDING, FAILED or REFUNDED rows; the order saga
  // receives the status and fails closed unless this returns CONFIRMED.
  if (payment.status !== 'CONFIRMED') {
    return payment;
  }
  if (!Number.isSafeInteger(orderTotalPaisa) || orderTotalPaisa < 0 ||
      orderTotalPaisa > 2_147_483_647) {
    throw conflict('Order total is not a persistable integer amount in paisa', {
      code: 'AMOUNT_SYNC_INVALID_TOTAL',
    });
  }
  if (orderTotalPaisa === payment.amountPaisa) return payment;
  // This operation is an add-items amount INCREASE, never an unaudited refund.
  // A lower target could otherwise erase genuine captured-payment truth or
  // roll back a newer concurrent payment update.
  if (orderTotalPaisa < payment.amountPaisa) {
    throw conflict('Cannot lower a confirmed payment via add-items synchronization', {
      code: 'AMOUNT_SYNC_DECREASE_FORBIDDEN',
      confirmedPaisa: payment.amountPaisa,
      requestedPaisa: orderTotalPaisa,
    });
  }
  // A historical PSP may be disconnected during migration. Payment provider
  // identity (the persisted ledger fact), not the presence of a runtime
  // adapter, determines whether its captured amount is immutable.
  // A non-mock CONFIRMED amount cannot increase without another verified charge.
  const raisesCapturedAmount =
    orderTotalPaisa > payment.amountPaisa &&
    (payment.provider !== 'mock' || process.env.NODE_ENV === 'production');
  if (raisesCapturedAmount) {
    throw conflict('Cannot raise a captured amount — the delta needs a new charge', {
      code: 'AMOUNT_SYNC_REQUIRES_NEW_CHARGE',
      capturedPaisa: payment.amountPaisa,
      requestedPaisa: orderTotalPaisa,
    });
  }
  return repo.increaseConfirmedAmount(payment.id, orderTotalPaisa);
}

export async function confirmPayment(
  id: string,
  gatewayTxId: string,
  actorId: string,
  deps: PaymentServiceDeps = {},
): Promise<Payment | null> {
  const target = await repo.findById(id);
  // A missing/temporarily invisible payment must NEVER fall through into a
  // provider-agnostic database confirmation. Do not create a transaction ID
  // claim for an unknown row.
  if (!target) return null;
  if (target.provider === 'youpi') {
    throw forbidden('YouPI settlements require independent bank reconciliation; client/manual confirmation is disabled');
  }
  // Direct confirmation is a test-only seam for explicit mock payments.
  // Provider-backed and historical payments must never be promoted with a
  // buyer-supplied transaction ID, even if their PSP is disconnected.
  if (target.provider !== 'mock' || process.env.NODE_ENV === 'production') {
    throw forbidden('Only explicit non-production mock payments can use direct confirmation');
  }
  return confirmAuthorizedPayment(id, gatewayTxId, actorId, deps, 'mock');
}

/**
 * Only callers that have independently authorized the payment origin may
 * perform a provider-scoped confirmation. The direct seam is mock-only;
 * retired signed webhooks have their own authenticated historical path.
 * A non-YouPI payment still requires a matching DB provider at the CAS.
 */
async function confirmAuthorizedPayment(
  id: string,
  gatewayTxId: string,
  actorId: string,
  deps: PaymentServiceDeps,
  authorizedProvider: 'mock' | 'razorpay',
): Promise<Payment | null> {
  const existing = await repo.findByGatewayTxId(gatewayTxId);
  if (existing) {
    if (existing.provider !== authorizedProvider) {
      throw conflict('Gateway transaction belongs to another payment provider', {
        code: 'GATEWAY_TX_PROVIDER_CONFLICT',
      });
    }
    if (existing.id === id) {
      if (existing.status !== 'CONFIRMED') {
        throw conflict('Gateway transaction was recorded without payment confirmation', {
          code: 'GATEWAY_TX_NOT_CONFIRMED',
        });
      }
      // Replay for the same confirmed payment + transaction: no re-fire.
      return existing;
    }
    throw conflict('Gateway transaction already linked to another payment', {
      code: 'GATEWAY_TX_CONFLICT',
      gatewayTxId,
      paymentId: id,
      existingPaymentId: existing.id,
    });
  }

  const confirmed = await repo.confirmById(id, gatewayTxId, authorizedProvider);
  if (confirmed) {
    // F3 — late payment: the money arrived for an order that is no longer
    // payable (buyer cancelled, store rejected, …). Advancing a dead order
    // would leave the buyer paid with no delivery and no refund, so the
    // money goes straight back (ledger row included).
    if (await isLatePaymentForClosedOrder(confirmed.orderId, deps)) {
      return await markRefunded(
        confirmed.id,
        LATE_PAYMENT_ACTOR,
        deps,
        undefined,
        'Late payment for a closed order',
      );
    }
    if (deps.onConfirmed) {
      await deps.onConfirmed(confirmed.orderId, actorId);
    }
    return confirmed;
  }

  // Lost a race (already CONFIRMED under this tx id or a different one) — re-fetch.
  const byTx = await repo.findByGatewayTxId(gatewayTxId);
  if (byTx) {
    if (byTx.provider !== authorizedProvider || byTx.id !== id) {
      throw conflict('Gateway transaction belongs to a different provider or payment', {
        code: 'GATEWAY_TX_CONFLICT',
      });
    }
    if (byTx.status !== 'CONFIRMED') {
      throw conflict('Gateway transaction is linked to a non-confirmed payment', {
        code: 'GATEWAY_TX_NOT_CONFIRMED',
      });
    }
    // The winning transition already fired onConfirmed; do not re-fire on a
    // lost race (would duplicate notifications / picklist creation).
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
  if (payment.provider === 'youpi') throw forbidden('YouPI webhook cannot confirm payment');
  if (payment.status === 'REFUNDED') return payment;

  if (payment.status === 'FAILED') {
    // Razorpay can report payment.failed before payment.captured for the same
    // payment entity. The failure path may already have cancelled the order
    // and released its HARD stock. Never treat that later capture as a replay:
    // refund the captured money against the exact failed transaction id.
    if (!payment.gatewayTxId || payment.gatewayTxId !== gatewayTxId) {
      throw conflict('Captured transaction does not match the failed payment entity', {
        code: 'LATE_CAPTURE_TX_MISMATCH',
        paymentId,
      });
    }
    const getOrder = deps.getOrder;
    if (!getOrder) {
      throw conflict('Late capture cannot be reconciled without the order state', {
        code: 'LATE_CAPTURE_ORDER_UNAVAILABLE',
        orderId: payment.orderId,
      });
    }
    const order = await getOrder(payment.orderId);
    if (!order) {
      throw conflict('Late capture cannot be reconciled without the order state', {
        code: 'LATE_CAPTURE_ORDER_UNAVAILABLE',
        orderId: payment.orderId,
      });
    }
    if (PAYABLE_ORDER_STATUSES.has(order.status) || order.status === 'CANCELLED') {
      // The original payment.failed side effect may have failed after the
      // Payment row committed, or the order CAS may already be CANCELLED while
      // its stock hook failed. Retry cancellation/stock recovery before money
      // leaves; cancellation itself skips its ordinary refund while FAILED.
      if (!deps.onFailed) {
        throw conflict('Late capture requires order cancellation recovery', {
          code: 'LATE_CAPTURE_ORDER_RECOVERY_UNAVAILABLE',
          orderId: payment.orderId,
        });
      }
      await deps.onFailed(payment.orderId, 'webhook:late-capture');
      const recoveredOrder = await getOrder(payment.orderId);
      if (!recoveredOrder || !LATE_CAPTURE_CLOSED_ORDER_STATUSES.has(recoveredOrder.status)) {
        throw conflict('Late-capture order cancellation has not reached a safe terminal state', {
          code: 'LATE_CAPTURE_ORDER_NOT_CLOSED',
          orderId: payment.orderId,
          status: recoveredOrder?.status ?? 'MISSING',
        });
      }
    } else if (!LATE_CAPTURE_CLOSED_ORDER_STATUSES.has(order.status)) {
      // A failed-payment order that progressed into fulfilment needs manual
      // reconciliation; refunding it blindly could give away delivered goods.
      throw conflict('Late capture conflicts with an order already in fulfilment', {
        code: 'LATE_CAPTURE_ORDER_IN_FULFILMENT',
        orderId: payment.orderId,
        status: order.status,
      });
    }
    // Commit capture truth and the pending refund intent together. Payment is
    // now CONFIRMED so the standard refund.processed webhook can atomically
    // finalize the ledger; a duplicate capture event can resume the PENDING row.
    await repo.prepareLateCaptureRefund({
      paymentId,
      gatewayTxId,
      actorId: LATE_PAYMENT_ACTOR,
      reason: 'Late capture after payment.failed',
    });
    return markRefunded(
      paymentId,
      LATE_PAYMENT_ACTOR,
      deps,
      undefined,
      'Late capture after payment.failed',
    );
  }

  if (payment.status === 'CONFIRMED') {
    if (payment.gatewayTxId !== gatewayTxId) {
      throw conflict('Captured transaction does not match the confirmed payment', {
        code: 'LATE_CAPTURE_TX_MISMATCH',
        paymentId,
      });
    }
    // If the previous late-capture request committed its capture/refund claim
    // but failed before the PSP response was durably handled, retry the same
    // refund key. Ordinary cancelled orders without this explicit marker do
    // not get auto-refunded here (the configured cancellation policy owns that).
    const pending = await repo.findRefundByIdempotencyKey(`refund_${paymentId}`);
    if (
      pending?.status === 'PENDING' &&
      pending.reason === 'Late capture after payment.failed'
    ) {
      const order = await deps.getOrder?.(payment.orderId);
      if (order?.status === 'CANCELLED') {
        return markRefunded(
          paymentId,
          LATE_PAYMENT_ACTOR,
          deps,
          undefined,
          'Late capture after payment.failed',
        );
      }
    }
    return payment;
  }
  // Historical signed PSP events are not client confirmations. They must
  // retain their own authenticated, provider-scoped CAS so a disconnected
  // Razorpay adapter cannot accidentally re-enable direct customer writes.
  if (payment.provider !== 'razorpay' && payment.provider !== 'mock') {
    throw forbidden('Unsupported historical payment provider');
  }
  const confirmed = await confirmAuthorizedPayment(
    paymentId, gatewayTxId, 'webhook', deps, payment.provider,
  );
  if (!confirmed) throw notFound('Payment');
  return confirmed;
}

/**
 * Webhook path for failure events (Razorpay `payment.failed`): PENDING →
 * FAILED atomically; fires onFailed once so the order is cancelled and
 * inventory released (PAYMENT_ARCHITECTURE.md 3DS / SCA table). A late failure
 * event for the same already-confirmed PSP entity is acknowledged as stale;
 * it must never cancel a paid order.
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
  if (payment.provider === 'youpi') throw forbidden('YouPI webhook cannot change the payment state');
  if (payment.status === 'FAILED') {
    if (payment.gatewayTxId !== gatewayTxId) {
      throw conflict('Failed webhook transaction does not match the stored payment entity', {
        code: 'FAILED_WEBHOOK_TX_MISMATCH',
        paymentId,
      });
    }
    // A previous attempt may have committed Payment=FAILED but failed while
    // cancelling the order or releasing stock. Retry that side effect only
    // while the order remains payable; cancelOrder is not re-fired on a
    // terminal order.
    const order = await deps.getOrder?.(payment.orderId);
    if (
      order &&
      (PAYABLE_ORDER_STATUSES.has(order.status) || order.status === 'CANCELLED') &&
      deps.onFailed
    ) {
      await deps.onFailed(payment.orderId, 'webhook');
    }
    return payment;
  }
  if (payment.status === 'CONFIRMED') {
    if (payment.gatewayTxId === gatewayTxId) return payment; // stale failure event after capture
    throw conflict('Failure webhook transaction does not match the confirmed payment', {
      code: 'FAILED_WEBHOOK_TX_MISMATCH',
      paymentId,
    });
  }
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

/**
 * Apply a verified refund.processed/refund.failed event to the PSP refund ledger.
 * Reconciliation is provider-id + payment-id + amount bound; the repository
 * atomically transitions the ledger and cumulative Payment refund total.
 */
export async function reconcileRefundFromWebhook(
  input: {
    pspRefundId: string;
    paymentGatewayTxId: string;
    amountPaisa: number;
    status: 'PROCESSED' | 'FAILED';
  },
  auth: WebhookAuthInput | string | undefined,
  deps: PaymentServiceDeps = {},
): Promise<Record<string, unknown>> {
  const authInput: WebhookAuthInput =
    typeof auth === 'string' || auth === undefined ? { sharedSecret: auth } : auth;
  if (!authorizeWebhook(deps.webhookSecret, authInput, deps.razorpayWebhookSecret)) {
    throw unauthorized('Invalid webhook authentication');
  }

  const result = await repo.reconcileRefundWebhook(input);
  if (result.outcome === 'NOT_FOUND') {
    // Do not 200-ack an unknown refund: a callback can race the ledger write,
    // and a retry gives the row time to become visible for reconciliation.
    throw conflict('Refund webhook has no matching refund ledger row', {
      code: 'REFUND_WEBHOOK_UNMATCHED',
      pspRefundId: input.pspRefundId,
    });
  }
  if (result.outcome === 'MISMATCH') {
    throw conflict('Refund webhook does not match its ledger record', {
      code: 'REFUND_WEBHOOK_MISMATCH',
      pspRefundId: input.pspRefundId,
      reason: result.reason,
    });
  }

  const recordSupportAudit = async (
    refund: Refund,
    payment: Payment | null,
    audit: SupportRefundWebhookAuditContext | undefined,
  ): Promise<void> => {
    if (
      !audit ||
      refund.status !== 'PROCESSED' ||
      audit.auditRecordedAt !== null
    ) {
      return;
    }
    if (!payment) {
      throw conflict('Refunded payment is missing while repairing its Support case audit', {
        code: 'REFUND_AUDIT_PAYMENT_MISSING',
        refundId: refund.id,
      });
    }
    if (!audit.actorId) {
      throw conflict('Support refund ledger is missing its authorizing actor', {
        code: 'REFUND_AUDIT_ACTOR_MISSING',
        refundId: refund.id,
      });
    }
    if (!deps.supportRefunds) {
      throw forbidden('Support refund authorization is not configured for webhook audit repair');
    }

    const cancellation = refund.reason?.toLowerCase().includes('cancellation') ?? false;
    const prefix = cancellation ? 'Refund issued after order cancellation' : 'Refund issued';
    const body = `${prefix}: ${refund.amountPaisa} paisa from payment ${payment.id} (payment now ${payment.status}).`;

    // The refund ledger is already PROCESSED, but its audit marker is still
    // null. Re-acquire the same case lock used by claim creation and updateCase;
    // the note + marker commit together before the webhook is acknowledged.
    await deps.supportRefunds.withRefundAuthorization(
      payment,
      audit.actorId,
      audit.caseId,
      async (appendAuditNote) => {
        await appendAuditNote(audit.idempotencyKey, payment.id, body);
      },
    );
  };

  if (result.outcome === 'FINAL') {
    await recordSupportAudit(result.refund, result.payment, result.supportAudit);
    const sameFinalState = result.refund.status === input.status;
    // The final row is a replay guard. A delayed contradictory event must not
    // regress PROCESSED ↔ FAILED; it is acknowledged but has no state effect.
    if (
      sameFinalState &&
      input.status === 'PROCESSED' &&
      result.payment?.status === 'REFUNDED' &&
      deps.onRefunded
    ) {
      await deps.onRefunded(result.refund.orderId, 'webhook');
    }
    return {
      received: true,
      duplicate: sameFinalState,
      ignored: !sameFinalState,
      ...(sameFinalState ? {} : { reason: 'FINAL_STATE_CONFLICT' }),
      refundStatus: result.refund.status,
    };
  }

  await recordSupportAudit(result.refund, result.payment, result.supportAudit);
  if (
    input.status === 'PROCESSED' &&
    result.payment.status === 'REFUNDED' &&
    deps.onRefunded
  ) {
    await deps.onRefunded(result.payment.orderId, 'webhook');
  }

  return {
    received: true,
    applied: true,
    refundStatus: result.refund.status,
    paymentStatus: result.payment.status,
    refundedAmountPaisa: result.payment.refundedAmountPaisa,
  };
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
  reason?: string,
  supportCaseId?: string,
): Promise<Payment> {
  const payment = await repo.findById(id);
  if (!payment) throw notFound('Payment');
  // A Support-initiated refund must have its authorization gate wired before
  // revealing provider/executor availability or touching the refund ledger.
  // The case itself is still checked under the gate's transaction below.
  if (supportCaseId && !deps.supportRefunds) {
    throw forbidden('Support refund authorization is not configured');
  }
  if (payment.provider === 'youpi') {
    throw conflict('YouPI does not provide an approved refund execution and reconciliation flow', {
      code: 'YOUPI_REFUND_UNAVAILABLE',
    });
  }
  // During Razorpay retirement the provider is intentionally not instantiated.
  // Never fall through to the historical dev-only ledger mutation: that would
  // mark a real refund PROCESSED without returning any customer funds.
  if (
    (payment.provider === 'razorpay' && payment.status !== 'REFUNDED' &&
      (!deps.razorpay || !payment.gatewayTxId)) ||
    (payment.provider === 'mock' && process.env.NODE_ENV === 'production') ||
    (payment.provider !== 'mock' && payment.provider !== 'razorpay')
  ) {
    throw conflict('Refund provider unavailable; manual reconciliation is required', {
      code: 'REFUND_EXECUTOR_UNAVAILABLE',
    });
  }

  // Cumulative accounting: a payment may be refunded in several slices. The
  // refundable balance is what is left of the charged amount after prior slices.
  const alreadyRefunded = payment.refundedAmountPaisa ?? 0;
  const remaining = payment.amountPaisa - alreadyRefunded;

  const recordPendingSupportAudit = async (
    paymentForAudit: Payment,
    refundIdempotencyKey: string,
    auditContext?: string,
  ): Promise<void> => {
    if (!supportCaseId) return;
    if (!deps.supportRefunds) {
      throw forbidden('Support refund authorization is not configured');
    }
    if (!(await repo.hasUnrecordedSupportRefund(refundIdempotencyKey, supportCaseId))) return;
    const prefix = auditContext?.toLowerCase().includes('cancellation')
      ? 'Refund issued after order cancellation'
      : 'Refund issued';
    await deps.supportRefunds.withRefundAuthorization(
      paymentForAudit,
      actorId,
      supportCaseId,
      async (appendAuditNote) => {
        await appendAuditNote(
          refundIdempotencyKey,
          paymentForAudit.id,
          `${prefix}: ${paymentForAudit.refundedAmountPaisa ?? paymentForAudit.amountPaisa} paisa from payment ${paymentForAudit.id} (payment now ${paymentForAudit.status}).`,
        );
      },
    );
  };

  if (payment.status === 'REFUNDED') {
    // A webhook/reconciliation may have processed a previously pending PSP
    // refund after the original request timed out. Repair its audit note here
    // without sending another provider request.
    await recordPendingSupportAudit(payment, `refund_${payment.id}`, reason);
    if (deps.onRefunded) await deps.onRefunded(payment.orderId, actorId);
    return payment;
  }
  if (payment.status !== 'CONFIRMED') {
    throw conflict(`Cannot refund payment in status ${payment.status}`, {
      code: 'PAYMENT_NOT_REFUNDABLE',
      status: payment.status,
    });
  }

  // Resolve this slice. Omitted amount = refund the whole remaining balance.
  const amount = refundAmountPaisa === undefined ? remaining : refundAmountPaisa;
  if (
    !Number.isInteger(amount) ||
    amount <= 0 ||
    amount > remaining
  ) {
    // Zero or over-balance refunds are refused: they would either claim a
    // refund with no money returned or exceed what was charged.
    throw conflict(`Invalid refund amount for payment`, {
      code: 'INVALID_REFUND_AMOUNT',
      amountPaisa: amount,
      chargedPaisa: payment.amountPaisa,
      refundedPaisa: alreadyRefunded,
      remainingPaisa: remaining,
    });
  }

  const newRefunded = alreadyRefunded + amount;
  const isFull = newRefunded >= payment.amountPaisa;
  // Status flips to REFUNDED only when the whole charge is returned; partial
  // slices keep the payment CONFIRMED so the balance stays refundable.
  const newStatus = isFull ? 'REFUNDED' : 'CONFIRMED';

  // Idempotency key: stable for full refunds (historical `refund_{id}`); for a
  // partial chain the key carries the cumulative total so sequential slices
  // (and their retries) never collide on the PSP or in the ledger.
  const idempotencyKey = isFull
    ? `refund_${payment.id}`
    : `refund_${payment.id}_${newRefunded}`;
  const ledgerReason = reason ?? 'Customer request';

  // Persist a durable Support authorization claim under the case lock, then
  // release the transaction before contacting the PSP. Case updates take the
  // same lock and reject while this ledger claim is PENDING or awaiting audit.
  if (supportCaseId) {
    if (!deps.supportRefunds) {
      throw forbidden('Support refund authorization is not configured');
    }
    await deps.supportRefunds.withRefundAuthorization(
      payment,
      actorId,
      supportCaseId,
      async (_appendAuditNote, tx) => {
        await repo.upsertRefundRow({
          idempotencyKey,
          paymentId: payment.id,
          orderId: payment.orderId,
          amountPaisa: amount,
          status: 'PENDING',
          reason: ledgerReason,
          actorId,
          supportCaseId,
        }, tx);
      },
    );
  }

  // Call Razorpay refund API if provider is configured (production).
  let pspRefundId: string | undefined;
  if (payment.provider === 'razorpay' && deps.razorpay && payment.gatewayTxId) {
    const razorpayRefund = await deps.razorpay.createRefund(
      payment.gatewayTxId,
      amount,
      {
        orderId: payment.orderId,
        // The webhook uses this durable operation id to recover a refund when
        // the createRefund HTTP response was lost. Keep provider notes stable
        // for every retry using the same X-Refund-Idempotency key.
        faltuRefundIdempotencyKey: idempotencyKey,
      },
      idempotencyKey,
    );
    // Ledger row first (upsert on the idempotency key → replay-safe), then the
    // payment row: the audit must exist even when a later step throws.
    pspRefundId = razorpayRefund.id;
    if (razorpayRefund.status === 'failed') {
      await repo.upsertRefundRow({
        idempotencyKey,
        paymentId: payment.id,
        orderId: payment.orderId,
        amountPaisa: amount,
        status: 'FAILED',
        pspRefundId,
        reason: ledgerReason,
        actorId,
        ...(supportCaseId ? { supportCaseId } : {}),
      });
      throw conflict('Razorpay refund failed', {
        code: 'REFUND_FAILED',
        razorpayRefundId: pspRefundId,
      });
    }
    if (razorpayRefund.status !== 'processed') {
      // pending/queued: money not back yet — keep the payment CONFIRMED so the
      // ledger never claims REFUNDED before funds return; retry (same key →
      // same refund) until processed. After MAX_REFUND_RETRIES the same
      // idempotent retries won't help — escalate to ops instead of looping.
      await repo.upsertRefundRow({
        idempotencyKey,
        paymentId: payment.id,
        orderId: payment.orderId,
        amountPaisa: amount,
        status: 'PENDING',
        pspRefundId,
        reason: ledgerReason,
        actorId,
        ...(supportCaseId ? { supportCaseId } : {}),
      });
      const retryCount = await repo.bumpRefundRetry(id);
      const MAX_REFUND_RETRIES = 3;
      if (retryCount !== null && retryCount > MAX_REFUND_RETRIES) {
        throw conflict('Razorpay refund stuck pending after 3 retries — manual ops required', {
          code: 'REFUND_ESCALATED',
          razorpayRefundId: pspRefundId,
          retryCount,
        });
      }
      throw conflict('Razorpay refund pending, retry shortly', {
        code: 'REFUND_PENDING',
        razorpayRefundId: pspRefundId,
        status: razorpayRefund.status,
        retryCount: retryCount ?? undefined,
      });
    }
  }

  // Finalize ledger + payment total in one transaction. This shares the
  // ledger-first compare-and-set with webhook reconciliation, so an immediate
  // provider response racing its callback cannot apply the same slice twice.
  const updated = await repo.applyRefundSlice({
    idempotencyKey,
    paymentId: payment.id,
    orderId: payment.orderId,
    amountPaisa: amount,
    expectedPaymentAmountPaisa: payment.amountPaisa,
    expectedPreviousRefundedPaisa: payment.refundedAmountPaisa,
    expectedNextRefundedPaisa: newRefunded,
    status: newStatus,
    pspRefundId,
    reason: ledgerReason,
    actorId,
    ...(supportCaseId ? { supportCaseId } : {}),
  });
  if (!updated) {
    // A duplicate request may have lost the compare-and-set to a concurrent
    // refund/webhook; never claim success from a stale Payment snapshot.
    throw conflict('Payment already refunded or no longer refundable', {
      code: 'PAYMENT_NOT_REFUNDABLE',
    });
  }
  // Only a full refund advances the order to REFUNDED; partial slices keep the
  // order in its current state (the rest of the order was still delivered).
  if (isFull && deps.onRefunded) await deps.onRefunded(updated.orderId, actorId);
  // Re-acquire the case lock only for the short audit transaction. If the
  // process crashes between ledger commit and audit, the durable PROCESSED
  // row without auditRecordedAt blocks case changes and this retry repairs it.
  await recordPendingSupportAudit(updated, idempotencyKey, reason);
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

/**
 * Shared R7 policy for every support-triggered refund path.
 *
 * A case is valid only when it is refund-intent, OPEN or RESOLVED, and bound
 * to the exact payment order. A null orderId is never treated as a match.
 */
export function assertSupportRefundCaseAllowed(
  payment: Pick<Payment, 'orderId' | 'userId'>,
  supportCase: {
    orderId: string | null;
    buyerId: string | null;
    riderId: string | null;
    intent: string;
    status: string;
  } | null | undefined,
): void {
  if (!supportCase) {
    throw new AppError(403, 'SUPPORT_REFUND_CASE_INVALID', 'Linked support case not found');
  }
  if (supportCase.intent !== 'refund') {
    throw new AppError(403, 'SUPPORT_REFUND_CASE_INVALID', 'Support refunds require a refund-intent case');
  }
  if (supportCase.status !== 'OPEN' && supportCase.status !== 'RESOLVED') {
    throw new AppError(403, 'SUPPORT_REFUND_CASE_INVALID', 'Support refund case must be OPEN or RESOLVED');
  }
  if (supportCase.orderId !== payment.orderId) {
    throw new AppError(403, 'SUPPORT_REFUND_CASE_INVALID', 'Support case must be linked to the payment order');
  }
  if (supportCase.buyerId !== payment.userId || supportCase.riderId !== null) {
    throw new AppError(403, 'SUPPORT_REFUND_CASE_INVALID', 'Support refund case must belong to the payment buyer');
  }
}

/**
 * Refund role split (Stage 1 R7): Support refunds execute while the exact case
 * is locked against status/intent mutation. The work callback must complete
 * before the Support module releases that case lock.
 */
export interface SupportRefundGate {
  withRefundAuthorization<T>(
    payment: Payment,
    actorId: string,
    caseId: string,
    work: (
      appendAuditNote: (idempotencyKey: string, paymentId: string, body: string) => Promise<void>,
      tx: Prisma.TransactionClient,
    ) => Promise<T>,
  ): Promise<T>;
}

/**
 * Finance-facing refund ledger read (Stage 1 R4): list + rollup for a window.
 * admin/support only — refund totals are not buyer-visible data.
 */
export async function listRefunds(
  user: { role: string },
  filter: { status?: string; from?: Date; to?: Date; orderId?: string; take?: number } = {},
): Promise<{ refunds: Refund[]; summary: Awaited<ReturnType<typeof repo.refundSummary>> }> {
  if (!canRefundPayment(user)) throw forbidden('Refund ledger is staff-only');
  const [refunds, summary] = await Promise.all([
    repo.listRefundRows(filter),
    repo.refundSummary(filter.from, filter.to),
  ]);
  return { refunds, summary };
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
