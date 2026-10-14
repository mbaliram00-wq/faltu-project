import * as repo from './repository.js';
import { createHash } from 'node:crypto';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '@faltu/utils/error';
import { assessRefund } from './refund-engine.js';
import { authorizeWebhook } from './webhook-auth.js';
import {} from './razorpay.js';
/**
 * Mock PSP fingerprint (FRAUD_DETECTION.md card velocity): deterministic
 * sha256 over the opaque token — same token → same card. Real PSPs return
 * their own network token; inject `cardFingerprint` to replace this.
 */
export function mockCardFingerprint(cardToken) {
    return createHash('sha256').update(`mockpsp:${cardToken}`).digest('hex').slice(0, 16);
}
const CHECKOUT_STATUSES = new Set(['CREATED', 'PENDING_PAYMENT']);
/**
 * Replay guard for a caller-supplied Idempotency-Key: the key must map to
 * exactly one payment, so a retried request with the same key but a different
 * body is a client bug, not a new checkout. Compares the RESOLVED request
 * (amountPaisa defaulted from the order, provider defaulted to razorpay) —
 * that is what the stored row was created from.
 */
function assertReplayMatches(existing, expected) {
    if (existing.orderId !== expected.orderId ||
        existing.userId !== expected.userId ||
        existing.amountPaisa !== expected.amountPaisa ||
        existing.provider !== expected.provider) {
        throw conflict('Idempotency-Key already used with a different request', {
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            idempotencyKey: expected.idempotencyKey,
            paymentId: existing.id,
        });
    }
}
export async function createCheckout(input, deps = {}) {
    let amountPaisa = input.amountPaisa;
    const provider = input.provider?.trim() || 'razorpay';
    if (deps.getOrder) {
        const order = await deps.getOrder(input.orderId);
        if (!order)
            throw notFound('Order');
        if (order.buyerId !== input.userId)
            throw forbidden('Not order owner');
        if (amountPaisa === undefined) {
            amountPaisa = order.totalPaisa;
        }
        else if (order.totalPaisa !== amountPaisa) {
            throw badRequest('amountPaisa must match order totalPaisa', {
                expected: order.totalPaisa,
                received: amountPaisa,
            });
        }
    }
    if (amountPaisa === undefined || !Number.isInteger(amountPaisa) || amountPaisa <= 0) {
        throw badRequest('amountPaisa is required when order lookup is not available');
    }
    const full = {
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
    }
    catch (err) {
        // Lost a concurrent same-key race (unique violation surfaced raw by the
        // repo) — re-fetch and return the winner, exactly one payment per key.
        if (input.idempotencyKey && err?.code === 'P2002') {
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
export async function getPayment(id) {
    return repo.findById(id);
}
/**
 * Stage 4 lite: after add-items, sync payment.amountPaisa up to order.totalPaisa.
 * Only increases; never decreases. No PSP capture call.
 */
export async function syncAmountToOrderTotal(orderId, orderTotalPaisa) {
    const payment = await repo.findByOrderId(orderId);
    if (!payment)
        return null;
    if (payment.status === 'REFUNDED' || payment.status === 'FAILED') {
        return payment;
    }
    if (orderTotalPaisa <= payment.amountPaisa)
        return payment;
    return repo.updateAmount(payment.id, orderTotalPaisa);
}
export async function confirmPayment(id, gatewayTxId, actorId, deps = {}) {
    const existing = await repo.findByGatewayTxId(gatewayTxId);
    if (existing) {
        if (deps.onConfirmed && existing.status === 'CONFIRMED') {
            await deps.onConfirmed(existing.orderId, actorId);
        }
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
export async function confirmFromWebhook(paymentId, gatewayTxId, auth, deps = {}) {
    // Back-compat: string = shared secret only
    const authInput = typeof auth === 'string' || auth === undefined ? { sharedSecret: auth } : auth;
    if (!authorizeWebhook(deps.webhookSecret, authInput)) {
        throw unauthorized('Invalid webhook authentication');
    }
    const payment = await repo.findById(paymentId);
    if (!payment)
        throw notFound('Payment');
    if (payment.status === 'CONFIRMED') {
        if (deps.onConfirmed)
            await deps.onConfirmed(payment.orderId, 'webhook');
        return payment;
    }
    const confirmed = await confirmPayment(paymentId, gatewayTxId, 'webhook', deps);
    if (!confirmed)
        throw notFound('Payment');
    return confirmed;
}
/**
 * Webhook path for failure events (Razorpay `payment.failed`): PENDING →
 * FAILED atomically; fires onFailed once so the order is cancelled and
 * inventory released (PAYMENT_ARCHITECTURE.md 3DS / SCA table). Late/duplicate
 * failure webhooks on CONFIRMED payments are rejected (never cancel a paid
 * order from a stale event).
 */
export async function markFailedFromWebhook(paymentId, gatewayTxId, auth, deps = {}) {
    const authInput = typeof auth === 'string' || auth === undefined ? { sharedSecret: auth } : auth;
    if (!authorizeWebhook(deps.webhookSecret, authInput)) {
        throw unauthorized('Invalid webhook authentication');
    }
    const payment = await repo.findById(paymentId);
    if (!payment)
        throw notFound('Payment');
    if (payment.status === 'FAILED')
        return payment; // idempotent
    if (payment.status !== 'PENDING') {
        throw conflict(`Cannot fail payment in status ${payment.status}`, {
            code: 'PAYMENT_NOT_FAILABLE',
            status: payment.status,
        });
    }
    const failed = await repo.failById(paymentId, gatewayTxId);
    if (!failed)
        throw notFound('Payment');
    if (deps.onFailed)
        await deps.onFailed(failed.orderId, 'webhook');
    return failed;
}
export async function findByGatewayTxId(gatewayTxId) {
    return repo.findByGatewayTxId(gatewayTxId);
}
export async function getPaymentByOrderId(orderId) {
    return repo.findByOrderId(orderId);
}
export async function listPayments(filter = {}) {
    return repo.listPayments(filter);
}
export function canListPayments(user) {
    return user.role === 'admin' || user.role === 'support';
}
/** Refund via Razorpay (A3.5) or ledger-only (dev). */
export async function markRefunded(id, actorId, deps = {}, refundAmountPaisa) {
    const payment = await repo.findById(id);
    if (!payment)
        throw notFound('Payment');
    if (refundAmountPaisa != null) {
        if (!Number.isInteger(refundAmountPaisa) || refundAmountPaisa < 0 || refundAmountPaisa > payment.amountPaisa) {
            throw conflict(`Invalid refund amount for payment`, {
                code: 'INVALID_REFUND_AMOUNT',
                amountPaisa: refundAmountPaisa,
                chargedPaisa: payment.amountPaisa,
            });
        }
    }
    if (payment.status === 'REFUNDED') {
        if (deps.onRefunded)
            await deps.onRefunded(payment.orderId, actorId);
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
        const razorpayRefund = await deps.razorpay.createRefund(payment.gatewayTxId, refundAmountPaisa ?? payment.amountPaisa, { reason: 'Customer request', orderId: payment.orderId }, idempotencyKey);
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
    if (!updated)
        throw notFound('Payment');
    if (deps.onRefunded)
        await deps.onRefunded(updated.orderId, actorId);
    return updated;
}
export function canViewPayment(user, payment) {
    return user.role === 'admin' || user.role === 'support' || payment.userId === user.sub;
}
export function canRefundPayment(user) {
    return user.role === 'admin' || user.role === 'support';
}
/** Stage 1 advice from pure assessRefund rules (no account history yet). */
export function adviseRefund(payment, reason = 'Customer request') {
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
//# sourceMappingURL=service.js.map