/**
 * Mock PSP seam for local/demo. Real Razorpay/etc. plug in via webhook auth
 * (shared secret or HMAC) — see webhook-auth.ts.
 */
import { hmacSha256Hex } from './webhook-auth.js';
/** Build Stage-1 webhook body + headers a mock PSP would send. */
export function mockPspWebhook(checkout, webhookSecret, mode = 'shared-secret') {
    const body = { paymentId: checkout.paymentId, gatewayTxId: checkout.gatewayTxId };
    const rawBody = JSON.stringify(body);
    if (mode === 'hmac') {
        return {
            body,
            rawBody,
            headers: {
                'content-type': 'application/json',
                'x-razorpay-signature': hmacSha256Hex(rawBody, webhookSecret),
            },
        };
    }
    return {
        body,
        rawBody,
        headers: {
            'content-type': 'application/json',
            'x-webhook-secret': webhookSecret,
        },
    };
}
/** Deterministic gateway id for tests/demos. */
export function mockGatewayTxId(paymentId) {
    return `mock_tx_${paymentId.replace(/-/g, '').slice(0, 16)}`;
}
//# sourceMappingURL=mock-psp.js.map