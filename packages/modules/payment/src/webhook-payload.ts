/**
 * Normalize Stage 1 webhook JSON into paymentId + gatewayTxId.
 * Supports flat Stage 1 body and a minimal Razorpay-like event envelope.
 */

export interface NormalizedWebhook {
  paymentId: string;
  gatewayTxId: string;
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
 * - notes.weronePaymentId / notes.paymentId as our Payment UUID
 */
export function normalizeWebhookBody(body: unknown): NormalizedWebhook | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;

  if (typeof b['paymentId'] === 'string' && typeof b['gatewayTxId'] === 'string') {
    if (!isUuid(b['paymentId']) || !b['gatewayTxId']) return null;
    return { paymentId: b['paymentId'], gatewayTxId: b['gatewayTxId'], event: b['event'] as string | undefined };
  }

  // Razorpay payment.captured-style (minimal)
  const payload = b['payload'] as Record<string, unknown> | undefined;
  const payment = payload?.['payment'] as Record<string, unknown> | undefined;
  const entity = payment?.['entity'] as Record<string, unknown> | undefined;
  if (entity && typeof entity['id'] === 'string') {
    const gatewayTxId = entity['id'];
    const notes = entity['notes'] as Record<string, unknown> | undefined;
    const paymentId =
      (typeof notes?.['paymentId'] === 'string' && notes['paymentId']) ||
      (typeof notes?.['weronePaymentId'] === 'string' && notes['weronePaymentId']) ||
      (typeof entity['notes.paymentId'] === 'string' && entity['notes.paymentId']);
    if (typeof paymentId === 'string' && isUuid(paymentId) && gatewayTxId) {
      return { paymentId, gatewayTxId, event: b['event'] as string | undefined };
    }
  }

  return null;
}
