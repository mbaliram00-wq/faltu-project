/**
 * Normalize Stage 1 webhook JSON into paymentId + gatewayTxId.
 * Supports flat Stage 1 body and a minimal Razorpay-like event envelope.
 */

export interface NormalizedWebhook {
  /** Optional diagnostic internal payment id from provider notes. */
  paymentId?: string;
  gatewayTxId: string;
  /** Razorpay provider order id used as the durable correlation key. */
  razorpayOrderId?: string;
  /** Provider-reported amount in paise, when present. */
  amountPaisa?: number;
  /** Provider-reported currency, when present. */
  currency?: string;
  /** Provider-reported payment status, when present. */
  providerStatus?: string;
  /** Provider-reported captured flag, when present. */
  captured?: boolean;
  /** Razorpay-style event name (payment.captured / payment.failed / …). */
  event?: string;
}

function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
}

/**
 * Extract ids from:
 * - { paymentId, gatewayTxId }  (Stage 1)
 * - { payload: { payment: { entity: { id, notes: { paymentId } } } } } (Razorpay-ish)
 * - notes.faltuPaymentId / notes.paymentId as our Payment UUID
 */
export function normalizeWebhookBody(body: unknown): NormalizedWebhook | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;

  if (typeof b['gatewayTxId'] === 'string' && b['gatewayTxId']) {
    const paymentId = typeof b['paymentId'] === 'string' && isUuid(b['paymentId']) ? b['paymentId'] : undefined;
    const razorpayOrderId = typeof b['razorpayOrderId'] === 'string' && b['razorpayOrderId'] ? b['razorpayOrderId'] : undefined;
    // Legacy flat bodies must carry a valid internal payment id unless a
    // provider order id is supplied for correlation.
    if (!paymentId && !razorpayOrderId) return null;
    return { paymentId, gatewayTxId: b['gatewayTxId'], razorpayOrderId, event: typeof b['event'] === 'string' ? b['event'] : undefined };
  }

  // Razorpay payment.captured-style (minimal)
  const payload = b['payload'] as Record<string, unknown> | undefined;
  const payment = payload?.['payment'] as Record<string, unknown> | undefined;
  const entity = payment?.['entity'] as Record<string, unknown> | undefined;
  if (entity && typeof entity['id'] === 'string') {
    const gatewayTxId = entity['id'];
    const notes = entity['notes'] as Record<string, unknown> | undefined;
    const rawPaymentId =
      (typeof notes?.['paymentId'] === 'string' && notes['paymentId']) ||
      (typeof notes?.['faltuPaymentId'] === 'string' && notes['faltuPaymentId']);
    const paymentId = typeof rawPaymentId === 'string' && isUuid(rawPaymentId) ? rawPaymentId : undefined;
    const razorpayOrderId = typeof entity['order_id'] === 'string' && entity['order_id'] ? entity['order_id'] : undefined;
    const amountPaisa = typeof entity['amount'] === 'number' && Number.isSafeInteger(entity['amount']) ? (entity['amount'] as number) : undefined;
    const currency = typeof entity['currency'] === 'string' ? entity['currency'] : undefined;
    const providerStatus = typeof entity['status'] === 'string' ? entity['status'] : undefined;
    const captured = typeof entity['captured'] === 'boolean' ? entity['captured'] : undefined;
    // Provider order id is the durable correlation key; payment id notes are
    // optional diagnostic metadata.
    if (gatewayTxId && (paymentId || razorpayOrderId)) {
      return {
        paymentId,
        gatewayTxId,
        razorpayOrderId,
        amountPaisa,
        currency,
        providerStatus,
        captured,
        event: typeof b['event'] === 'string' ? b['event'] : undefined,
      };
    }
  }

  return null;
}

/** Normalized state-changing Razorpay refund callback. Amount is in paise. */
export interface NormalizedRefundWebhook {
  event: 'refund.processed' | 'refund.failed';
  pspRefundId: string;
  gatewayTxId: string;
  amountPaisa: number;
  status: 'PROCESSED' | 'FAILED';
  /** Faltu operation key copied into Razorpay refund notes/receipt for lost-response recovery. */
  refundIdempotencyKey?: string;
}

/**
 * Extract the immutable provider identifiers used to reconcile a refund ledger
 * row. Refund callbacks are accepted only when the event and entity status
 * agree; payment ids alone are not enough to mutate refund accounting.
 */
export function normalizeRefundWebhookBody(body: unknown): NormalizedRefundWebhook | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const event = b['event'];
  if (event !== 'refund.processed' && event !== 'refund.failed') return null;

  const payload = b['payload'];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const refund = (payload as Record<string, unknown>)['refund'];
  if (!refund || typeof refund !== 'object' || Array.isArray(refund)) return null;
  const entity = (refund as Record<string, unknown>)['entity'];
  if (!entity || typeof entity !== 'object' || Array.isArray(entity)) return null;
  const e = entity as Record<string, unknown>;
  const expectedStatus = event === 'refund.processed' ? 'processed' : 'failed';
  if (
    e['entity'] !== 'refund' ||
    typeof e['id'] !== 'string' || !e['id'] ||
    typeof e['payment_id'] !== 'string' || !e['payment_id'] ||
    typeof e['amount'] !== 'number' || !Number.isSafeInteger(e['amount']) || e['amount'] <= 0 ||
    e['status'] !== expectedStatus
  ) {
    return null;
  }

  const notes =
    e['notes'] && typeof e['notes'] === 'object' && !Array.isArray(e['notes'])
      ? e['notes'] as Record<string, unknown>
      : undefined;
  const rawRefundKey =
    typeof notes?.['faltuRefundIdempotencyKey'] === 'string'
      ? notes['faltuRefundIdempotencyKey']
      : typeof e['receipt'] === 'string'
        ? e['receipt']
        : undefined;
  const refundIdempotencyKey =
    rawRefundKey && /^[A-Za-z0-9_-]{10,128}$/.test(rawRefundKey)
      ? rawRefundKey
      : undefined;

  return {
    event,
    pspRefundId: e['id'],
    gatewayTxId: e['payment_id'],
    amountPaisa: e['amount'],
    status: event === 'refund.processed' ? 'PROCESSED' : 'FAILED',
    ...(refundIdempotencyKey ? { refundIdempotencyKey } : {}),
  };
}
