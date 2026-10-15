/**
 * Normalize Stage 1 webhook JSON into paymentId + gatewayTxId.
 * Supports flat Stage 1 body and a minimal Razorpay-like event envelope.
 */
function isUuid(s) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
}
/**
 * Extract ids from:
 * - { paymentId, gatewayTxId }  (Stage 1)
 * - { payload: { payment: { entity: { id, notes: { paymentId } } } } } (Razorpay-ish)
 * - notes.faltuPaymentId / notes.paymentId as our Payment UUID
 */
export function normalizeWebhookBody(body) {
    if (!body || typeof body !== 'object')
        return null;
    const b = body;
    if (typeof b['paymentId'] === 'string' && typeof b['gatewayTxId'] === 'string') {
        if (!isUuid(b['paymentId']) || !b['gatewayTxId'])
            return null;
        return { paymentId: b['paymentId'], gatewayTxId: b['gatewayTxId'], event: b['event'] };
    }
    // Razorpay payment.captured-style (minimal)
    const payload = b['payload'];
    const payment = payload?.['payment'];
    const entity = payment?.['entity'];
    if (entity && typeof entity['id'] === 'string') {
        const gatewayTxId = entity['id'];
        const notes = entity['notes'];
        const paymentId = (typeof notes?.['paymentId'] === 'string' && notes['paymentId']) ||
            (typeof notes?.['faltuPaymentId'] === 'string' && notes['faltuPaymentId']) ||
            (typeof entity['notes.paymentId'] === 'string' && entity['notes.paymentId']);
        if (typeof paymentId === 'string' && isUuid(paymentId) && gatewayTxId) {
            return { paymentId, gatewayTxId, event: b['event'] };
        }
    }
    return null;
}
//# sourceMappingURL=webhook-payload.js.map